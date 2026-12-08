/**
 * Recurrence expansion — pure functions, no DB. Occurrences are expanded on
 * read, never stored as rows, so editing a series is one row change.
 *
 * Steps are fixed calendar steps on the stored UTC instant: daily adds
 * 24h per interval, weekly adds 7 days, monthly adds calendar months
 * (clamped to the month length, so Jan 31 recurs on Feb 28). Across a
 * daylight-saving change the local wall-clock time therefore shifts by an
 * hour — a known v1 limit, noted in the README.
 */

export interface RecurrenceRule {
  freq: "daily" | "weekly" | "monthly";
  /** every N days / weeks / months */
  interval: number;
  /** stop after this many occurrences in total (first one included) */
  count?: number;
  /** stop at this instant (inclusive) */
  until?: string;
}

export interface Occurrence {
  /** 0-based: 0 is the meeting's own start */
  index: number;
  startAt: Date;
  endAt: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Never expand more than this many occurrences for one meeting. */
export const MAX_OCCURRENCES = 200;

function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * DAY_MS);
}

function addMonths(d: Date, n: number): Date {
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + n;
  const targetYear = year + Math.floor(month / 12);
  const targetMonth = ((month % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  // Anchored on d day-of-month (clamped): Jan 31 gives Feb 28 then Mar 31,
  // never drifting to the 28th after a short month.
  const day = Math.min(d.getUTCDate(), lastDay);
  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      day,
      d.getUTCHours(),
      d.getUTCMinutes(),
      d.getUTCSeconds(),
      d.getUTCMilliseconds(),
    ),
  );
}

// Occurrence number index for a rule, computed from the start (no drift).
function occurrenceAt(rule: RecurrenceRule, startAt: Date, index: number): Date {
  if (rule.freq === "daily") return addDays(startAt, index * rule.interval);
  if (rule.freq === "weekly") return addDays(startAt, index * 7 * rule.interval);
  return addMonths(startAt, index * rule.interval);
}

export function isRecurrenceRule(value: unknown): value is RecurrenceRule {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  if (r.freq !== "daily" && r.freq !== "weekly" && r.freq !== "monthly") return false;
  if (typeof r.interval !== "number" || !Number.isInteger(r.interval) || r.interval < 1) return false;
  if (r.count !== undefined && (typeof r.count !== "number" || !Number.isInteger(r.count) || r.count < 1)) return false;
  if (r.until !== undefined && (typeof r.until !== "string" || Number.isNaN(Date.parse(r.until)))) return false;
  return true;
}

/**
 * First occurrence index at or after `from`, so a long-running series
 * does not burn its whole budget on occurrences before the window.
 * Daily/weekly steps are fixed-size, so the index is arithmetic;
 * monthly steps vary in length, so the index is found by stepping.
 * Returns 0 when the series starts at or after `from`.
 */
function firstIndexAtOrAfter(rule: RecurrenceRule, startAt: Date, from: Date): number {
  if (from.getTime() <= startAt.getTime()) return 0;
  if (rule.freq === "daily" || rule.freq === "weekly") {
    const stepMs = rule.freq === "daily" ? rule.interval * DAY_MS : rule.interval * 7 * DAY_MS;
    return Math.ceil((from.getTime() - startAt.getTime()) / stepMs);
  }
  let index = 0;
  while (occurrenceAt(rule, startAt, index).getTime() < from.getTime()) {
    index++;
  }
  return index;
}

/**
 * Expand a meeting into its occurrences inside [from, to]. `count` counts
 * every occurrence from the start, not just the ones in the window, and
 * the 200 cap applies to the occurrences RETURNED, not to the iterations
 * from index 0 — a daily meeting that started over 200 days ago still
 * shows its upcoming occurrences.
 */
export function expandRecurrence(
  startAt: Date,
  endAt: Date | null,
  rule: RecurrenceRule | null,
  from: Date,
  to: Date,
): Occurrence[] {
  const durationMs = endAt ? endAt.getTime() - startAt.getTime() : null;
  const untilMs = rule?.until ? Date.parse(rule.until) : null;
  const out: Occurrence[] = [];
  if (!rule) {
    if (startAt.getTime() >= from.getTime() && startAt.getTime() <= to.getTime()) {
      out.push({
        index: 0,
        startAt,
        endAt: durationMs === null ? null : new Date(startAt.getTime() + durationMs),
      });
    }
    return out;
  }
  let index = firstIndexAtOrAfter(rule, startAt, from);
  while (out.length < MAX_OCCURRENCES) {
    if (rule.count !== undefined && index >= rule.count) break;
    const current = occurrenceAt(rule, startAt, index);
    if (untilMs !== null && current.getTime() > untilMs) break;
    if (current.getTime() > to.getTime()) break;
    if (current.getTime() >= from.getTime()) {
      out.push({
        index,
        startAt: current,
        endAt: durationMs === null ? null : new Date(current.getTime() + durationMs),
      });
    }
    index++;
  }
  return out;
}
