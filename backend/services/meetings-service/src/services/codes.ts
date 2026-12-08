import { randomBytes } from "node:crypto";

/**
 * Meeting codes: the public meeting id, the room id and the last part of the
 * shareable link (/m/<code>). 10 chars from a 57-char alphabet (ambiguous
 * 0/O/1/l removed: lowercase 25 + uppercase 24 + digits 8): 57^10
 * combinations, so guessing a live code is not feasible. Uniqueness is
 * also enforced by the DB unique index; the store retries on collision.
 */
const CODE_ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const MEETING_CODE_LENGTH = 10;

export function newMeetingCode(): string {
  const bytes = randomBytes(MEETING_CODE_LENGTH);
  let code = "";
  for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return code;
}

export function isMeetingCode(value: string): boolean {
  if (value.length !== MEETING_CODE_LENGTH) return false;
  for (const ch of value) if (!CODE_ALPHABET.includes(ch)) return false;
  return true;
}
