import type { NextFunction, Request, Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { config } from "../config.js";

/** Constant-time string compare (guards the timingSafeEqual length rule). */
function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

/** Require the shared service key on the x-api-key header. */
export function requireApiKey(req: Request, res: Response, next: NextFunction): void {
  const provided = req.header("x-api-key") ?? "";
  if (!safeEqual(provided, config.apiKey)) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  next();
}
