import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Express, NextFunction, Request, Response } from "express";
import type { Server as SocketServer } from "socket.io";
import multer from "multer";
import { config } from "../config.js";
import { logger } from "../logger.js";
import type { Room } from "../mediasoup/room.js";
import {
  CHAT_FILE_MAX_BYTES,
  collectRoomFiles,
  extFromChatMime,
  isAllowedChatFileMime,
  isSafeChatFileId,
  sanitizeFileName,
} from "./validation.js";

/**
 * Chat file sharing (HTTP, on the media-service).
 *
 * The gateway strips the /api/media prefix before forwarding, so these
 * routes are registered without it — the browser posts to
 * {MEDIA_URL}/api/media/chat-files and the service sees /chat-files.
 *
 *   POST /chat-files        multipart field `file` + `roomId` + `socketId`
 *                            (+ optional `text` caption, max 1000 chars)
 *                            -> 201 { ok, file } + a `chat-message`
 *                            broadcast to the room carrying the file.
 *   GET  /chat-files/:id    download with the original filename.
 *
 * Trust model matches the text chat: anyone in the room can send. The
 * upload checks that (roomId, socketId) is a peer of the room — a peer
 * could still claim another peer's socket id, which is visible in the
 * room; requiring the auth JWT in the form is the follow-up hardening.
 *
 * Files are stored under CHAT_UPLOAD_DIR (default ./uploads/chat-files)
 * with a random-UUID name, never the client filename. The registry is
 * in-memory, like the rooms: a restart forgets the records (orphaned
 * files stay on disk) and there is no cleanup job yet.
 */

export interface ChatFileRecord {
  id: string;
  name: string;
  size: number;
  mime: string;
  storedPath: string;
  roomId: string;
  socketId: string;
}

export interface ChatFileAttachment {
  id: string;
  name: string;
  size: number;
  mime: string;
  url: string;
}

const CHAT_FILE_URL_PREFIX = "/api/media/chat-files";

function attachmentOf(record: ChatFileRecord): ChatFileAttachment {
  return {
    id: record.id,
    name: record.name,
    size: record.size,
    mime: record.mime,
    url: CHAT_FILE_URL_PREFIX + "/" + record.id,
  };
}

const uploadDir = path.resolve(config.chatUploadDir);

/** The file registry — module-level so the signaling layer can clean a
 *  room's files up when the room closes (see cleanupRoomFiles). */
const files = new Map<string, ChatFileRecord>();

async function deleteStoredFile(record: ChatFileRecord): Promise<void> {
  try {
    await fs.unlink(record.storedPath);
  } catch {
    // best-effort — the registry entry is dropped either way
  }
}

/**
 * Delete every file shared in a room, from disk and from the registry.
 * Called when the room closes (last peer leaves). Returns how many
 * files were removed.
 */
export async function cleanupRoomFiles(roomId: string): Promise<number> {
  const doomed = collectRoomFiles(files, roomId);
  for (const record of doomed) {
    files.delete(record.id);
    await deleteStoredFile(record);
  }
  if (doomed.length > 0) {
    logger.info("chat files cleaned up: " + doomed.length + " file(s) in " + roomId);
  }
  return doomed.length;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    try {
      mkdirSync(uploadDir, { recursive: true });
      cb(null, uploadDir);
    } catch (err) {
      cb(err as Error, uploadDir);
    }
  },
  filename: (_req, file, cb) => {
    cb(null, randomUUID() + "." + extFromChatMime(file.mimetype));
  },
});

const upload = multer({
  storage,
  fileFilter: (_req, file, cb) => {
    // A rejected file leaves req.file undefined; the handler answers 400.
    cb(null, isAllowedChatFileMime(file.mimetype));
  },
  limits: { fileSize: CHAT_FILE_MAX_BYTES },
});

export function attachChatFiles(
  app: Express,
  io: SocketServer,
  rooms: Map<string, Room>,
): Map<string, ChatFileRecord> {
  // A restart ends every call (rooms are in-memory), so no file in the
  // upload dir can still belong to a live room — sweep orphans left by
  // an earlier run or a crash. The dir holds chat files only.
  let swept = 0;
  try {
    mkdirSync(uploadDir, { recursive: true });
    for (const name of readdirSync(uploadDir)) {
      try {
        unlinkSync(path.join(uploadDir, name));
        swept += 1;
      } catch {
        // best-effort
      }
    }
  } catch {
    // best-effort — uploads create the dir on demand anyway
  }
  if (swept > 0) {
    logger.info("chat files swept on startup: " + swept + " orphaned file(s) removed");
  }

  app.post("/chat-files", upload.single("file"), (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const roomId = typeof body.roomId === "string" ? body.roomId.trim() : "";
    const socketId = typeof body.socketId === "string" ? body.socketId.trim() : "";
    const text =
      typeof body.text === "string" ? body.text.trim().slice(0, 1000) : "";
    const room = roomId ? rooms.get(roomId) : undefined;
    const peer = room?.getPeerList().find((p) => p.socketId === socketId);
    if (!room || !peer) {
      // Multer already stored the file — remove it, this upload is refused.
      if (req.file) void fs.unlink(req.file.path).catch(() => {});
      res.status(403).json({ error: "not in that room" });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "file is required and must be an allowed type" });
      return;
    }
    const record: ChatFileRecord = {
      id: req.file.filename,
      name: sanitizeFileName(req.file.originalname) || req.file.filename,
      size: req.file.size,
      mime: req.file.mimetype,
      storedPath: req.file.path,
      roomId,
      socketId,
    };
    files.set(record.id, record);
    io.to(roomId).emit("chat-message", {
      socketId,
      name: peer.name,
      text,
      at: Date.now(),
      file: attachmentOf(record),
    });
    logger.info("chat file uploaded: " + record.name + " (" + record.size + " bytes) in " + roomId);
    res.status(201).json({ ok: true, file: attachmentOf(record) });
  });

  app.get("/chat-files/:id", (req: Request, res: Response) => {
    const id = req.params.id ?? "";
    if (!isSafeChatFileId(id)) {
      res.status(404).json({ error: "file not found" });
      return;
    }
    const record = files.get(id);
    if (!record) {
      res.status(404).json({ error: "file not found" });
      return;
    }
    res.setHeader("Content-Type", record.mime);
    res.setHeader("Content-Disposition", "attachment; filename=\"" + record.name + "\"");
    res.sendFile(path.resolve(record.storedPath), (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({ error: "file not found" });
      }
    });
  });

  // Multer errors (e.g. file too large) -> 400; everything else falls
  // through to the default error handling.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? "file must be at most 10 MB"
          : "file upload failed: " + err.message;
      res.status(400).json({ error: message });
      return;
    }
    _next(err);
  });

  return files;
}
