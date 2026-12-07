import { describe, expect, test } from "vitest";
import {
  attendanceDurationMs,
  buildAttendanceReport,
  finalizeAttendanceRows,
  type AttendanceRow,
} from "../src/signaling/validation.js";

describe("attendanceDurationMs", () => {
  test("is left minus joined, never negative", () => {
    expect(attendanceDurationMs(1000, 61000)).toBe(60000);
    expect(attendanceDurationMs(1000, 1000)).toBe(0);
    expect(attendanceDurationMs(2000, 1000)).toBe(0);
  });
});

describe("finalizeAttendanceRows", () => {
  test("closes open rows at endedAt and keeps closed rows as-is", () => {
    const rows: AttendanceRow[] = [
      { socketId: "a", name: "Ana", userId: "u1", joinedAt: 1000, leftAt: 61000, durationMs: 60000 },
      { socketId: "b", name: "Ben", joinedAt: 2000 },
    ];
    const out = finalizeAttendanceRows(rows, 32000);
    expect(out).toHaveLength(2);
    expect(out[0].leftAt).toBe(61000);
    expect(out[0].durationMs).toBe(60000);
    expect(out[0].joinCount).toBe(1);
    expect(out[1].leftAt).toBe(32000);
    expect(out[1].durationMs).toBe(30000);
    expect(out[1].userId).toBe(undefined);
  });

  test("a rejoin is a second row, and joinCount counts both sessions", () => {
    const rows: AttendanceRow[] = [
      { socketId: "a1", name: "Ana", userId: "u1", joinedAt: 1000, leftAt: 11000, durationMs: 10000 },
      { socketId: "a2", name: "Ana", userId: "u1", joinedAt: 20000, leftAt: 26000, durationMs: 6000 },
    ];
    const out = finalizeAttendanceRows(rows, 30000);
    expect(out).toHaveLength(2);
    expect(out[0].joinCount).toBe(2);
    expect(out[1].joinCount).toBe(2);
    expect(out[0].durationMs).toBe(10000);
    expect(out[1].durationMs).toBe(6000);
  });

  test("guests are counted by name, signed-in peers by userId", () => {
    const rows: AttendanceRow[] = [
      { socketId: "a", name: "Guest", joinedAt: 1000, leftAt: 2000, durationMs: 1000 },
      { socketId: "b", name: "Guest", joinedAt: 3000, leftAt: 4000, durationMs: 1000 },
      { socketId: "c", name: "Ana", userId: "u1", joinedAt: 1000, leftAt: 2000, durationMs: 1000 },
      { socketId: "d", name: "Ana Renamed", userId: "u1", joinedAt: 3000, leftAt: 4000, durationMs: 1000 },
    ];
    const out = finalizeAttendanceRows(rows, 5000);
    expect(out[0].joinCount).toBe(2);
    expect(out[1].joinCount).toBe(2);
    expect(out[2].joinCount).toBe(2);
    expect(out[3].joinCount).toBe(2);
  });

  test("an empty room finalizes to no attendees", () => {
    expect(finalizeAttendanceRows([], 5000)).toEqual([]);
  });
});

describe("buildAttendanceReport", () => {
  test("carries meetingId, roomId, times and the finalized rows", () => {
    const rows: AttendanceRow[] = [
      { socketId: "a", name: "Ana", userId: "u1", joinedAt: 1000, leftAt: 61000, durationMs: 60000 },
    ];
    const report = buildAttendanceReport("Ab3dEf7hJk", "Ab3dEf7hJk", 1000, 70000, rows);
    expect(report.meetingId).toBe("Ab3dEf7hJk");
    expect(report.roomId).toBe("Ab3dEf7hJk");
    expect(report.startedAt).toBe(1000);
    expect(report.endedAt).toBe(70000);
    expect(report.attendees).toHaveLength(1);
    expect(report.attendees[0].name).toBe("Ana");
    expect(report.qualitySummary).toBe(undefined);
  });

  test("ad-hoc rooms carry a null meetingId", () => {
    const report = buildAttendanceReport(null, "room-1", 1000, 2000, []);
    expect(report.meetingId).toBe(null);
    expect(report.attendees).toEqual([]);
  });

  test("a qualitySummary passes through untouched", () => {
    const summary = { meanBitrateKbps: 850, freezes: 2, nested: { a: [1, 2] } };
    const report = buildAttendanceReport("Ab3dEf7hJk", "Ab3dEf7hJk", 1000, 2000, [], summary);
    expect(report.qualitySummary).toEqual(summary);
  });
});
