import { describe, expect, test } from "vitest";
import {
  autoSplitBreakouts,
  breakoutEndsAt,
  breakoutRoomId,
  breakoutRoomName,
  buildBreakoutAssignment,
  cleanBreakoutBroadcastText,
  cleanBreakoutRoomName,
  classifyMoveToMainTarget,
  isSameBreakoutIdentity,
  isValidBreakoutCount,
  isValidBreakoutDuration,
  isValidBreakoutIndex,
  sanitizeBreakoutAssignments,
} from "../src/signaling/validation.ts";

describe("isValidBreakoutCount", () => {
  test("accepts 1 to 8 and nothing else", () => {
    expect(isValidBreakoutCount(1)).toBe(true);
    expect(isValidBreakoutCount(8)).toBe(true);
    expect(isValidBreakoutCount(4)).toBe(true);
    expect(isValidBreakoutCount(0)).toBe(false);
    expect(isValidBreakoutCount(9)).toBe(false);
    expect(isValidBreakoutCount(2.5)).toBe(false);
    expect(isValidBreakoutCount("2")).toBe(false);
    expect(isValidBreakoutCount(undefined)).toBe(false);
    expect(isValidBreakoutCount(null)).toBe(false);
  });
});

describe("isValidBreakoutIndex", () => {
  test("accepts only in-range integers for the room count", () => {
    expect(isValidBreakoutIndex(0, 3)).toBe(true);
    expect(isValidBreakoutIndex(2, 3)).toBe(true);
    expect(isValidBreakoutIndex(3, 3)).toBe(false);
    expect(isValidBreakoutIndex(-1, 3)).toBe(false);
    expect(isValidBreakoutIndex(1.5, 3)).toBe(false);
    expect(isValidBreakoutIndex("1", 3)).toBe(false);
  });
});

describe("breakoutRoomId", () => {
  test("main id plus :b plus the 1-based number, distinct from the main id", () => {
    expect(breakoutRoomId("abc123", 0)).toBe("abc123:b1");
    expect(breakoutRoomId("abc123", 1)).toBe("abc123:b2");
    expect(breakoutRoomId("abc123", 7)).toBe("abc123:b8");
    expect(breakoutRoomId("abc123", 0)).not.toBe("abc123");
    expect(breakoutRoomId("abc123", 0)).not.toBe(breakoutRoomId("abc123", 1));
  });
});

describe("breakoutRoomName", () => {
  test("names rooms Breakout 1, Breakout 2, ...", () => {
    expect(breakoutRoomName(0)).toBe("Breakout 1");
    expect(breakoutRoomName(1)).toBe("Breakout 2");
    expect(breakoutRoomName(7)).toBe("Breakout 8");
  });
});

describe("autoSplitBreakouts", () => {
  test("7 peers into 3 rooms split 3-2-2", () => {
    const peers = ["a", "b", "c", "d", "e", "f", "g"];
    expect(autoSplitBreakouts(peers, 3)).toEqual([
      ["a", "b", "c"],
      ["d", "e"],
      ["f", "g"],
    ]);
  });

  test("even splits stay even, and every peer appears exactly once", () => {
    const peers = ["a", "b", "c", "d"];
    const split = autoSplitBreakouts(peers, 2);
    expect(split).toEqual([["a", "b"], ["c", "d"]]);
    expect(split.flat().sort()).toEqual(["a", "b", "c", "d"]);
  });

  test("more rooms than peers leaves the extra rooms empty", () => {
    expect(autoSplitBreakouts(["a", "b"], 4)).toEqual([["a"], ["b"], [], []]);
  });

  test("no peers gives only empty rooms", () => {
    expect(autoSplitBreakouts([], 3)).toEqual([[], [], []]);
  });

  test("room sizes differ by at most 1 for several shapes", () => {
    const shapes: Array<[number, number]> = [
      [1, 1],
      [5, 2],
      [10, 3],
      [11, 8],
      [3, 8],
      [8, 8],
    ];
    for (const [n, k] of shapes) {
      const peers: string[] = [];
      for (let i = 0; i < n; i++) peers.push("p" + i);
      const split = autoSplitBreakouts(peers, k);
      expect(split.length).toBe(k);
      const sizes = split.map((room) => room.length);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      expect(split.flat().sort()).toEqual(peers.slice().sort());
    }
  });
});

