import type { NextFunction, Request, Response } from "express";
import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes } from "rate-limiter-flexible";
import { Redis } from "ioredis";
import { config } from "../config.js";
import { logger } from "../logger.js";

type Limiter = RateLimiterRedis | RateLimiterMemory;

let initialised = false;
let redisClient: Redis | null = null;
/** One limiter per mount, so one mount's traffic cannot starve another's. */
const limiters = new Map<string, Limiter>();

/**
 * Prefer Redis so limits are shared across gateway instances; fall back to
 * in-memory when Redis is unreachable (limits then apply per instance).
 * Per-mount limiters are created lazily by getLimiter() once this has run.
 */
export async function initRateLimiter(): Promise<void> {
  let redis: Redis | null = null;
  try {
    redis = new Redis(config.redisUrl, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
    });
    redis.on("error", () => {
      /* fail-open is handled per request below */
    });
    await redis.ping();
    redisClient = redis;
    logger.info("rate limiter: redis store");
  } catch (err) {
    // The client would otherwise retry forever in the background.
    redis?.disconnect();
    redisClient = null;
    logger.warn(
      "rate limiter: redis unreachable (" +
        (err instanceof Error ? err.message : String(err)) +
        ") — using in-memory store",
    );
  }
  initialised = true;
}

/**
 * Stop the Redis client (if any) and drop the limiters — lets tests and
 * graceful shutdown exit instead of hanging on a retrying client.
 */
export function closeRateLimiter(): void {
  limiters.clear();
  initialised = false;
  if (redisClient) {
    redisClient.disconnect();
    redisClient = null;
  }
}

/**
 * The limiter for one mount ("media", "auth", "email", "meetings", or
 * "default"). Each mount gets its own budget and its own store namespace,
 * so a flood on /api/media cannot consume /api/auth's allowance.
 * Returns null until initRateLimiter() has run.
 */
function getLimiter(mount: string): Limiter | null {
  if (!initialised) return null;
  const existing = limiters.get(mount);
  if (existing) return existing;
  const opts = {
    points: config.rateLimitPoints,
    duration: config.rateLimitDuration,
    keyPrefix: "gw-ratelimit:" + mount,
  };
  const created: Limiter = redisClient
    ? new RateLimiterRedis({ ...opts, storeClient: redisClient })
    : new RateLimiterMemory(opts);
  limiters.set(mount, created);
  return created;
}

/**
 * Limit proxied API calls per IP, with a separate budget per mount.
 * Fails open if the store errors.
 */
export function rateLimit(mount = "default") {
  const limiter = getLimiter(mount);
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!limiter) {
      next();
      return;
    }
    try {
      await limiter.consume(req.ip ?? "unknown");
      next();
    } catch (err) {
      if (err instanceof RateLimiterRes) {
        res.setHeader("Retry-After", String(Math.ceil(err.msBeforeNext / 1000)));
        res.status(429).json({ error: "too many requests" });
      } else {
        logger.warn("rate limiter error, allowing request: " + String(err));
        next();
      }
    }
  };
}
