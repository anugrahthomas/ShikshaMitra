import type { NextFunction, Request, Response } from "express";
import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes } from "rate-limiter-flexible";
import { Redis } from "ioredis";
import { config } from "../config.js";
import { logger } from "../logger.js";

type Limiter = RateLimiterRedis | RateLimiterMemory;

let limiter: Limiter | null = null;
let redisClient: Redis | null = null;

/**
 * Prefer Redis so limits are shared across gateway instances; fall back to
 * in-memory when Redis is unreachable (limits then apply per instance).
 */
export async function initRateLimiter(): Promise<void> {
  const opts = {
    points: config.rateLimitPoints,
    duration: config.rateLimitDuration,
    keyPrefix: "gw-ratelimit",
  };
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
    limiter = new RateLimiterRedis({ ...opts, storeClient: redis });
    redisClient = redis;
    logger.info("rate limiter: redis store");
  } catch (err) {
    // The client would otherwise retry forever in the background.
    redis?.disconnect();
    limiter = new RateLimiterMemory(opts);
    logger.warn(
      `rate limiter: redis unreachable (${err instanceof Error ? err.message : String(err)}) — using in-memory store`,
    );
  }
}

/**
 * Stop the Redis client (if any) and drop the limiter — lets tests and
 * graceful shutdown exit instead of hanging on a retrying client.
 */
export function closeRateLimiter(): void {
  limiter = null;
  if (redisClient) {
    redisClient.disconnect();
    redisClient = null;
  }
}

/** Limit proxied API calls per IP. Fails open if the store errors. */
export function rateLimit() {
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
        logger.warn(`rate limiter error, allowing request: ${String(err)}`);
        next();
      }
    }
  };
}
