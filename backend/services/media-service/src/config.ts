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
