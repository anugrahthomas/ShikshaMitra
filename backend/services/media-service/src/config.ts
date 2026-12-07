import "dotenv/config";
import os from "node:os";

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

// Shared with auth-service: verifies JWT access tokens on join-room.
const jwtSecret = process.env.JWT_SECRET ?? "";
if (jwtSecret.length < 32) {
  throw new Error("JWT_SECRET must be set and at least 32 characters (must match auth-service)");
}

export const config = {
  port: int("PORT", 4001),
  jwtSecret,
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  // Live subtitles (Milestone 2): the AI service the media-service
  // forwards mic chunks to. Same host when run locally.
  aiServiceUrl: process.env.AI_SERVICE_URL ?? "http://localhost:4004",
  // Chat file sharing: uploaded files land here (see signaling/chatFiles).
  chatUploadDir: process.env.CHAT_UPLOAD_DIR ?? "./uploads/chat-files",
  // Whiteboard file sharing: images and PDFs placed on the board land
  // here (see signaling/boardFiles). Separate from chat files, so a
  // board upload never appears as a chat message.
  boardUploadDir: process.env.BOARD_UPLOAD_DIR ?? "./uploads/board-files",
  // Recording + cloud recording (see mediasoup/recording.ts and
  // signaling/recordings.ts): finished recordings land here, one
  // mixed mp4 per session. Cloud upload is a separate step after
  // finalize; "local" (default) keeps the file on disk only.
  recordingsDir: process.env.RECORDINGS_DIR ?? "./recordings",
  recordingCloudProvider: process.env.RECORDING_CLOUD_PROVIDER ?? "local",
  // S3-compatible cloud upload (RECORDING_CLOUD_PROVIDER=s3). All five
  // must be set, or cloud upload reports unconfigured and the
  // recording stays local-only.
  s3Endpoint: process.env.S3_ENDPOINT ?? "",
  s3Bucket: process.env.S3_BUCKET ?? "",
  s3Region: process.env.S3_REGION ?? "",
  s3AccessKey: process.env.S3_ACCESS_KEY ?? "",
  s3SecretKey: process.env.S3_SECRET_KEY ?? "",
  // Scheduled meetings: the meetings-service the join handler asks for the
  // meeting's owner (host-by-owner), cancelled status and start time.
  // An unknown code falls back to first-joiner-is-host; an unreachable
  // service refuses the join instead of falling back.
  meetingsServiceUrl: process.env.MEETINGS_SERVICE_URL ?? "http://localhost:4005",
  // Attendance reports: shared secret the media-service sends when it
  // POSTs a finished report to the meetings-service. Must be the same
  // value as INTERNAL_API_KEY in the meetings-service. Empty means
  // reports are kept only as short-lived in-memory snapshots and are
  // never persisted (see signaling/attendance.ts).
  internalApiKey: process.env.INTERNAL_API_KEY ?? "",
  mediasoup: {
    workerCount: int("MEDIASOUP_WORKER_COUNT", os.cpus().length),
    listenIp: process.env.MEDIASOUP_LISTEN_IP ?? "0.0.0.0",
    // Without an announced IP, mediasoup puts the listen IP (0.0.0.0) into
    // ICE candidates and browsers can never connect — no remote media flows.
    // Default to loopback for localhost dev; override with your LAN IP for
    // other devices (see README). Empty env values fall back to the default.
    announcedIp: process.env.MEDIASOUP_ANNOUNCED_IP || "127.0.0.1",
    rtcMinPort: int("MEDIASOUP_RTC_MIN_PORT", 40000),
    rtcMaxPort: int("MEDIASOUP_RTC_MAX_PORT", 49999),
  },
} as const;
