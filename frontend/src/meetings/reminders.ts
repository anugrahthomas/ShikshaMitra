import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { OccurrenceRow } from "./dates.ts";

const CHANGE_EVENT = "class-reminders-changed";

interface Reminder {
  id: string;
  code: string;
  title: string;
  start: number;
}

const storageKey = (userId: string) => `shikshamitra-class-reminders:${userId}`;
const fallback = new Map<string, string>();

function snapshot(userId: string): string {
  try {
    return localStorage.getItem(storageKey(userId)) ?? "[]";
  } catch {
    return fallback.get(userId) ?? "[]";
  }
}

function parse(value: string): Reminder[] {
  try {
    const entries: unknown = JSON.parse(value);
    return Array.isArray(entries) ? entries.filter((entry) => entry && typeof entry.id === "string" &&
      typeof entry.code === "string" && typeof entry.title === "string" && Number.isFinite(entry.start)) : [];
  } catch {
    return [];
  }
}

function writeReminders(userId: string, reminders: Reminder[]) {
  const value = JSON.stringify(reminders);
  fallback.set(userId, value);
  try {
    localStorage.setItem(storageKey(userId), value);
  } catch {
    // Keep reminders available in the current tab when storage is blocked.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function reminderId(row: OccurrenceRow): string {
  return `${row.meeting.code}:${row.startAt.toISOString()}`;
}

export function toggleReminder(userId: string, row: OccurrenceRow): void {
  const list = parse(snapshot(userId)).filter((item) => item.start + 30 * 60_000 > Date.now());
  const id = reminderId(row);
  const remaining = list.filter((item) => item.id !== id);
  writeReminders(userId, remaining.length < list.length
    ? remaining
    : [...remaining, { id, code: row.meeting.code, title: row.meeting.title, start: row.startAt.getTime() }]);
}

export function dismissReminder(userId: string, id: string): void {
  writeReminders(userId, parse(snapshot(userId)).filter((item) => item.id !== id));
}

function subscribe(refresh: () => void) {
  window.addEventListener(CHANGE_EVENT, refresh);
  window.addEventListener("storage", refresh);
  return () => {
    window.removeEventListener(CHANGE_EVENT, refresh);
    window.removeEventListener("storage", refresh);
  };
}

export function useReminders(userId: string): Reminder[] {
  const read = useCallback(() => snapshot(userId), [userId]);
  const value = useSyncExternalStore(subscribe, read, () => "[]");
  return useMemo(() => parse(value), [value]);
}

export function dueReminders(reminders: Reminder[], now: number): Reminder[] {
  return reminders.filter(({ start }) => now >= start - 10 * 60_000 && now < start + 30 * 60_000);
}
