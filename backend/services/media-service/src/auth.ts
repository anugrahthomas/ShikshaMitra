import jwt from "jsonwebtoken";
import { config } from "./config.js";

export interface TokenPayload {
  sub: string;
  email: string;
  name: string;
  role: "teacher" | "student";
}

/**
 * Verify an auth-service access token (HS256, shared JWT_SECRET).
 * Returns the payload, or null when the token is missing/invalid/expired.
 * The name and role claims ride on the token (auth-service puts them
 * there); tokens issued before the role claim carry no role and read
 * as student, matching the meetings-service.
 */
export function verifyAccessToken(token: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (typeof decoded === "string" || !decoded.sub || !decoded.email) return null;
    return {
      sub: String(decoded.sub),
      email: String(decoded.email),
      name: typeof decoded.name === "string" ? decoded.name : "",
      role: decoded.role === "teacher" ? "teacher" : "student",
    };
  } catch {
    return null;
  }
}

/**
 * Meeting join tokens (HS256, shared JWT_SECRET). The meetings-service
 * signs one when a meeting password is entered correctly (see its
 * src/services/joinTokens.ts); the join-room handler verifies it here
 * so a password meeting cannot be entered by typing the room code.
 * The purpose claim keeps a join token from ever passing as an access
 * token, and the subject must be exactly this meeting's code. The
 * token is bound to the meeting code only — shareable within its
 * 10-minute life, which is inherent to a shared meeting password.
 */
export const MEETING_JOIN_TOKEN_PURPOSE = "meeting-join";

export function verifyMeetingJoinToken(token: string, meetingCode: string): boolean {
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (typeof decoded === "string") return false;
    return decoded.sub === meetingCode && decoded.purpose === MEETING_JOIN_TOKEN_PURPOSE;
  } catch {
    return false;
  }
}

/**
 * The password gate for one join, in pure form (the socket handler has
 * no test harness, so this is what the tests pin). No meeting (a 404
 * from the meetings-service) falls through to the ad-hoc rules, and a
 * meeting without a password needs no token; a password meeting admits
 * only a joiner holding a valid token for this meeting's code.
 */
export function meetingJoinAllowed(
  meeting: { hasPassword: boolean } | null,
  joinToken: unknown,
  meetingCode: string,
): boolean {
  if (!meeting) return true;
  if (!meeting.hasPassword) return true;
  return typeof joinToken === "string" && verifyMeetingJoinToken(joinToken, meetingCode);
}
