import type { Meeting } from "../store/meetingsApi.ts";

/**
 * Pure date helpers for the Meetings page (calendar grid, day grouping,
 * display formatting). All grouping is in the viewer's local timezone;
 * the meeting's own timezone is shown next to the time as a label.
 */

export interface DayCell {
  date: Date;
  inMonth: boolean;
}

/** Weeks of a month: 7 columns starting Sunday, padded with the neighbour month's days. */
export function monthGrid(year: number, month: number): DayCell[][] {
  const first = new Date(year, month, 1);
  const startOffset = first.getDay(); // 0 = Sunday
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevDays = new Date(year, month, 0).getDate();
  const cells: DayCell[] = [];
  for (let i = 0; i < startOffset; i++) {
    cells.push({ date: new Date(year, month - 1, prevDays - startOffset + 1 + i), inMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ date: new Date(year, month, d), inMonth: true });
  }
  while (cells.length % 7 !== 0) {
    const n = cells.length - startOffset - daysInMonth + 1;
    cells.push({ date: new Date(year, month + 1, n), inMonth: false });
  }
  const weeks: DayCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Local date key: YYYY-MM-DD in the viewer's timezone. */
export function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Flatten every meeting's occurrences into (meeting, occurrence) pairs. */
export interface OccurrenceRow {
  meeting: Meeting;
  startAt: Date;
  endAt: Date | null;
  index: number;
}

export function flattenOccurrences(meetings: Meeting[]): OccurrenceRow[] {
  const rows: OccurrenceRow[] = [];
  for (const meeting of meetings) {
    for (const occ of meeting.occurrences ?? []) {
      rows.push({
        meeting,
        startAt: new Date(occ.startAt),
        endAt: occ.endAt ? new Date(occ.endAt) : null,
        index: occ.index,
      });
    }
  }
  rows.sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  return rows;
}

export function isUpcomingClass(row: OccurrenceRow, now: number): boolean {
  return row.meeting.status !== "cancelled" &&
    (row.endAt ? row.endAt.getTime() > now : row.startAt.getTime() >= now);
}

/** Group occurrence rows by their local day. */
export function groupByDay(rows: OccurrenceRow[]): Map<string, OccurrenceRow[]> {
  const map = new Map<string, OccurrenceRow[]>();
  for (const row of rows) {
    const key = dayKey(row.startAt);
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  }
  return map;
}

/** "Tue, 24 Nov, 6:00 PM" in the viewer's timezone. */
export function formatStart(date: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/** "6:00 – 7:00 PM" for an occurrence, or just the start when open-ended. */
export function formatRange(start: Date, end: Date | null): string {
  const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  if (!end) return time.format(start);
  return `${time.format(start)} – ${time.format(end)}`;
}

/** Short zone label for a meeting, e.g. "IST" — falls back to the zone name. */
export function zoneLabel(timezone: string, at: Date): string {
  try {
    const parts = new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      timeZoneName: "short",
    }).formatToParts(at);
    return parts.find((p) => p.type === "timeZoneName")?.value ?? timezone;
  } catch {
    return timezone;
  }
}

/** The browser's IANA timezone (default for new meetings). */
export function localTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Common zones for the picker, with the browser zone first. */
export function timezoneOptions(): string[] {
  const local = localTimezone();
  const common = [
    "Asia/Kolkata",
    "Asia/Dubai",
    "Asia/Singapore",
    "Asia/Tokyo",
    "Australia/Sydney",
    "Europe/London",
    "Europe/Berlin",
    "Europe/Moscow",
    "Africa/Cairo",
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "America/Sao_Paulo",
    "UTC",
  ];
  return [local, ...common.filter((z) => z !== local)];
}

/** A datetime-local input value ("2026-11-24T18:30") for an instant. */
export function toInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Parse a datetime-local value back to an instant (local wall time). */
export function fromInputValue(value: string): Date {
  return new Date(value);
}
