import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Express, NextFunction, Request, Response } from "express";
import type { Server as SocketServer } from "socket.io";
import multer from "multer";
import { config } from "../config.js";
import { verifyAccessToken } from "../auth.js";
import { logger } from "../logger.js";
import type { Room } from "../mediasoup/room.js";
import {
  CHAT_FILE_MAX_BYTES,
  type ChatMessage,
  collectRoomFiles,
  extFromChatMime,
  fileDownloadCorsHeaders,
  isAllowedChatFileMime,
  isChatFileContentMatching,
  isSafeChatFileId,
  isValidChatFileSize,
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
 *                            (+ optional `Authorization: Bearer <token>`)
 *                            -> 201 { ok, file } + a `chat-message`
 *                            broadcast to the room carrying the file.
 *   GET  /chat-files/:id?roomId=&socketId=   download with the original
 *                            filename; the same room-membership proof as
 *                            the upload is required (403 otherwise).
 *
 * Trust model: a logged-in uploader sends their auth-service JWT as a
 * Bearer token; the token is verified and the peer is found by the
 * token's `sub`, so the uploader identity cannot be spoofed by claiming
 * another peer's socket id. Guests send no token and fall back to the
 * (roomId, socketId) peer check, exactly like the text chat — a guest
 * peer could still claim another peer's socket id, which is visible in
 * the room. The frontend sends the Bearer token whenever the user is
 * logged in.
 *
 * Defence in depth on the upload: multer enforces the 10 MB limit and
 * the MIME allowlist, the handler re-checks the size with
 * isValidChatFileSize, and the file's magic bytes are sniffed against
 * its declared MIME (see isChatFileContentMatching) so a renamed
 * executable or script cannot pass as an image or document.
 *
 * Files are stored under CHAT_UPLOAD_DIR (default ./uploads/chat-files)
 * with a random-UUID name, never the client filename. The registry is
 * in-memory, like the rooms: a restart forgets the records (orphaned
 * files stay on disk) and there is no cleanup job yet.
 */

// Instant the module loaded: the startup sweep only deletes files older
// than this, so files written by a second instance sharing the upload
// dir (or by this process after startup) are never swept away.
const processStartedAt = Date.now();

export interface ChatFileRecord {
  id: string;
  name: string;
  size: number;
  mime: string;
  storedPath: string;
  roomId: string;
  socketId: string;
  /** auth-service user id, when the upload carried a Bearer token */
  uploaderId?: string;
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
 * Delete one shared file, from disk and from the registry. Called
 * when its chat message is deleted. Returns true when a record was
 * removed, false when there is no such file id.
 */
export async function removeChatFile(id: string): Promise<boolean> {
  const record = files.get(id);
  if (!record) return false;
  files.delete(id);
  await deleteStoredFile(record);
  return true;
}

/**
 * Delete every file shared in a room, from disk and from the registry.
 * Called when the room closes (last peer leaves). Returns how many
 * files were removed.
 */
export async function cleanupRoomFiles(roomId: string): Promise<number> {
  const doomed = collectRoomFiles(files, roomId);
  let removed = 0;
  for (const record of doomed) {
    if (await removeChatFile(record.id)) removed += 1;
  }
  if (removed > 0) {
    logger.info("chat files cleaned up: " + removed + " file(s) in " + roomId);
  }
  return removed;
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
  // A restart ends every call (rooms are in-memory), so a file left in
  // the upload dir by an earlier run is an orphan — but only sweep files
  // that are certainly stale: stored under a chat-file name AND older
  // than this process. Anything newer may belong to a second instance
  // sharing the dir, and anything with an unexpected name may be a
  // mispointed directory's live file; both are left alone.
  let swept = 0;
  try {
    mkdirSync(uploadDir, { recursive: true });
    for (const name of readdirSync(uploadDir)) {
      if (!isSafeChatFileId(name)) continue;
      const full = path.join(uploadDir, name);
      let mtimeMs = 0;
      try {
        const st = statSync(full);
        if (!st.isFile()) continue;
        mtimeMs = st.mtimeMs;
      } catch {
        continue;
      }
      if (mtimeMs >= processStartedAt) continue;
      try {
        unlinkSync(full);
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

  app.post("/chat-files", upload.single("file"), async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const roomId = typeof body.roomId === "string" ? body.roomId.trim() : "";
    const socketId = typeof body.socketId === "string" ? body.socketId.trim() : "";
    const text =
      typeof body.text === "string" ? body.text.trim().slice(0, 1000) : "";
    const room = roomId ? rooms.get(roomId) : undefined;
    // Optional Bearer token: when present it is verified and the peer
    // is found by the token's sub, so the uploader identity is the
    // verified user, not a claimed socket id. An invalid token is
    // rejected outright; guests (no token) keep the socketId check.
    const authHeader = req.headers.authorization ?? "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    let uploaderId: string | undefined;
    if (bearer) {
      const verified = verifyAccessToken(bearer);
      if (!verified) {
        if (req.file) void fs.unlink(req.file.path).catch(() => {});
        res.status(401).json({ error: "invalid token" });
        return;
      }
      uploaderId = verified.sub;
    }
    let peer: { socketId: string; name: string } | undefined;
    if (room) {
      if (uploaderId) {
        const peerSocketId = room
          .getPeerList()
          .map((p) => p.socketId)
          .find((id) => room.getPeerUserId(id) === uploaderId);
        peer = room.getPeerList().find((p) => p.socketId === peerSocketId);
      } else {
        peer = room.getPeerList().find((p) => p.socketId === socketId);
      }
    }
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
    // Defence in depth: multer already limited the size, but re-check
    // it here so a future storage change cannot silently drop the cap.
    if (!isValidChatFileSize(req.file.size)) {
      void fs.unlink(req.file.path).catch(() => {});
      res.status(400).json({ error: "file must be at most 10 MB" });
      return;
    }
    // Magic-byte sniff: the bytes must match the declared MIME, so a
    // renamed executable cannot pass as an image or document.
    let bytes: Buffer;
    try {
      bytes = await fs.readFile(req.file.path);
    } catch {
      void fs.unlink(req.file.path).catch(() => {});
      res.status(400).json({ error: "could not read uploaded file" });
      return;
    }
    if (!isChatFileContentMatching(bytes, req.file.mimetype)) {
      void fs.unlink(req.file.path).catch(() => {});
      res.status(400).json({ error: "file contents do not match the declared type" });
      return;
    }
    const record: ChatFileRecord = {
      id: req.file.filename,
      name: sanitizeFileName(req.file.originalname) || req.file.filename,
      size: req.file.size,
      mime: req.file.mimetype,
      storedPath: req.file.path,
      roomId,
      socketId: peer.socketId,
      uploaderId,
    };
    files.set(record.id, record);
    // File messages carry the same server-assigned id and shape as
    // text messages, and go through the same room history, so late
    // joiners see them too. The file record stays in the registry;
    // downloads keep working while the room lives.
    const entry: ChatMessage = {
      id: randomUUID(),
      socketId: peer.socketId,
      name: peer.name,
      text,
      at: Date.now(),
      file: attachmentOf(record),
    };
    room.addChatMessage(entry);
    io.to(roomId).emit("chat-message", entry);
    logger.info("chat file uploaded: " + record.name + " (" + record.size + " bytes) in " + roomId);
    res.status(201).json({ ok: true, file: attachmentOf(record) });
  });

  app.get("/chat-files/:id", (req: Request, res: Response) => {
    // Set before any early return, so even a 403/404 answer carries it:
    // without it a CORS-mode fetch reports a network error instead of
    // the real refusal. Plain <img> previews do not need it, but the
    // same header lets a chat image load anonymous-clean if it is ever
    // drawn to a canvas. The gateway cors middleware sends the same
    // header on proxied responses; the proxy forwards upstream headers
    // with res.set, so one value reaches the browser either way.
    for (const [name, value] of Object.entries(fileDownloadCorsHeaders(config.corsOrigin))) {
      res.setHeader(name, value);
    }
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
    // Downloads need the same proof as uploads: the requester must
    // currently be a peer of the room the file was shared in, or the
    // file URL alone would let anyone fetch any room's files.
    const roomId = typeof req.query.roomId === "string" ? req.query.roomId.trim() : "";
    const socketId = typeof req.query.socketId === "string" ? req.query.socketId.trim() : "";
    const room = roomId ? rooms.get(roomId) : undefined;
    const peer = room?.getPeerList().find((p) => p.socketId === socketId);
    if (!room || !peer || record.roomId !== roomId) {
      res.status(403).json({ error: "not in that room" });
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
