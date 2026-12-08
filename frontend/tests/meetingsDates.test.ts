import { describe, expect, test } from "vitest";
import {
  dayKey,
  flattenOccurrences,
  groupByDay,
  isUpcomingClass,
  monthGrid,
  toInputValue,
} from "../src/meetings/dates.ts";
import type { Meeting } from "../src/store/meetingsApi.ts";

function meeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    code: "Ab3dEf7hJk",
    title: "Maths 101",
    description: null,
    ownerId: "user-1",
    ownerName: "Ana",
    type: "scheduled",
    status: "scheduled",
    startAt: "2026-11-24T10:00:00.000Z",
    endAt: "2026-11-24T11:00:00.000Z",
    timezone: "Asia/Kolkata",
    hasPassword: false,
    recurrence: null,
    createdAt: "2026-11-20T00:00:00.000Z",
    updatedAt: "2026-11-20T00:00:00.000Z",
    occurrences: [{ index: 0, startAt: "2026-11-24T10:00:00.000Z", endAt: "2026-11-24T11:00:00.000Z" }],
    ...overrides,
  };
}

describe("monthGrid", () => {
  test("November 2026 starts on a Sunday and has 5 weeks", () => {
    const weeks = monthGrid(2026, 10);
    expect(weeks).toHaveLength(5);
    expect(weeks[0][0].date.getDate()).toBe(1);
    expect(weeks[0][0].inMonth).toBe(true);
    expect(weeks.flat()).toHaveLength(35);
    expect(weeks.flat().filter((c) => c.inMonth)).toHaveLength(30);
  });

  test("a month starting mid-week pads with the previous month", () => {
    // December 2026 starts on a Tuesday.
    const weeks = monthGrid(2026, 11);
    expect(weeks[0][0].inMonth).toBe(false);
    expect(weeks[0][0].date.getDate()).toBe(29); // Nov 29
    expect(weeks[0][2].date.getDate()).toBe(1);
    expect(weeks[0][2].inMonth).toBe(true);
    expect(weeks.flat().filter((c) => c.inMonth)).toHaveLength(31);
  });
});

describe("dayKey", () => {
  test("pads month and day", () => {
    expect(dayKey(new Date(2026, 0, 5, 9, 30))).toBe("2026-01-05");
    expect(dayKey(new Date(2026, 10, 24, 23, 59))).toBe("2026-11-24");
  });
});

describe("flattenOccurrences + groupByDay", () => {
  test("flattens and sorts by start time", () => {
    const late = meeting({
      code: "Zz9yXw8vUt",
      occurrences: [{ index: 0, startAt: "2026-11-25T09:00:00.000Z", endAt: null }],
    });
    const rows = flattenOccurrences([late, meeting()]);
    expect(rows).toHaveLength(2);
    expect(rows[0].meeting.code).toBe("Ab3dEf7hJk");
    expect(rows[1].meeting.code).toBe("Zz9yXw8vUt");
  });

  test("groups rows under their local day key", () => {
    const rows = flattenOccurrences([meeting()]);
    const grouped = groupByDay(rows);
    expect(grouped.get(dayKey(new Date("2026-11-24T10:00:00.000Z")))).toHaveLength(1);
  });

  test("a meeting without occurrences contributes nothing", () => {
    expect(flattenOccurrences([meeting({ occurrences: [] })])).toHaveLength(0);
  });
});

describe("isUpcomingClass", () => {
  const inProgress = Date.parse("2026-11-24T10:30:00.000Z");

  test("keeps scheduled classes joinable in the agenda until they end", () => {
    const [row] = flattenOccurrences([meeting()]);
    expect(isUpcomingClass(row, inProgress)).toBe(true);
    expect(isUpcomingClass(row, Date.parse("2026-11-24T11:00:00.000Z"))).toBe(false);
  });

  test("excludes cancelled classes and treats unscheduled end times as open history entries", () => {
    const [cancelled, openEnded] = flattenOccurrences([
      meeting({ status: "cancelled" }),
      meeting({ occurrences: [{ index: 0, startAt: "2026-11-24T10:00:00.000Z", endAt: null }] }),
    ]);
    expect(isUpcomingClass(cancelled, inProgress)).toBe(false);
    expect(isUpcomingClass(openEnded, inProgress)).toBe(false);
    expect(isUpcomingClass(openEnded, Date.parse("2026-11-24T09:59:00.000Z"))).toBe(true);
  });
});

describe("toInputValue", () => {
  test("formats a local datetime for datetime-local inputs", () => {
    expect(toInputValue(new Date(2026, 10, 24, 9, 5))).toBe("2026-11-24T09:05");
  });
});