describe("sanitizeBreakoutAssignments", () => {
  const peers = ["host", "a", "b", "c"];

  test("accepts a map of peers in the room to in-range indexes", () => {
    const out = sanitizeBreakoutAssignments({ a: 0, b: 1 }, peers, "host", 2);
    expect(out?.get("a")).toBe(0);
    expect(out?.get("b")).toBe(1);
    expect(out?.size).toBe(2);
  });

  test("accepts an empty assignment map", () => {
    expect(sanitizeBreakoutAssignments({}, peers, "host", 2)?.size).toBe(0);
  });

  test("rejects a socket id that is not a peer of the room", () => {
    expect(sanitizeBreakoutAssignments({ stranger: 0 }, peers, "host", 2)).toBeNull();
  });

  test("rejects an assignment naming the host — the host stays in the main room", () => {
    expect(sanitizeBreakoutAssignments({ host: 0 }, peers, "host", 2)).toBeNull();
    expect(sanitizeBreakoutAssignments({ a: 0, host: 1 }, peers, "host", 2)).toBeNull();
  });

  test("rejects out-of-range and non-integer indexes", () => {
    expect(sanitizeBreakoutAssignments({ a: 2 }, peers, "host", 2)).toBeNull();
    expect(sanitizeBreakoutAssignments({ a: -1 }, peers, "host", 2)).toBeNull();
    expect(sanitizeBreakoutAssignments({ a: 0.5 }, peers, "host", 2)).toBeNull();
    expect(sanitizeBreakoutAssignments({ a: "0" }, peers, "host", 2)).toBeNull();
  });

  test("rejects non-objects", () => {
    expect(sanitizeBreakoutAssignments(null, peers, "host", 2)).toBeNull();
    expect(sanitizeBreakoutAssignments("a", peers, "host", 2)).toBeNull();
    expect(sanitizeBreakoutAssignments([["a", 0]], peers, "host", 2)).toBeNull();
  });
});

describe("buildBreakoutAssignment", () => {
  test("without assignments, auto-splits everyone except the host", () => {
    const rooms = buildBreakoutAssignment(["host", "a", "b", "c", "d"], "host", 2);
    expect(rooms).toEqual([["a", "b"], ["c", "d"]]);
    expect(rooms.flat()).not.toContain("host");
  });

  test("with assignments, only the assigned peers move — the rest stay", () => {
    const assignments = new Map<string, number>([["a", 1]]);
    const rooms = buildBreakoutAssignment(["host", "a", "b", "c"], "host", 2, assignments);
    expect(rooms).toEqual([[], ["a"]]);
  });

  test("an empty assignment map moves nobody", () => {
    const rooms = buildBreakoutAssignment(["host", "a"], "host", 2, new Map());
    expect(rooms).toEqual([[], []]);
  });
});

describe("cleanBreakoutBroadcastText", () => {
  test("trims, caps at 1000 chars, and rejects empty or non-string values", () => {
    expect(cleanBreakoutBroadcastText("  hello  ")).toBe("hello");
    expect(cleanBreakoutBroadcastText("x".repeat(1500)).length).toBe(1000);
    expect(cleanBreakoutBroadcastText("   ")).toBe("");
    expect(cleanBreakoutBroadcastText("")).toBe("");
    expect(cleanBreakoutBroadcastText(undefined)).toBe("");
    expect(cleanBreakoutBroadcastText(42)).toBe("");
  });
});

