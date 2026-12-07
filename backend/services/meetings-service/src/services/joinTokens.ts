import jwt from "jsonwebtoken";
import { config } from "../config.js";

/**
 * Meeting join token: proof that the meeting password was entered
 * correctly, so the media-service can enforce the password at
 * join-room instead of trusting the link page alone. Same shape as
 * the auth-service two-factor token (see auth-service
 * src/services/tokens.ts): a purpose claim so it can never be
 * mistaken for an access token, the meeting code as the subject,
 * signed with the shared JWT_SECRET both services already hold.
 * Short-lived (10 minutes) and bound to the meeting code only — a
 * token is shareable within its life, which is inherent to a shared
 * meeting password; it carries no user identity.
 */
export const MEETING_JOIN_TOKEN_PURPOSE = "meeting-join";
export const MEETING_JOIN_TOKEN_TTL_SECONDS = 600;

export function signMeetingJoinToken(meetingCode: string): string {
  return jwt.sign(
    { sub: meetingCode, purpose: MEETING_JOIN_TOKEN_PURPOSE },
    config.jwtSecret,
    { expiresIn: MEETING_JOIN_TOKEN_TTL_SECONDS },
  );
}

export function verifyMeetingJoinToken(token: string, meetingCode: string): boolean {
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (typeof decoded === "string") return false;
    return decoded.sub === meetingCode && decoded.purpose === MEETING_JOIN_TOKEN_PURPOSE;
  } catch {
    return false;
  }
}
