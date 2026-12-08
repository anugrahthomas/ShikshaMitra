import { describe, expect, test, vi } from "vitest";
import jwt from "jsonwebtoken";

// auth.ts reads the shared JWT_SECRET from config, which throws
// when unset — pin a test secret here so the suite does not depend
// on the machine's .env.
const TEST_SECRET = "0123456789abcdef0123456789abcdef";
vi.mock("../src/config.js", () => ({
  config: { jwtSecret: "0123456789abcdef0123456789abcdef" },
}));

import { meetingJoinAllowed } from "../src/auth.js";
import { resolveMeetingId } from "../src/signaling/validation.js";

/**
 * Join-room decision core for the roomId-as-meeting-code path. The
 * socket handler itself has no test harness in this suite (like
 * admit-waiting / deny-waiting, which have none either), so these
 * tests pin the pure decision the handler runs: resolveMeetingId
 * picks the meeting from the payload or the room id, and
 * meetingJoinAllowed enforces the password gate on it.
 *
 * The decide() below is the handler's gate in pure form: no meeting
 * id -> ad-hoc join; no meeting found (404) -> ad-hoc join; a
 * password meeting without a valid token for that code -> refused
 * with "this meeting is password protected"; anything else -> join.
 */

type Meeting = { hasPassword: boolean } | null;

function decide(args: {
  suppliedMeetingId: unknown;
  roomId: string;
  meeting: Meeting;
  joinToken: unknown;
}): "ad-hoc" | "join" | "refused: this meeting is password protected" {
  const meetingId = resolveMeetingId(args.suppliedMeetingId, args.roomId);
  if (!meetingId) return "ad-hoc";
  if (!args.meeting) return "ad-hoc";
  if (!meetingJoinAllowed(args.meeting, args.joinToken, meetingId)) {
    return "refused: this meeting is password protected";
  }
  return "join";
}

function joinTokenFor(code: string): string {
  return jwt.sign({ sub: code, purpose: "meeting-join" }, TEST_SECRET, { expiresIn: 600 });
}

describe("roomId as the meeting code", () => {
  test("a password meeting joined by roomId alone refuses without a token", () => {
    expect(
      decide({
        suppliedMeetingId: undefined,
        roomId: "Ab3dEf7hJk",
        meeting: { hasPassword: true },
        joinToken: undefined,
      }),
    ).toBe("refused: this meeting is password protected");
  });

  test("a password meeting joined by roomId alone admits a valid token for that code", () => {
    expect(
      decide({
        suppliedMeetingId: undefined,
        roomId: "Ab3dEf7hJk",
        meeting: { hasPassword: true },
        joinToken: joinTokenFor("Ab3dEf7hJk"),
      }),
    ).toBe("join");
  });

  test("a password meeting joined by roomId alone refuses a token for another code", () => {
    expect(
      decide({
        suppliedMeetingId: undefined,
        roomId: "Ab3dEf7hJk",
        meeting: { hasPassword: true },
        joinToken: joinTokenFor("Zx9kMn2pQr"),
      }),
    ).toBe("refused: this meeting is password protected");
  });

  test("a meeting without a password joins by roomId alone with no token", () => {
    expect(
      decide({
        suppliedMeetingId: undefined,
        roomId: "Ab3dEf7hJk",
        meeting: { hasPassword: false },
        joinToken: undefined,
      }),
    ).toBe("join");
  });

  test("a 404 on a 10-char roomId falls through to ad-hoc", () => {
    expect(
      decide({
        suppliedMeetingId: undefined,
        roomId: "Ab3dEf7hJk",
        meeting: null,
        joinToken: undefined,
      }),
    ).toBe("ad-hoc");
  });

  test("a 6-char ad-hoc room code never triggers the meeting path", () => {
    expect(
      decide({
        suppliedMeetingId: undefined,
        roomId: "ABC123",
        meeting: { hasPassword: true },
        joinToken: undefined,
      }),
    ).toBe("ad-hoc");
  });

  test("the link-page path (meetingId supplied) enforces the same gate", () => {
    expect(
      decide({
        suppliedMeetingId: "Ab3dEf7hJk",
        roomId: "Ab3dEf7hJk",
        meeting: { hasPassword: true },
        joinToken: undefined,
      }),
    ).toBe("refused: this meeting is password protected");
    expect(
      decide({
        suppliedMeetingId: "Ab3dEf7hJk",
        roomId: "Ab3dEf7hJk",
        meeting: { hasPassword: true },
        joinToken: joinTokenFor("Ab3dEf7hJk"),
      }),
    ).toBe("join");
  });
});
