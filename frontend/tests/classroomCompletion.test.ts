import { expect, test } from "vitest";
import { occurrenceCalendar } from "../src/meetings/calendar.ts";
import { dueReminders } from "../src/meetings/reminders.ts";
import { greenKey } from "../src/call/cameraEffects.ts";
import { summarizeAttendance } from "../src/meetings/attendance.ts";
import type { Meeting } from "../src/store/meetingsApi.ts";

test("exports the selected calendar occurrence with a reminder and safe line folding", () => {
  const meeting = { code: "Ab3dEf7hJk", title: "गणित, अभ्यास; ".repeat(12), description: "Line one\nBEGIN:VEVENT" } as Meeting;
  const content = occurrenceCalendar({
    meeting, index: 3, startAt: new Date("2026-12-09T04:00:00Z"), endAt: new Date("2026-12-09T05:15:00Z"),
  }, "https://school.example/m/Ab3dEf7hJk", new Date("2026-12-07T10:00:00Z"));
  expect(content).toContain("UID:Ab3dEf7hJk-3@school.example");
  expect(content).toContain("DTSTART:20261209T040000Z\r\nDTEND:20261209T051500Z");
  expect(content).toContain("TRIGGER:-PT10M");
  expect(content.split("\r\n").filter((line) => line === "BEGIN:VEVENT")).toHaveLength(1);
  expect(content.split("\r\n").every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
});

test("reminds the user ten minutes before class and expires after the join window", () => {
  const reminder = { id: "one", code: "code", title: "Class", start: 3_600_000 };
  expect(dueReminders([reminder], reminder.start - 600_001)).toEqual([]);
  expect(dueReminders([reminder], reminder.start - 600_000)).toEqual([reminder]);
  expect(dueReminders([reminder], reminder.start + 1_800_000)).toEqual([]);
});

test("green-screen effects keep neutral colors and key strongly green pixels", () => {
  expect(greenKey(128, 128, 128)).toBe(0);
  expect(greenKey(180, 113, 88)).toBe(0);
  expect(greenKey(12, 180, 19)).toBe(1);
});

test("summarizes a report with unique participants, late joins, and early exits", () => {
  const summary = summarizeAttendance({
    roomId: "room", meetingId: "class", startedAt: 0, endedAt: 300_000,
    attendees: [
      { name: "Student", userId: "s1", joinedAt: 0, leftAt: 200_000, durationMs: 200_000 },
      { name: "Student", userId: "s1", joinedAt: 220_000, leftAt: 300_000, durationMs: 80_000 },
    ],
  });
  expect(summary).toEqual({ participants: 1, duration: "5m 0s", late: 1, early: 1 });
});
