import { describe, expect, test } from "vitest";
import { expandRecurrence } from "../src/services/recurrence.js";
import type { RecurrenceRule } from "../src/services/recurrence.js";

const START = new Date("2026-11-24T10:00:00.000Z");
const END = new Date("2026-11-24T11:00:00.000Z");
const WIDE = { from: new Date("2026-11-01T00:00:00.000Z"), to: new Date("2027-06-01T00:00:00.000Z") };

function starts(occs: { startAt: Date }[]): string[] {
  return occs.map((o) => o.startAt.toISOString());
}

test("one-off meeting returns its single occurrence inside the window", () => {
  const occs = expandRecurrence(START, END, null, WIDE.from, WIDE.to);
  expect(occs).toHaveLength(1);
  expect(occs[0].index).toBe(0);
  expect(occs[0].startAt).toEqual(START);
  expect(occs[0].endAt).toEqual(END);
});

test("one-off meeting outside the window returns nothing", () => {
  const occs = expandRecurrence(
    START,
    END,
    null,
    new Date("2026-12-01T00:00:00.000Z"),
    new Date("2027-01-01T00:00:00.000Z"),
  );
  expect(occs).toHaveLength(0);
});

test("daily recurrence steps by the interval and keeps the duration", () => {
  const rule: RecurrenceRule = { freq: "daily", interval: 2, count: 3 };
  const occs = expandRecurrence(START, END, rule, WIDE.from, WIDE.to);
  expect(starts(occs)).toEqual([
    "2026-11-24T10:00:00.000Z",
    "2026-11-26T10:00:00.000Z",
    "2026-11-28T10:00:00.000Z",
  ]);
  expect(occs.map((o) => o.index)).toEqual([0, 1, 2]);
  expect(occs[2].endAt?.toISOString()).toBe("2026-11-28T11:00:00.000Z");
});

test("weekly recurrence lands on the same weekday", () => {
  const rule: RecurrenceRule = { freq: "weekly", interval: 1, count: 3 };
  const occs = expandRecurrence(START, END, rule, WIDE.from, WIDE.to);
  expect(starts(occs)).toEqual([
    "2026-11-24T10:00:00.000Z",
    "2026-12-01T10:00:00.000Z",
    "2026-12-08T10:00:00.000Z",
  ]);
});

test("monthly recurrence clamps to the month length", () => {
  const jan31 = new Date("2026-01-31T10:00:00.000Z");
  const rule: RecurrenceRule = { freq: "monthly", interval: 1, count: 3 };
  // The series is Jan-Mar 2026, so the window must cover it: WIDE starts
  // in November, after this count-3 series has already ended.
  const occs = expandRecurrence(
    jan31,
    null,
    rule,
    new Date("2026-01-01T00:00:00.000Z"),
    new Date("2026-04-01T00:00:00.000Z"),
  );
  expect(starts(occs)).toEqual([
    "2026-01-31T10:00:00.000Z",
    "2026-02-28T10:00:00.000Z",
    "2026-03-31T10:00:00.000Z",
  ]);
  expect(occs[1].endAt).toBe(null);
});

test("until stops the series at the inclusive instant", () => {
  const rule: RecurrenceRule = { freq: "daily", interval: 1, until: "2026-11-26T10:00:00.000Z" };
  const occs = expandRecurrence(START, END, rule, WIDE.from, WIDE.to);
  expect(starts(occs)).toEqual([
    "2026-11-24T10:00:00.000Z",
    "2026-11-25T10:00:00.000Z",
    "2026-11-26T10:00:00.000Z",
  ]);
});

test("the window filters occurrences but count counts from the start", () => {
  const rule: RecurrenceRule = { freq: "daily", interval: 1, count: 5 };
  const occs = expandRecurrence(
    START,
    END,
    rule,
    new Date("2026-11-26T00:00:00.000Z"),
    new Date("2026-11-27T23:59:59.000Z"),
  );
  expect(starts(occs)).toEqual(["2026-11-26T10:00:00.000Z", "2026-11-27T10:00:00.000Z"]);
  expect(occs.map((o) => o.index)).toEqual([2, 3]);
});

