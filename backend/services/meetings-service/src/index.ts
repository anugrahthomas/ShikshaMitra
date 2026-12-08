import express from "express";
import type { NextFunction, Request, Response } from "express";
import cors from "cors";
import morgan from "morgan";
import { ZodError } from "zod";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { disconnectDb } from "./db.js";
import meetingsRouter from "./routes/meetings.js";

async function main(): Promise<void> {
  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(express.json({ limit: "100kb" }));
  app.use(
    morgan("combined", {
      stream: { write: (msg: string) => logger.http(msg.trim()) },
    }),
  );

  // All routes are served under /api/meetings/* directly — the gateway
  // forwards the path unchanged (same pattern as the auth-service).
  app.use("/api/meetings", meetingsRouter);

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
    logger.info(`meetings-service listening on :${config.port}`);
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