describe("cleanBreakoutRoomName", () => {
  test("trims, caps at 40 chars, and rejects empty or non-string values", () => {
    expect(cleanBreakoutRoomName("  Team Alpha  ")).toBe("Team Alpha");
    expect(cleanBreakoutRoomName("x".repeat(60)).length).toBe(40);
    expect(cleanBreakoutRoomName("   ")).toBe("");
    expect(cleanBreakoutRoomName("")).toBe("");
    expect(cleanBreakoutRoomName(undefined)).toBe("");
    expect(cleanBreakoutRoomName(42)).toBe("");
  });
});

describe("isValidBreakoutDuration", () => {
  test("accepts integer minutes 1 to 180 and nothing else", () => {
    expect(isValidBreakoutDuration(1)).toBe(true);
    expect(isValidBreakoutDuration(180)).toBe(true);
    expect(isValidBreakoutDuration(30)).toBe(true);
    expect(isValidBreakoutDuration(0)).toBe(false);
    expect(isValidBreakoutDuration(181)).toBe(false);
    expect(isValidBreakoutDuration(-5)).toBe(false);
    expect(isValidBreakoutDuration(2.5)).toBe(false);
    expect(isValidBreakoutDuration("30")).toBe(false);
    expect(isValidBreakoutDuration(undefined)).toBe(false);
    expect(isValidBreakoutDuration(null)).toBe(false);
  });
});

describe("breakoutEndsAt", () => {
  test("adds the duration in minutes to the given now", () => {
    expect(breakoutEndsAt(30, 1000000)).toBe(1000000 + 30 * 60000);
    expect(breakoutEndsAt(1, 0)).toBe(60000);
    expect(breakoutEndsAt(180, 5000)).toBe(5000 + 180 * 60000);
  });
});

describe("isSameBreakoutIdentity", () => {
  test("signed-in peers match by user id, guests by name, never across the two", () => {
    expect(isSameBreakoutIdentity({ name: "Ana", userId: "u1" }, { name: "Ana", userId: "u1" })).toBe(true);
    expect(isSameBreakoutIdentity({ name: "Ana", userId: "u1" }, { name: "Ana", userId: "u2" })).toBe(false);
    expect(isSameBreakoutIdentity({ name: "Ana", userId: "u1" }, { name: "Different", userId: "u1" })).toBe(true);
    expect(isSameBreakoutIdentity({ name: "Ana" }, { name: "Ana" })).toBe(true);
    expect(isSameBreakoutIdentity({ name: "Ana" }, { name: "Ben" })).toBe(false);
    expect(isSameBreakoutIdentity({ name: "Ana", userId: "u1" }, { name: "Ana" })).toBe(false);
    expect(isSameBreakoutIdentity({ name: "Ana" }, { name: "Ana", userId: "u1" })).toBe(false);
  });
});

describe("classifyMoveToMainTarget", () => {
  const main = "main";
  const rooms = ["main:b1", "main:b2"];

  test("a peer already in the main room is rejected even when rostered", () => {
    expect(classifyMoveToMainTarget({ inRoster: true, currentRoomId: "main" }, main, rooms)).toBe("already-in-main");
    expect(classifyMoveToMainTarget({ inRoster: false, currentRoomId: "main" }, main, rooms)).toBe("already-in-main");
  });

  test("a rostered peer in a breakout room may return", () => {
    expect(classifyMoveToMainTarget({ inRoster: true, currentRoomId: "main:b1" }, main, rooms)).toBe("ok");
  });

  test("a peer physically in a breakout room may return even with a stale roster miss", () => {
    expect(classifyMoveToMainTarget({ inRoster: false, currentRoomId: "main:b2" }, main, rooms)).toBe("ok");
  });

  test("a peer in no room, or in an unrelated room, is not in a breakout", () => {
    expect(classifyMoveToMainTarget({ inRoster: false, currentRoomId: undefined }, main, rooms)).toBe("not-in-breakout");
    expect(classifyMoveToMainTarget({ inRoster: false, currentRoomId: "other-room" }, main, rooms)).toBe("not-in-breakout");
  });
});
