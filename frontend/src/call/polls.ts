import {
  POLL_DURATION_MAX_MINUTES,
  POLL_DURATION_MIN_MINUTES,
  type PollView,
} from "./protocol.ts";

/**
 * Polls: pure helpers, unit-tested in tests/polls.test.ts. The panel
 * and the engine share these so the client-side guards match the
 * server rules exactly (duration 1-60 minutes, blank = no limit;
 * quiz is single-choice only with a required correct option).
 */

/**
 * Parse the duration number input. Blank means no limit (null — the
 * caller sends no durationSeconds). A non-blank value outside 1-60
 * or not an integer is also null, so the caller must tell blank and
 * invalid apart by checking the raw text first.
 */
export function parsePollDurationMinutes(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (!/^\d+$/.test(trimmed)) return null;
  const minutes = Number(trimmed);
  if (
    !Number.isInteger(minutes) ||
    minutes < POLL_DURATION_MIN_MINUTES ||
    minutes > POLL_DURATION_MAX_MINUTES
  ) {
    return null;
  }
  return minutes;
}

/**
 * Poll duration in seconds for the create-poll wire payload, from a
 * parsed minute value. Null (blank input) means no limit — undefined,
 * so the caller sends no durationSeconds at all.
 */
export function pollDurationSeconds(minutes: number | null): number | undefined {
  if (minutes === null) return undefined;
  return minutes * 60;
}

/**
 * Remaining time until a timed poll ends, for the card countdown.
 * Null when the poll has no time limit (endsAt absent). The caller
 * ticks `now` (a 1s interval in the panel) — this function only
 * formats one instant, so it stays pure and testable, and it derives
 * from endsAt in the view, so late joiners see the same countdown.
 */
export function formatPollRemaining(endsAt: number | undefined, now: number): string | null {
  if (endsAt === undefined) return null;
  const remainingMs = endsAt - now;
  if (remainingMs <= 0) return "time is up";
  const totalSeconds = Math.floor(remainingMs / 1000);
  if (totalSeconds < 60) return "less than a minute left";
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes + ":" + String(seconds).padStart(2, "0") + " left";
}

/**
 * True when the option is in this client's vote: a single-choice
 * vote is one index, a multi-choice vote is an array of indices.
 */
export function voteIncludes(
  myVote: number | number[] | undefined,
  optionIndex: number,
): boolean {
  if (myVote === undefined) return false;
  if (Array.isArray(myVote)) return myVote.includes(optionIndex);
  return myVote === optionIndex;
}

/**
 * Toggle one option in a multi-choice draft selection, keeping the
 * indices sorted ascending. Pure — the panel holds the draft.
 */
export function toggleMultiSelection(selected: number[], optionIndex: number): number[] {
  if (selected.includes(optionIndex)) {
    return selected.filter((i) => i !== optionIndex);
  }
  return [...selected, optionIndex].sort((a, b) => a - b);
}

/**
 * How many voters picked the correct option on a closed quiz poll —
 * the "N of M answered correctly" line (M is totalVotes). Null for
 * anything that is not a closed quiz with a revealed correct option,
 * so the panel never shows quiz answers while the poll is open.
 */
export function pollCorrectCount(poll: PollView): number | null {
  if (poll.status !== "closed") return null;
  if (!poll.isQuiz) return null;
  if (poll.correctOptionIndex === undefined) return null;
  return poll.counts[poll.correctOptionIndex] ?? 0;
}

/** The create-poll form values the panel hands to the engine. */
export interface CreatePollInput {
  question: string;
  options: string[];
  anonymous: boolean;
  allowMultiple?: boolean;
  durationSeconds?: number;
  isQuiz?: boolean;
  correctOptionIndex?: number;
}

/** The create-poll wire payload: optional fields are omitted, never
 * sent as undefined, matching the server contract. */
export interface CreatePollPayload {
  question: string;
  options: string[];
  anonymous: boolean;
  allowMultiple?: boolean;
  durationSeconds?: number;
  isQuiz?: boolean;
  correctOptionIndex?: number;
}

/**
 * Build the create-poll wire payload, enforcing the server rules
 * client-side: a quiz is single-choice only (never combined with
 * allowMultiple) and needs a correct option; a duration, when given,
 * must be 10-3600 seconds.
 */
export function buildCreatePollPayload(input: CreatePollInput): CreatePollPayload {
  if (input.isQuiz && input.allowMultiple) {
    throw new Error("quiz polls are single-choice only");
  }
  if (input.isQuiz && input.correctOptionIndex === undefined) {
    throw new Error("quiz polls need a correct option");
  }
  if (
    input.durationSeconds !== undefined &&
    (!Number.isInteger(input.durationSeconds) ||
      input.durationSeconds < 10 ||
      input.durationSeconds > 3600)
  ) {
    throw new Error("poll duration must be 10 to 3600 seconds");
  }
  const payload: CreatePollPayload = {
    question: input.question,
    options: input.options,
    anonymous: input.anonymous,
  };
  if (input.allowMultiple) payload.allowMultiple = true;
  if (input.durationSeconds !== undefined) payload.durationSeconds = input.durationSeconds;
  if (input.isQuiz) payload.isQuiz = true;
  if (input.isQuiz && input.correctOptionIndex !== undefined) {
    payload.correctOptionIndex = input.correctOptionIndex;
  }
  return payload;
}
