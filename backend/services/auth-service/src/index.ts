import express from "express";
import type { NextFunction, Request, Response } from "express";
import cors from "cors";
import morgan from "morgan";
import path from "node:path";
import { ZodError } from "zod";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { disconnectDb } from "./db.js";
import { initRateLimiter } from "./middleware/rateLimit.js";
import authRouter from "./routes/auth.js";
import oauthRouter from "./routes/oauth.js";
import profileRouter from "./routes/profile.js";
import twoFactorRouter from "./routes/twoFactor.js";
import sessionsRouter from "./routes/sessions.js";
import phoneRouter from "./routes/phone.js";
import adminRouter from "./routes/admin.js";

async function main(): Promise<void> {
  await initRateLimiter();

  // Deliberately a log, not a throw: tests import config without the key,
  // and auth stays fail-open without email — but nothing can be delivered.
  if (!config.emailServiceApiKey) {
    logger.error("EMAIL_SERVICE_API_KEY is not set - verification, reset and invite emails cannot be delivered. Set it in .env.");
  }

  const app = express();
  app.disable("x-powered-by");
  // The gateway terminates TLS and sets X-Forwarded-For, so trust its first
  // hop: req.ip (and the per-IP rate limiters) then see the real client.
  app.set("trust proxy", 1);
  // credentials:true so the refresh cookie flows (also via the gateway).
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(express.json({ limit: "100kb" }));
  app.use(
    morgan("combined", {
      stream: { write: (msg: string) => logger.http(msg.trim()) },
    }),
  );

  // All routes are served under /api/auth/* directly — the gateway forwards
  // the path unchanged.
  app.use("/api/auth", authRouter);
  app.use("/api/auth", oauthRouter);
  app.use("/api/auth", profileRouter);
  app.use("/api/auth", twoFactorRouter);
  app.use("/api/auth", sessionsRouter);
  app.use("/api/auth", phoneRouter);
  app.use("/api/auth", adminRouter);

  // Avatar uploads. Served under /api/auth so the gateway forwards the path
  // unchanged — :3000/api/auth/uploads/... works too.
  app.use("/api/auth/uploads", express.static(path.resolve(config.uploadDir)));

  app.use((_req, res) => res.status(404).json({ error: "not found" }));

  // Global error handler: zod validation → 400, upload errors → 400,
  // everything else → 500.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: "validation failed", issues: err.issues });
      return;
    }
    if (err instanceof Error && err.message === "only .csv files are accepted") {
      res.status(400).json({ error: err.message });
      return;
    }
    if (err instanceof Error && err.name === "MulterError") {
      const code = (err as { code?: string }).code;
      const message =
        code === "LIMIT_FILE_SIZE"
          ? "file must be at most 200 KB"
          : code === "LIMIT_UNEXPECTED_FILE"
            ? "unexpected file field in upload"
            : code === "LIMIT_FILE_COUNT"
              ? "too many files in upload"
              : "file upload failed: " + err.message;
      res.status(400).json({ error: message });
      return;
    }
    logger.error(
      `unhandled: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
    );
    res.status(500).json({ error: "internal server error" });
  });

  const server = app.listen(config.port, () => {
    logger.info(`auth-service listening on :${config.port}`);
  });

  const shutdown = (signal: string): void => {
    logger.info(`received ${signal} — shutting down`);
    server.close(() => {
      disconnectDb()
        .catch((err: unknown) =>
          logger.error(
            `db disconnect failed: ${err instanceof Error ? err.message : String(err)}`,
          ),
        )
        .finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error(`fatal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
