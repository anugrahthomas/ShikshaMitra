import { describe, expect, test } from "vitest";
import { attendanceReportSchema } from "../src/validation.js";

function validReport(): Record<string, unknown> {
  return {
    meetingId: "Ab3dEf7hJk",
    roomId: "Ab3dEf7hJk",
    startedAt: 1000,
    endedAt: 70000,
    attendees: [
      { name: "Ana", userId: "u1", joinedAt: 1000, leftAt: 61000, durationMs: 60000, joinCount: 1 },
      { name: "Ben", joinedAt: 2000, leftAt: 32000, durationMs: 30000 },
    ],
  };
}

describe("attendanceReportSchema", () => {
  test("accepts a finished report, with and without userId and joinCount", () => {
    const parsed = attendanceReportSchema.parse(validReport());
    expect(parsed.meetingId).toBe("Ab3dEf7hJk");
    expect(parsed.attendees).toHaveLength(2);
    expect(parsed.attendees[1].userId).toBe(undefined);
    expect(parsed.attendees[1].joinCount).toBe(undefined);
  });

  test("accepts a null meetingId (ad-hoc room shape) and an empty attendee list", () => {
    const parsed = attendanceReportSchema.parse({
      meetingId: null,
      roomId: "room-1",
      startedAt: 1000,
      endedAt: 2000,
      attendees: [],
    });
    expect(parsed.meetingId).toBe(null);
    expect(parsed.attendees).toEqual([]);
  });

  test("an opaque qualitySummary passes through untouched", () => {
    const summary = { meanBitrateKbps: 850, freezes: 2, nested: { a: [1, 2] } };
    const parsed = attendanceReportSchema.parse({ ...validReport(), qualitySummary: summary });
    expect(parsed.qualitySummary).toEqual(summary);
  });

  test("endedAt before startedAt is rejected", () => {
    expect(() =>
      attendanceReportSchema.parse({ ...validReport(), startedAt: 70000, endedAt: 1000 }),
    ).toThrow(/endedAt must not be before startedAt/);
  });

  test("an attendee leaving before joining is rejected", () => {
    const bad = validReport();
    bad.attendees = [{ name: "Ana", joinedAt: 61000, leftAt: 1000, durationMs: 0 }];
    expect(() => attendanceReportSchema.parse(bad)).toThrow(/leftAt must not be before joinedAt/);
  });

  test("negative times and durations are rejected", () => {
    expect(() =>
      attendanceReportSchema.parse({ ...validReport(), startedAt: -1 }),
    ).toThrow();
    const bad = validReport();
    bad.attendees = [{ name: "Ana", joinedAt: 1000, leftAt: 2000, durationMs: -5 }];
    expect(() => attendanceReportSchema.parse(bad)).toThrow();
  });

  test("a missing roomId, a blank name, and a joinCount of 0 are rejected", () => {
    const noRoom = validReport();
    delete noRoom.roomId;
    expect(() => attendanceReportSchema.parse(noRoom)).toThrow();
    const blankName = validReport();
    blankName.attendees = [{ name: "   ", joinedAt: 1000, leftAt: 2000, durationMs: 1000 }];
    expect(() => attendanceReportSchema.parse(blankName)).toThrow();
    const zeroJoins = validReport();
    zeroJoins.attendees = [
      { name: "Ana", joinedAt: 1000, leftAt: 2000, durationMs: 1000, joinCount: 0 },
    ];
    expect(() => attendanceReportSchema.parse(zeroJoins)).toThrow();
  });

  test("more than 500 attendees are rejected", () => {
    const many = validReport();
    const attendees: Record<string, unknown>[] = [];
    for (let i = 0; i < 501; i++) {
      attendees.push({ name: "Person " + i, joinedAt: 1000, leftAt: 2000, durationMs: 1000 });
    }
    many.attendees = attendees;
    expect(() => attendanceReportSchema.parse(many)).toThrow();
  });
});
