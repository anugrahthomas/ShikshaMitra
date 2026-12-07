import type { NextFunction, Request, Response } from "express";
import { logger } from "../logger.js";

/**
 * Global error handler (mounted last in index.ts). A malformed JSON body
 * must be a JSON 400, not Express's default HTML error page. Anything
 * else is a JSON 500.
 */
export function jsonErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: "malformed JSON body" });
    return;
  }
  logger.error(
    "unhandled: " + (err instanceof Error ? (err.stack ?? err.message) : String(err)),
  );
  if (!res.headersSent) {
    res.status(500).json({ error: "internal server error" });
  }
}
