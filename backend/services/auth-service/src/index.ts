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

async function main(): Promise<void> {
  await initRateLimiter();

  const app = express();
  app.disable("x-powered-by");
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

  // Avatar uploads. Served under /api/auth so the gateway forwards the path
  // unchanged — :3000/api/auth/uploads/... works too.
  app.use("/api/auth/uploads", express.static(path.resolve(config.uploadDir)));

  app.use((_req, res) => res.status(404).json({ error: "not found" }));

  // Global error handler: zod validation → 400, everything else → 500.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: "validation failed", issues: err.issues });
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
