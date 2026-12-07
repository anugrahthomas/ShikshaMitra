import { describe, expect, test, vi } from "vitest";
import jwt from "jsonwebtoken";

// auth.ts reads the shared JWT_SECRET from config, which throws
// when unset — pin a test secret here so the suite does not depend
// on the machine's .env.
const TEST_SECRET = "0123456789abcdef0123456789abcdef";
vi.mock("../src/config.js", () => ({
  config: { jwtSecret: "0123456789abcdef0123456789abcdef" },
}));

import {
  MEETING_JOIN_TOKEN_PURPOSE,
  meetingJoinAllowed,
  verifyMeetingJoinToken,
} from "../src/auth.js";

/**
 * Meeting join tokens: signed by the meetings-service when a meeting
 * password is entered correctly, verified here at join-room. Purpose
 * "meeting-join", subject = the meeting code, 10-minute expiry.
 */

function joinTokenFor(code: string): string {
  return jwt.sign({ sub: code, purpose: "meeting-join" }, TEST_SECRET, { expiresIn: 600 });
}

describe("verifyMeetingJoinToken", () => {
  test("a valid token passes for its meeting code", () => {
    expect(MEETING_JOIN_TOKEN_PURPOSE).toBe("meeting-join");
    expect(verifyMeetingJoinToken(joinTokenFor("Ab3dEf7hJk"), "Ab3dEf7hJk")).toBe(true);
  });

  test("a missing token is refused", () => {
    expect(verifyMeetingJoinToken("", "Ab3dEf7hJk")).toBe(false);
  });

  test("a garbage token is refused", () => {
    expect(verifyMeetingJoinToken("not-a-token", "Ab3dEf7hJk")).toBe(false);
  });

  test("an expired token is refused", () => {
    const token = jwt.sign(
      { sub: "Ab3dEf7hJk", purpose: "meeting-join" },
      TEST_SECRET,
      { expiresIn: -10 },
    );
    expect(verifyMeetingJoinToken(token, "Ab3dEf7hJk")).toBe(false);
  });

  test("a token with the wrong purpose is refused", () => {
    const token = jwt.sign({ sub: "Ab3dEf7hJk", purpose: "2fa" }, TEST_SECRET, {
      expiresIn: 600,
    });
    expect(verifyMeetingJoinToken(token, "Ab3dEf7hJk")).toBe(false);
  });

  test("a token for another meeting code is refused", () => {
    expect(verifyMeetingJoinToken(joinTokenFor("Zx9kMn2pQr"), "Ab3dEf7hJk")).toBe(false);
  });

  test("a token signed with a different secret is refused", () => {
    const token = jwt.sign(
      { sub: "Ab3dEf7hJk", purpose: "meeting-join" },
      "ffffffffffffffffffffffffffffffff",
      { expiresIn: 600 },
    );
    expect(verifyMeetingJoinToken(token, "Ab3dEf7hJk")).toBe(false);
  });
});

describe("meetingJoinAllowed", () => {
  test("no meeting (404) falls through to the ad-hoc rules", () => {
    expect(meetingJoinAllowed(null, undefined, "Ab3dEf7hJk")).toBe(true);
  });

  test("a meeting without a password needs no token", () => {
    expect(meetingJoinAllowed({ hasPassword: false }, undefined, "Ab3dEf7hJk")).toBe(true);
  });

  test("a password meeting refuses a join with no token", () => {
    expect(meetingJoinAllowed({ hasPassword: true }, undefined, "Ab3dEf7hJk")).toBe(false);
  });

  test("a password meeting refuses a non-string token", () => {
    expect(meetingJoinAllowed({ hasPassword: true }, 42, "Ab3dEf7hJk")).toBe(false);
    expect(meetingJoinAllowed({ hasPassword: true }, null, "Ab3dEf7hJk")).toBe(false);
  });

  test("a password meeting admits a valid token for its code", () => {
    expect(
      meetingJoinAllowed({ hasPassword: true }, joinTokenFor("Ab3dEf7hJk"), "Ab3dEf7hJk"),
    ).toBe(true);
  });

  test("a password meeting refuses a valid token for another code", () => {
    expect(
      meetingJoinAllowed({ hasPassword: true }, joinTokenFor("Zx9kMn2pQr"), "Ab3dEf7hJk"),
    ).toBe(false);
  });
});
