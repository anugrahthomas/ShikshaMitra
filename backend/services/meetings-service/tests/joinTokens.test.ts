import { describe, expect, test, vi } from "vitest";
import jwt from "jsonwebtoken";

// joinTokens reads the shared JWT_SECRET from config, which throws
// when unset — pin a test secret here so the suite does not depend
// on the machine's .env.
const TEST_SECRET = "0123456789abcdef0123456789abcdef";
vi.mock("../src/config.js", () => ({
  config: { jwtSecret: "0123456789abcdef0123456789abcdef" },
}));

import {
  MEETING_JOIN_TOKEN_PURPOSE,
  MEETING_JOIN_TOKEN_TTL_SECONDS,
  signMeetingJoinToken,
  verifyMeetingJoinToken,
} from "../src/services/joinTokens.js";

/**
 * Meeting join tokens: issued by POST /:code/verify-password on a
 * correct password, verified by the media-service at join-room.
 * Purpose "meeting-join", subject = the meeting code, 10-minute
 * expiry, signed with the shared JWT_SECRET.
 */

describe("signMeetingJoinToken / verifyMeetingJoinToken", () => {
  test("a token issued for a code verifies for that code", () => {
    const token = signMeetingJoinToken("Ab3dEf7hJk");
    expect(typeof token).toBe("string");
    expect(token.length).toBeGreaterThan(0);
    expect(verifyMeetingJoinToken(token, "Ab3dEf7hJk")).toBe(true);
  });

  test("the token carries purpose meeting-join, the code as subject, and a 10-minute expiry", () => {
    expect(MEETING_JOIN_TOKEN_PURPOSE).toBe("meeting-join");
    expect(MEETING_JOIN_TOKEN_TTL_SECONDS).toBe(600);
    const token = signMeetingJoinToken("Ab3dEf7hJk");
    const decoded = jwt.verify(token, TEST_SECRET);
    expect(typeof decoded).not.toBe("string");
    if (typeof decoded === "string") return;
    expect(decoded.purpose).toBe("meeting-join");
    expect(decoded.sub).toBe("Ab3dEf7hJk");
    expect(typeof decoded.iat).toBe("number");
    expect(typeof decoded.exp).toBe("number");
    expect((decoded.exp as number) - (decoded.iat as number)).toBe(600);
  });

  test("a token for another meeting code does not verify for this one", () => {
    const token = signMeetingJoinToken("Ab3dEf7hJk");
    expect(verifyMeetingJoinToken(token, "Zx9kMn2pQr")).toBe(false);
    expect(verifyMeetingJoinToken(signMeetingJoinToken("Zx9kMn2pQr"), "Ab3dEf7hJk")).toBe(false);
  });

  test("a token with the wrong purpose does not verify", () => {
    const token = jwt.sign({ sub: "Ab3dEf7hJk", purpose: "2fa" }, TEST_SECRET, {
      expiresIn: 600,
    });
    expect(verifyMeetingJoinToken(token, "Ab3dEf7hJk")).toBe(false);
  });

  test("a token with no purpose does not verify", () => {
    const token = jwt.sign({ sub: "Ab3dEf7hJk" }, TEST_SECRET, { expiresIn: 600 });
    expect(verifyMeetingJoinToken(token, "Ab3dEf7hJk")).toBe(false);
  });

  test("an expired token does not verify", () => {
    const token = jwt.sign(
      { sub: "Ab3dEf7hJk", purpose: "meeting-join" },
      TEST_SECRET,
      { expiresIn: -10 },
    );
    expect(verifyMeetingJoinToken(token, "Ab3dEf7hJk")).toBe(false);
  });

  test("a token signed with a different secret does not verify", () => {
    const token = jwt.sign(
      { sub: "Ab3dEf7hJk", purpose: "meeting-join" },
      "ffffffffffffffffffffffffffffffff",
      { expiresIn: 600 },
    );
    expect(verifyMeetingJoinToken(token, "Ab3dEf7hJk")).toBe(false);
  });

  test("garbage and empty tokens do not verify", () => {
    expect(verifyMeetingJoinToken("not-a-token", "Ab3dEf7hJk")).toBe(false);
    expect(verifyMeetingJoinToken("", "Ab3dEf7hJk")).toBe(false);
  });
});
