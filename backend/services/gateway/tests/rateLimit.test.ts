import { afterAll, expect, test } from "vitest";
import type { NextFunction, Request, Response } from "express";

// Points must be set before the module (and its config) loads, so the
// 429 path is reachable after just a couple of requests.
process.env.RATE_LIMIT_POINTS = "2";

const { closeRateLimiter, initRateLimiter, rateLimit } = await import(
  "../src/middleware/rateLimit.js"
);

afterAll(() => {
  // Stops the retrying Redis client (if any) so the process can exit.
  closeRateLimiter();
});

interface Captured {
  statusCode: number | null;
  body: unknown;
  headers: Record<string, string>;
  nextCalled: boolean;
}

function mock(): {
  req: Request;
  res: Response;
  next: NextFunction;
  captured: Captured;
} {
  const captured: Captured = { statusCode: null, body: null, headers: {}, nextCalled: false };
  const req = { ip: "127.0.0.1" } as unknown as Request;
  const res = {
    setHeader: (key: string, value: string) => {
      captured.headers[key] = value;
    },
    status: (code: number) => {
      captured.statusCode = code;
      return res;
    },
    json: (body: unknown) => {
      captured.body = body;
      return res;
    },
  } as unknown as Response;
  const next: NextFunction = () => {
    captured.nextCalled = true;
  };
  return { req, res, next, captured };
}

test("rateLimit passes through when the limiter is not initialised", async () => {
  const { req, res, next, captured } = mock();
  await rateLimit()(req, res, next);
  expect(captured.nextCalled).toBe(true);
  expect(captured.statusCode).toBe(null);
});

test("rateLimit allows the configured points then answers 429", async () => {
  // No Redis is running here, so init falls back to the in-memory store.
  await initRateLimiter();
  const handler = rateLimit();
  for (let i = 0; i < 2; i++) {
    const m = mock();
    await handler(m.req, m.res, m.next);
    expect(m.captured.nextCalled).toBe(true);
  }
  const blocked = mock();
  await handler(blocked.req, blocked.res, blocked.next);
  expect(blocked.captured.nextCalled).toBe(false);
  expect(blocked.captured.statusCode).toBe(429);
  expect(blocked.captured.body).toEqual({ error: "too many requests" });
  expect(blocked.captured.headers["Retry-After"]).toBeTruthy();
});
