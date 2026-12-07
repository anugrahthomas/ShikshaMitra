import type { Express, Request, Response } from "express";
import { config } from "../config.js";
import { logger } from "../logger.js";
import type { AttendanceReport } from "./validation.js";

/**
 * Attendance reports (Module 6) — the media-service side.
 *
 * When a room closes (last peer leaves), socket.ts builds the report
 * from the Room, keeps a short-lived snapshot here, and POSTs the
 * report to the meetings-service, which owns the durable record:
 *
 *   POST {MEETINGS_SERVICE_URL}/api/meetings/:code/attendance
 *   header x-internal-api-key: <INTERNAL_API_KEY>
 *
 * The meetings-service has no user token at room close (the peers are
 * already gone), so the POST is authenticated by a shared internal
 * secret instead — the same INTERNAL_API_KEY value in both services'
 * .env files. When the key is unset on either side the POST is
 * skipped (logged) and the snapshot below is the only copy.
 *
 * Snapshots: in-memory only, keyed by room id, for ad-hoc rooms (and
 * as a just-closed fallback for scheduled ones). They expire after
 * 15 minutes and die with the process; the call screen offers the
 * snapshot as a CSV download right after the meeting ends.
 *
 * Trust note: the snapshot route has no auth — anyone who knows the
 * room id can fetch it inside the 15-minute window. That matches the
 * ad-hoc trust model (anyone with the room id can join the room),
 * and scheduled-meeting codes are unguessable 10-char codes.
 * The gateway strips the /api/media prefix before forwarding, so
 * this route is registered as /attendance/:roomId and reached at
 * {MEDIA_URL}/api/media/attendance/:roomId (same pattern as the
 * chat-files routes in chatFiles.ts).
 */

/** How long a just-closed room's snapshot stays downloadable. */
export const ATTENDANCE_SNAPSHOT_TTL_MS = 15 * 60 * 1000;

/** Cap on live snapshots: the oldest is dropped past this. */
export const ATTENDANCE_SNAPSHOT_MAX = 50;

const snapshots = new Map<string, AttendanceReport>();

/** Keep a just-closed room's report for download. Overwrites any
 *  earlier snapshot for the same room (a room id is never reused
 *  while its snapshot lives). */
export function storeAttendanceSnapshot(report: AttendanceReport): void {
  if (snapshots.size >= ATTENDANCE_SNAPSHOT_MAX) {
    const oldest = snapshots.keys().next().value;
    if (oldest !== undefined) snapshots.delete(oldest);
  }
  snapshots.set(report.roomId, report);
  setTimeout(() => {
    snapshots.delete(report.roomId);
  }, ATTENDANCE_SNAPSHOT_TTL_MS).unref();
}

/** The snapshot for a room id, or undefined when it expired or never existed. */
export function getAttendanceSnapshot(roomId: string): AttendanceReport | undefined {
  return snapshots.get(roomId);
}

/**
 * Persist a finished report to the meetings-service. Returns true
 * when the meetings-service stored it. Ad-hoc rooms (no meetingId)
 * have nowhere to persist to and return false; a missing internal
 * key or an unreachable meetings-service logs and returns false —
 * the snapshot above is the fallback, and a failed persist must
 * never block the room closing.
 */
export async function postAttendanceToMeetings(report: AttendanceReport): Promise<boolean> {
  if (!report.meetingId) return false;
  if (!config.internalApiKey) {
    logger.warn("attendance not persisted: INTERNAL_API_KEY is not set");
    return false;
  }
  try {
    const res = await fetch(
      config.meetingsServiceUrl + "/api/meetings/" + encodeURIComponent(report.meetingId) + "/attendance",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-internal-api-key": config.internalApiKey,
        },
        body: JSON.stringify(report),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!res.ok) {
      logger.warn("attendance persist failed: meetings-service answered " + res.status + " for " + report.meetingId);
      return false;
    }
    logger.info("attendance persisted for meeting " + report.meetingId);
    return true;
  } catch (err) {
    logger.warn("attendance persist failed: " + (err instanceof Error ? err.message : String(err)));
    return false;
  }
}

/** GET /attendance/:roomId -> { report } (404 when no snapshot). */
export function attachAttendanceRoutes(app: Express): void {
  app.get("/attendance/:roomId", (req: Request, res: Response) => {
    const roomId = (req.params.roomId ?? "").trim();
    if (!roomId) {
      res.status(404).json({ error: "attendance not found" });
      return;
    }
    const report = getAttendanceSnapshot(roomId);
    if (!report) {
      res.status(404).json({ error: "attendance not found" });
      return;
    }
    res.json({ report });
  });
}
