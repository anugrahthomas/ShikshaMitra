import path from "node:path";
import type { Express, Request, Response } from "express";
import type { Server as SocketServer } from "socket.io";
import { config } from "../config.js";
import { verifyAccessToken } from "../auth.js";
import { logger } from "../logger.js";
import type { Room } from "../mediasoup/room.js";
import { isSafeRecordingId } from "./validation.js";
import {
  cloudRecordingProvider,
  cloudUploadKey,
} from "./cloudRecording.js";

/**
 * Recording downloads (HTTP, on the media-service) — same shape as
 * chatFiles.ts, but recordings OUTLIVE the room: the file is listed
 * for download after the meeting ends, so the registry is never
 * cleaned up on room close and the access rule cannot rely on the
 * room still existing.
 *
 * The gateway strips the /api/media prefix before forwarding, so
 * these routes are registered without it — the browser calls
 * {MEDIA_URL}/api/media/recordings/<roomId> and the service sees
 * /recordings/<roomId>.
 *
 *   GET /recordings/:roomId        list the room's recordings
 *   GET /recordings/:roomId/:id    download one recording (video/mp4)
 *
 * Access rule (honest and simple): a recording lists/downloads only
 * for someone who was in the room. Signed-in users prove it with a
 * Bearer token whose sub is one of the recording's participant user
 * ids (snapshot taken when the recording was finalized) or the
 * starter's user id. While the room is still live, a guest proves it
 * the chat-files way instead — roomId + socketId of a current peer.
 * Consequence, stated plainly: a guest who leaves before the meeting
 * ends cannot download afterwards, because guests have no durable
 * identity to check against. Recordings are per-room-id, and a room
 * id alone (no token, no live peer) downloads nothing.
 *
 * The registry is in-memory, like the rooms: a restart forgets the
 * records (orphaned files stay on disk under RECORDINGS_DIR) and
 * there is no cleanup job yet.
 */

export type CloudStatus = "local-only" | "uploaded" | "unconfigured" | "failed";

export interface FinalizedRecording {
  id: string;
  roomId: string;
  fileName: string;
  size: number;
  startedAt: number;
  endedAt: number;
  startedBySocketId: string;
  startedByName: string;
  startedByUserId?: string;
  participantUserIds: string[];
  storedPath: string;
}

export interface RecordingRecord extends FinalizedRecording {
  cloudProvider: string;
  cloudStatus: CloudStatus;
  cloudLocation?: string;
}

export interface RecordingView {
  id: string;
  roomId: string;
  fileName: string;
  size: number;
  startedAt: number;
  endedAt: number;
  startedByName: string;
  cloudProvider: string;
  cloudStatus: CloudStatus;
  cloudLocation?: string;
  url: string;
}

const RECORDINGS_URL_PREFIX = "/api/media/recordings";

export function recordingViewOf(record: RecordingRecord): RecordingView {
  return {
    id: record.id,
    roomId: record.roomId,
    fileName: record.fileName,
    size: record.size,
    startedAt: record.startedAt,
    endedAt: record.endedAt,
    startedByName: record.startedByName,
    cloudProvider: record.cloudProvider,
    cloudStatus: record.cloudStatus,
    cloudLocation: record.cloudLocation,
    url: RECORDINGS_URL_PREFIX + "/" + record.roomId + "/" + record.id,
  };
}

/** The recording registry — module-level, like the chat-file registry. */
const recordings = new Map<string, RecordingRecord>();

/**
 * Register a finalized recording and, when a cloud provider is
 * configured, upload it. The upload is a separate step after the
 * local file is safe: a failed or unconfigured upload never loses
 * the local file, it only sets cloudStatus ("unconfigured" or
 * "failed") on the record. Local provider: "local-only".
 */
