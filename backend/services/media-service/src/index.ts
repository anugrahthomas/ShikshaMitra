import express from "express";
import { createServer } from "node:http";
import { Server as SocketServer } from "socket.io";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { WorkerManager } from "./mediasoup/worker.js";
import { attachSignaling } from "./signaling/socket.js";
import { attachBoardFiles } from "./signaling/boardFiles.js";
import { attachChatFiles } from "./signaling/chatFiles.js";
import { attachRecordings, restoreRecordingMetadata } from "./signaling/recordings.js";
import { attachAttendanceRoutes } from "./signaling/attendance.js";

async function main(): Promise<void> {
  const workers = new WorkerManager();
  await workers.init();

  const app = express();
  const httpServer = createServer(app);
  const io = new SocketServer(httpServer, {
    cors: { origin: config.corsOrigin, methods: ["GET", "POST"] },
  });
  const rooms = attachSignaling(io, workers);
  attachChatFiles(app, io, rooms);
  attachBoardFiles(app, rooms);
  await restoreRecordingMetadata();
  attachRecordings(app, io, rooms);
  attachAttendanceRoutes(app);

  app.get("/health", (_req, res) => {
    res.json({
      ok: true,
      service: "media-service",
      workers: workers.count,
      rooms: rooms.size,
      time: new Date().toISOString(),
    });
  });

  app.use((_req, res) => res.status(404).json({ error: "not found" }));

  // Global error handler: JSON, never an HTML stack page or a raw
  // internal message (same shape as the auth-service).
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    logger.error(
      `unhandled: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
    );
    res.status(500).json({ error: "internal server error" });
  });

  httpServer.listen(config.port, () => {
    logger.info(`media-service listening on :${config.port}`);
    logger.info(`signaling CORS origin: ${config.corsOrigin}`);
  });

  const shutdown = async (signal: string) => {
    logger.info(`received ${signal} — shutting down`);
    io.close();
    for (const room of rooms.values()) {
      room.close();
    }
    rooms.clear();
    httpServer.close();
    await workers.closeAll();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error("fatal startup error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
