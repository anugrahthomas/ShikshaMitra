import {
  BREAKOUT_DURATION_MAX_MINUTES,
  BREAKOUT_DURATION_MIN_MINUTES,
  BREAKOUT_NAME_MAX_LENGTH,
} from "./protocol.ts";

/**
 * Breakout rooms: pure helpers, unit-tested in tests/breakouts.test.ts.
 * The panel and the engine share these so the client-side guards
 * match the server rules exactly (rename 1-40 chars, duration 1-180
 * minutes, blank duration = no limit).
 */

/**
 * Remaining time until a session ends, for the panel countdown and
 * the header chip. Null when the session has no time limit. The
 * caller ticks `now` (a 1s interval in the panel / CallPage) — this
 * function only formats one instant, so it stays pure and testable.
 */
export function formatBreakoutRemaining(endsAt: number | null, now: number): string | null {
  if (endsAt === null) return null;
  const remainingMs = endsAt - now;
  if (remainingMs <= 0) return "time is up";
  const totalSeconds = Math.floor(remainingMs / 1000);
  if (totalSeconds < 60) return "less than a minute left";
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes + ":" + String(seconds).padStart(2, "0") + " left";
}

/**
 * Parse the duration number input. Blank means no limit (null — the
 * caller sends no durationMinutes). A non-blank value outside 1-180
 * or not an integer is also null, so the caller must tell blank and
 * invalid apart by checking the raw text first.
 */
export function parseBreakoutDurationMinutes(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (!/^\d+$/.test(trimmed)) return null;
  const minutes = Number(trimmed);
  if (
    !Number.isInteger(minutes) ||
    minutes < BREAKOUT_DURATION_MIN_MINUTES ||
    minutes > BREAKOUT_DURATION_MAX_MINUTES
  ) {
    return null;
  }
  return minutes;
}

/**
 * Trim a room name and accept it only when 1-40 chars remain — the
 * server rule for rename-breakout. Returns the trimmed name, or null
 * when it is empty or too long.
 */
export function normalizeBreakoutName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length < 1 || trimmed.length > BREAKOUT_NAME_MAX_LENGTH) return null;
  return trimmed;
}
