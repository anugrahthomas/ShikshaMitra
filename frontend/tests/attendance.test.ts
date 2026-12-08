import { describe, expect, test } from "vitest";
import {
  attendanceCsvFileName,
  attendanceSnapshotUrl,
  attendanceToCsv,
  formatDurationMs,
  normalizeAttendanceReport,
  type NormalizedAttendanceReport,
} from "../src/meetings/attendance.ts";

function sampleReport(): NormalizedAttendanceReport {
  return {
    meetingId: "Ab3dEf7hJk",
    roomId: "Ab3dEf7hJk",
    startedAt: Date.parse("2026-11-24T10:00:00.000Z"),
    endedAt: Date.parse("2026-11-24T11:00:00.000Z"),
    attendees: [
      { name: "Ana", userId: "u1", joinedAt: 1000, leftAt: 61000, durationMs: 60000, joinCount: 1 },
      { name: "Ben", joinedAt: 2000, leftAt: 92000, durationMs: 90000, joinCount: 2 },
    ],
  };
}

describe("formatDurationMs", () => {
  test("seconds, minutes and hours", () => {
    expect(formatDurationMs(0)).toBe("0s");
    expect(formatDurationMs(45000)).toBe("45s");
    expect(formatDurationMs(90000)).toBe("1m 30s");
    expect(formatDurationMs(60000)).toBe("1m 0s");
    expect(formatDurationMs(3661000)).toBe("1h 1m 1s");
    expect(formatDurationMs(3600000)).toBe("1h 0m 0s");
  });

  test("negative input clamps to zero", () => {
    expect(formatDurationMs(-5000)).toBe("0s");
  });
});

describe("attendanceToCsv", () => {
  test("header plus one row per join session", () => {
    const csv = attendanceToCsv(sampleReport());
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe("Name,User ID,Joined,Left,Duration,Joins");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("Ana");
    expect(lines[1]).toContain("u1");
    expect(lines[1]).toContain("1m 0s");
    expect(lines[2]).toContain("Ben");
    expect(lines[2]).toContain("1m 30s");
    expect(lines[2].endsWith(",2")).toBe(true);
  });

  test("names with commas and quotes are quoted and escaped", () => {
    const report = sampleReport();
    report.attendees = [
      { name: 'Doe, Jane "JD"', joinedAt: 1000, leftAt: 2000, durationMs: 1000, joinCount: 1 },
    ];
    const csv = attendanceToCsv(report);
    expect(csv).toContain('"Doe, Jane ""JD"""');
  });

  test("an empty report is just the header", () => {
    const report = sampleReport();
    report.attendees = [];
    expect(attendanceToCsv(report).trim()).toBe("Name,User ID,Joined,Left,Duration,Joins");
  });
});

describe("attendanceCsvFileName", () => {
  test("names the file by meeting code and start date", () => {
    expect(attendanceCsvFileName(sampleReport())).toBe("attendance-Ab3dEf7hJk-2026-11-24.csv");
  });

  test("ad-hoc rooms fall back to the room id", () => {
    const report = sampleReport();
    report.meetingId = null;
    report.roomId = "room-1";
    expect(attendanceCsvFileName(report)).toBe("attendance-room-1-2026-11-24.csv");
  });
});

describe("normalizeAttendanceReport", () => {
  test("converts the stored ISO strings to epoch-ms", () => {
    const normalized = normalizeAttendanceReport({
      meetingCode: "Ab3dEf7hJk",
      roomId: "Ab3dEf7hJk",
      startedAt: "2026-11-24T10:00:00.000Z",
      endedAt: "2026-11-24T11:00:00.000Z",
      attendees: [],
      createdAt: "2026-11-24T11:00:00.000Z",
      updatedAt: "2026-11-24T11:00:00.000Z",
    });
    expect(normalized.meetingId).toBe("Ab3dEf7hJk");
    expect(normalized.startedAt).toBe(Date.parse("2026-11-24T10:00:00.000Z"));
    expect(normalized.endedAt).toBe(Date.parse("2026-11-24T11:00:00.000Z"));
  });

  test("leaves an epoch-ms snapshot report unchanged", () => {
    const normalized = normalizeAttendanceReport(sampleReport());
    expect(normalized.meetingId).toBe("Ab3dEf7hJk");
    expect(normalized.startedAt).toBe(Date.parse("2026-11-24T10:00:00.000Z"));
  });
});

describe("attendanceSnapshotUrl", () => {
  test("points at the media-service attendance path", () => {
    expect(attendanceSnapshotUrl("Ab3dEf7hJk").endsWith("/api/media/attendance/Ab3dEf7hJk")).toBe(true);
  });
});