describe("MAX_OCCURRENCES cap", () => {
  test("an unbounded daily series stops at 200 occurrences", () => {
    const rule: RecurrenceRule = { freq: "daily", interval: 1 };
    const occs = expandRecurrence(
      START,
      END,
      rule,
      WIDE.from,
      new Date("2030-01-01T00:00:00.000Z"),
    );
    expect(occs).toHaveLength(200);
    expect(occs[199].index).toBe(199);
  });
});

describe("fast-forward past the cap", () => {
  test("a daily series started 300+ days ago still shows upcoming occurrences", () => {
    const oldStart = new Date("2026-01-01T10:00:00.000Z");
    const oldEnd = new Date("2026-01-01T11:00:00.000Z");
    const rule: RecurrenceRule = { freq: "daily", interval: 1 };
    const occs = expandRecurrence(
      oldStart,
      oldEnd,
      rule,
      new Date("2026-11-24T00:00:00.000Z"),
      new Date("2026-11-30T23:59:59.000Z"),
    );
    expect(starts(occs)).toEqual([
      "2026-11-24T10:00:00.000Z",
      "2026-11-25T10:00:00.000Z",
      "2026-11-26T10:00:00.000Z",
      "2026-11-27T10:00:00.000Z",
      "2026-11-28T10:00:00.000Z",
      "2026-11-29T10:00:00.000Z",
      "2026-11-30T10:00:00.000Z",
    ]);
    expect(occs[0].index).toBe(327);
    expect(occs[6].index).toBe(333);
  });

  test("a weekly series started months ago fast-forwards to the window", () => {
    const oldStart = new Date("2026-01-05T10:00:00.000Z");
    const oldEnd = new Date("2026-01-05T11:00:00.000Z");
    const rule: RecurrenceRule = { freq: "weekly", interval: 1 };
    const occs = expandRecurrence(
      oldStart,
      oldEnd,
      rule,
      new Date("2026-11-24T00:00:00.000Z"),
      new Date("2026-12-08T23:59:59.000Z"),
    );
    // Mondays: Jan 5 + 47 weeks (329 days) is Nov 30; index 46 is Nov 23,
    // which is before the window.
    expect(starts(occs)).toEqual([
      "2026-11-30T10:00:00.000Z",
      "2026-12-07T10:00:00.000Z",
    ]);
    expect(occs[0].index).toBe(47);
  });

  test("a monthly series fast-forwards across short months", () => {
    const jan31 = new Date("2026-01-31T10:00:00.000Z");
    const rule: RecurrenceRule = { freq: "monthly", interval: 1 };
    const occs = expandRecurrence(
      jan31,
      null,
      rule,
      new Date("2026-11-01T00:00:00.000Z"),
      new Date("2027-02-01T00:00:00.000Z"),
    );
    expect(starts(occs)).toEqual([
      "2026-11-30T10:00:00.000Z",
      "2026-12-31T10:00:00.000Z",
      "2027-01-31T10:00:00.000Z",
    ]);
    expect(occs.map((o) => o.index)).toEqual([10, 11, 12]);
  });

  test("count still stops the series after fast-forward", () => {
    const rule: RecurrenceRule = { freq: "daily", interval: 1, count: 5 };
    const occs = expandRecurrence(
      START,
      END,
      rule,
      new Date("2026-12-01T00:00:00.000Z"),
      new Date("2026-12-31T23:59:59.000Z"),
    );
    expect(occs).toHaveLength(0);
  });

  test("the 200 cap applies to returned occurrences, not iterations from 0", () => {
    const oldStart = new Date("2026-01-01T10:00:00.000Z");
    const oldEnd = new Date("2026-01-01T11:00:00.000Z");
    const rule: RecurrenceRule = { freq: "daily", interval: 1 };
    // The 200th occurrence from Nov 24 lands Jun 11 2027, so the window
    // must extend past it: with `to` at Jun 1 only 189 fit in the window.
    const occs = expandRecurrence(
      oldStart,
      oldEnd,
      rule,
      new Date("2026-11-24T00:00:00.000Z"),
      new Date("2027-07-01T00:00:00.000Z"),
    );
    expect(occs).toHaveLength(200);
    expect(occs[0].index).toBe(327);
    expect(occs[199].index).toBe(526);
    expect(occs[199].startAt.toISOString()).toBe("2027-06-11T10:00:00.000Z");
  });
});
