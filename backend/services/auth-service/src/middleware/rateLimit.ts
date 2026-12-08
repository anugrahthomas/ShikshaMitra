import type { NextFunction, Request, Response } from "express";
import { RateLimiterMemory, RateLimiterRedis, RateLimiterRes } from "rate-limiter-flexible";
import { Redis } from "ioredis";
import { config } from "../config.js";
import { logger } from "../logger.js";

type Limiter = RateLimiterRedis | RateLimiterMemory;

let strict: Limiter | null = null;
let general: Limiter | null = null;

/**
 * Prefer Redis so limits are shared across instances; fall back to in-memory
 * when Redis is unreachable. Both limiters fail open on store errors.
 */
export async function initRateLimiter(): Promise<void> {
  try {
    const redis = new Redis(config.redisUrl, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
    });
    redis.on("error", () => {
      /* fail-open is handled per request below */
    });
    await redis.ping();
    strict = new RateLimiterRedis({
      points: 20,
      duration: 15 * 60,
      keyPrefix: "auth-ratelimit-strict",
      storeClient: redis,
    });
    general = new RateLimiterRedis({
      points: 300,
      duration: 15 * 60,
      keyPrefix: "auth-ratelimit-general",
      storeClient: redis,
    });
    logger.info("rate limiter: redis store");
  } catch (err) {
    strict = new RateLimiterMemory({ points: 20, duration: 15 * 60 });
    general = new RateLimiterMemory({ points: 300, duration: 15 * 60 });
    logger.warn(
      `rate limiter: redis unreachable (${err instanceof Error ? err.message : String(err)}) — using in-memory store`,
    );
  }
}

function build(get: () => Limiter | null) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const limiter = get();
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

/** 20 req / 15 min per IP — signup, login, password reset, resend. */
export const strictLimiter = (): ((
  req: Request,
  res: Response,
  next: NextFunction,
) => Promise<void>) => build(() => strict);

/** 300 req / 15 min per IP — everything else. */
export const generalLimiter = (): ((
  req: Request,
  res: Response,
  next: NextFunction,
) => Promise<void>) => build(() => general);