export async function registerRecording(
  finalized: FinalizedRecording,
): Promise<RecordingRecord> {
  const provider = cloudRecordingProvider({
    provider: config.recordingCloudProvider,
    s3Endpoint: config.s3Endpoint,
    s3Bucket: config.s3Bucket,
    s3Region: config.s3Region,
    s3AccessKey: config.s3AccessKey,
    s3SecretKey: config.s3SecretKey,
  });
  const record: RecordingRecord = {
    ...finalized,
    cloudProvider: provider.name,
    cloudStatus: provider.name === "local" ? "local-only" : "unconfigured",
  };
  recordings.set(record.id, record);
  if (provider.name !== "local") {
    if (!provider.isConfigured()) {
      logger.info(
        "recording " + record.fileName + " stays local-only: cloud provider " + provider.name + " is not configured",
      );
    } else {
      try {
        const result = await provider.upload(
          record.storedPath,
          cloudUploadKey(record.roomId, record.fileName),
        );
        record.cloudStatus = "uploaded";
        record.cloudLocation = result.location;
      } catch (err) {
        record.cloudStatus = "failed";
        logger.error(
          "cloud upload failed for " + record.fileName + ": " + (err instanceof Error ? err.message : String(err)),
        );
      }
    }
  }
  logger.info("recording registered: " + record.fileName + " (" + record.size + " bytes, " + record.cloudStatus + ")");
  return record;
}

/** Recordings of one room, newest first. */
export function recordingsOfRoom(roomId: string): RecordingRecord[] {
  const out: RecordingRecord[] = [];
  for (const record of recordings.values()) {
    if (record.roomId === roomId) out.push(record);
  }
  out.sort(function (a, b) {
    return b.startedAt - a.startedAt;
  });
  return out;
}

/**
 * Was this requester in the room? Bearer token (durable identity,
 * works after the meeting ends) or a live peer's socket id (works
 * while the room is still up, guests included).
 */
function requesterWasInRoom(
  req: Request,
  roomId: string,
  room: Room | undefined,
  records: RecordingRecord[],
): boolean {
  const authHeader = req.headers.authorization ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (bearer) {
    const verified = verifyAccessToken(bearer);
    if (!verified) return false;
    for (const record of records) {
      if (record.startedByUserId === verified.sub) return true;
      if (record.participantUserIds.includes(verified.sub)) return true;
    }
    return false;
  }
  const socketId = typeof req.query.socketId === "string" ? req.query.socketId.trim() : "";
  if (!room || !socketId) return false;
  return room.getPeerList().some(function (p) {
    return p.socketId === socketId;
  });
}

export function attachRecordings(
  app: Express,
  _io: SocketServer,
  rooms: Map<string, Room>,
): Map<string, RecordingRecord> {
  app.get("/recordings/:roomId", (req: Request, res: Response) => {
    const roomId = req.params.roomId ?? "";
    const records = recordingsOfRoom(roomId);
    if (records.length === 0) {
      res.json({ ok: true, recordings: [] });
      return;
    }
    const room = rooms.get(roomId);
    if (!requesterWasInRoom(req, roomId, room, records)) {
      res.status(403).json({ error: "not in that room" });
      return;
    }
    res.json({ ok: true, recordings: records.map(recordingViewOf) });
  });

  app.get("/recordings/:roomId/:id", (req: Request, res: Response) => {
    const roomId = req.params.roomId ?? "";
    const id = req.params.id ?? "";
    if (!isSafeRecordingId(id)) {
      res.status(404).json({ error: "recording not found" });
      return;
    }
    const record = recordings.get(id);
    if (!record || record.roomId !== roomId) {
      res.status(404).json({ error: "recording not found" });
      return;
    }
    const room = rooms.get(roomId);
    if (!requesterWasInRoom(req, roomId, room, [record])) {
      res.status(403).json({ error: "not in that room" });
      return;
    }
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=\"" + record.fileName + "\"",
    );
    res.sendFile(path.resolve(record.storedPath), function (err) {
      if (err && !res.headersSent) {
        res.status(404).json({ error: "recording not found" });
      }
    });
  });

  return recordings;
}
