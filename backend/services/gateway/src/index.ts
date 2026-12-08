import express from "express";
import cors from "cors";
import morgan from "morgan";
import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { initRateLimiter, rateLimit } from "./middleware/rateLimit.js";
import { mediaProxy } from "./proxy/mediaProxy.js";
import { socketIoProxy } from "./proxy/socketIoProxy.js";
import { apiProxy } from "./proxy/apiProxy.js";
import { handleUpgrade } from "./proxy/upgradeProxy.js";

async function main(): Promise<void> {
  await initRateLimiter();

  const app = express();
  app.disable("x-powered-by");
  // credentials:true so the auth-service refresh cookie flows through.
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(
    morgan("combined", {
      stream: { write: (msg: string) => logger.http(msg.trim()) },
    }),
  );

  app.get("/health", (_req, res) => {
    res.json({ service: "gateway", ok: true, uptime: process.uptime() });
  });

  // Rate-limited proxy of the media-service HTTP surface. Each mount has
  // its own limiter, so media traffic cannot starve auth/email/meetings.
  app.use("/api/media", rateLimit("media"), mediaProxy);

  // Socket.IO polling transport (websocket upgrades go through handleUpgrade).
  app.use("/socket.io", socketIoProxy);

  // Auth + email microservices (they own their full public paths).
  app.use("/api/auth", rateLimit("auth"), apiProxy(config.authServiceUrl, "auth-service"));
  app.use("/api/email", rateLimit("email"), apiProxy(config.emailServiceUrl, "email-service"));
  app.use("/api/meetings", rateLimit("meetings"), apiProxy(config.meetingsServiceUrl, "meetings-service"));

  app.use((_req, res) => res.status(404).json({ error: "not found" }));

  const server = config.tlsKeyPath && config.tlsCertPath
    ? https.createServer(
        {
          key: fs.readFileSync(config.tlsKeyPath),
          cert: fs.readFileSync(config.tlsCertPath),
        },
        app,
      )
    : http.createServer(app);
  // Socket.IO websocket upgrades bypass Express — proxy them at TCP level.
  // (Works the same on an HTTPS server: TLS is terminated before this fires.)
  server.on("upgrade", handleUpgrade);

  server.listen(config.port, () => {
    logger.info(
      `gateway listening on ${config.tlsKeyPath ? "https" : "http"}://:${config.port} → media-service ${config.mediaServiceUrl}`,
    );
  });
}

main().catch((err) => {
  logger.error(`fatal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
