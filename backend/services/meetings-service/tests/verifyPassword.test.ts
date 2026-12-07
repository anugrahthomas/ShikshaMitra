import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import express from "express";

// The route reads the shared JWT_SECRET from config, which throws
// when unset — pin a test secret here so the suite does not depend
// on the machine's .env. The store is mocked: the route test pins
// the HTTP contract (status + joinToken), not Prisma.
vi.mock("../src/config.js", () => ({
  config: {
    frontendUrl: "http://localhost:5173",
    jwtSecret: "0123456789abcdef0123456789abcdef",
    internalApiKey: "",
  },
}));

const mocks = vi.hoisted(() => {
  return { findMeetingByCode: vi.fn() };
});

vi.mock("../src/store/meetingStore.js", () => ({
  cancelMeeting: vi.fn(),
  createMeeting: vi.fn(),
  duplicateMeeting: vi.fn(),
  findAttendanceReports: vi.fn(),
  findMeetingByCode: mocks.findMeetingByCode,
  listMeetings: vi.fn(),
  saveAttendanceReport: vi.fn(),
  toPublic: vi.fn(),
  toPublicAttendance: vi.fn(),
  updateMeeting: vi.fn(),
}));

import meetingsRouter from "../src/routes/meetings.js";
import { hashMeetingPassword } from "../src/validation.js";
import { verifyMeetingJoinToken } from "../src/services/joinTokens.js";

/**
 * POST /:code/verify-password: a correct password answers ok plus a
 * short-lived join token for join-room; a wrong password answers 401
 * with no token; a meeting without a password answers ok with no
 * token. The 10-attempts/15-min limiter is untouched — each test uses
 * its own code so the limiter never trips mid-suite.
 */

let baseUrl = "";
let server: { close: (cb: () => void) => void } | null = null;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/", meetingsRouter);
  await new Promise<void>((resolve) => {
    const s = app.listen(0, () => {
      const address = s.address();
      const port = typeof address === "object" && address ? address.port : 0;
      baseUrl = "http://127.0.0.1:" + port;
      server = s;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => {
    if (server) server.close(() => resolve());
    else resolve();
  });
});

async function verifyPassword(code: string, password: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(baseUrl + "/" + encodeURIComponent(code) + "/verify-password", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password }),
  });
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

describe("POST /:code/verify-password", () => {
  test("a correct password returns ok plus a join token that verifies for this code", async () => {
    const code = "Ab3dEf7hJk";
    mocks.findMeetingByCode.mockResolvedValueOnce({
      code,
      passwordHash: await hashMeetingPassword("class123"),
    });
    const { status, body } = await verifyPassword(code, "class123");
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(typeof body.joinToken).toBe("string");
    expect(verifyMeetingJoinToken(body.joinToken as string, code)).toBe(true);
  });

  test("a wrong password answers 401 with no token", async () => {
    const code = "Qw4rTy6uIo";
    mocks.findMeetingByCode.mockResolvedValueOnce({
      code,
      passwordHash: await hashMeetingPassword("class123"),
    });
    const { status, body } = await verifyPassword(code, "not-the-password");
    expect(status).toBe(401);
    expect(body.error).toBe("wrong password");
    expect("joinToken" in body).toBe(false);
  });

  test("a meeting without a password answers ok with no token", async () => {
    const code = "Zx9kMn2pQr";
    mocks.findMeetingByCode.mockResolvedValueOnce({ code, passwordHash: null });
    const { status, body } = await verifyPassword(code, "anything-goes");
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect("joinToken" in body).toBe(false);
  });

  test("an unknown meeting code answers 404 with no token", async () => {
    const code = "NoSuchCode1";
    mocks.findMeetingByCode.mockResolvedValueOnce(null);
    const { status, body } = await verifyPassword(code, "class123");
    expect(status).toBe(404);
    expect("joinToken" in body).toBe(false);
  });
});
