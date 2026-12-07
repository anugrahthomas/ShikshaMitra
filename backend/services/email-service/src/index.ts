import express from "express";
import morgan from "morgan";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { initRateLimiter } from "./middleware/rateLimit.js";
import { jsonErrorHandler } from "./middleware/jsonErrorHandler.js";
import { initMailer } from "./mailer.js";
import { emailRouter } from "./routes/email.js";

async function main(): Promise<void> {
  initMailer(); // builds transports, logs active providers (config throws if API key missing)
  await initRateLimiter();

  const app = express();
  app.disable("x-powered-by");
  // No CORS — server-to-server only; the gateway applies browser CORS.
  app.use(express.json({ limit: "256kb" }));
  app.use(
    morgan("combined", {
      stream: { write: (msg: string) => logger.http(msg.trim()) },
    }),
  );

  app.use(emailRouter);

  app.use((_req, res) => res.status(404).json({ error: "not found" }));

  // Global error handler: a malformed JSON body must be a JSON 400, not
  // Express's default HTML error page. Anything else is a JSON 500.
  app.use(jsonErrorHandler);

  app.listen(config.port, () => {
    logger.info(`email-service listening on :${config.port}`);
  });
}

main().catch((err) => {
  logger.error(`fatal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
