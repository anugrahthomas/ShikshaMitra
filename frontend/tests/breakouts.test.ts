import { describe, expect, test } from "vitest";
import callReducer, {
  breakoutMoved,
  breakoutOpenChanged,
  breakoutRecalled,
  breakoutSessionSet,
  callEnded,
  joinStarted,
} from "../src/store/callSlice.ts";
import {
  formatBreakoutRemaining,
  normalizeBreakoutName,
  parseBreakoutDurationMinutes,
} from "../src/call/breakouts.ts";
import type { BreakoutSession } from "../src/call/protocol.ts";

function freshState() {
  return callReducer(undefined, { type: "@@INIT" });
}

function session(): BreakoutSession {
  return {
    endsAt: null,
    rooms: [
      {
        index: 0,
        name: "Breakout 1",
        roomId: "main:b1",
        members: [{ socketId: "p1", name: "Ana" }],
      },
      {
        index: 1,
        name: "Breakout 2",
        roomId: "main:b2",
        members: [{ socketId: "p2", name: "Ben" }],
      },
    ],
  };
}

describe("breakoutSessionSet", () => {
  test("stores the session roster", () => {
    const state = callReducer(freshState(), breakoutSessionSet({ session: session() }));
    expect(state.breakoutSession?.rooms.length).toBe(2);
    expect(state.breakoutSession?.rooms[0].members[0].name).toBe("Ana");
    expect(state.myBreakoutIndex).toBeNull();
  });

  test("clears the session when set to null", () => {
    let state = callReducer(freshState(), breakoutSessionSet({ session: session() }));
    state = callReducer(state, breakoutSessionSet({ session: null }));
    expect(state.breakoutSession).toBeNull();
  });
});

describe("breakoutMoved", () => {
  test("records the session, own breakout index and main room id", () => {
    const state = callReducer(
      freshState(),
      breakoutMoved({ session: session(), breakoutIndex: 1, mainRoomId: "main" }),
    );
    expect(state.breakoutSession?.rooms.length).toBe(2);
    expect(state.myBreakoutIndex).toBe(1);
    expect(state.mainRoomId).toBe("main");
  });
});

describe("breakoutRecalled", () => {
  test("clears the session, own index and main room id", () => {
    let state = callReducer(
      freshState(),
      breakoutMoved({ session: session(), breakoutIndex: 0, mainRoomId: "main" }),
    );
    state = callReducer(state, breakoutRecalled());
    expect(state.breakoutSession).toBeNull();
    expect(state.myBreakoutIndex).toBeNull();
    expect(state.mainRoomId).toBeNull();
  });
});

describe("breakoutOpenChanged", () => {
  test("toggles the panel open state", () => {
    let state = callReducer(freshState(), breakoutOpenChanged({ open: true }));
    expect(state.breakoutOpen).toBe(true);
    state = callReducer(state, breakoutOpenChanged({ open: false }));
    expect(state.breakoutOpen).toBe(false);
  });
});

describe("breakout state across room switches", () => {
  test("joinStarted preserves the breakout state through a leave + re-join", () => {
    // A breakout move is a leave + re-join of another room id, so the
    // reset in joinStarted must keep the session, own index and main
    // room id — while still clearing the old room's peers and chat.
    let state = callReducer(
      freshState(),
      breakoutMoved({ session: session(), breakoutIndex: 0, mainRoomId: "main" }),
    );
    state = callReducer(state, joinStarted({ roomId: "main:b1" }));
    expect(state.roomId).toBe("main:b1");
    expect(state.status).toBe("joining");
    expect(state.breakoutSession?.rooms.length).toBe(2);
    expect(state.myBreakoutIndex).toBe(0);
    expect(state.mainRoomId).toBe("main");
  });

  test("joinStarted with no breakout state preserves nulls", () => {
    const state = callReducer(freshState(), joinStarted({ roomId: "room-1" }));
    expect(state.breakoutSession).toBeNull();
    expect(state.myBreakoutIndex).toBeNull();
    expect(state.mainRoomId).toBeNull();
  });

  test("callEnded clears the breakout state on a real leave", () => {
    let state = callReducer(
      freshState(),
      breakoutMoved({ session: session(), breakoutIndex: 0, mainRoomId: "main" }),
    );
    state = callReducer(state, callEnded());
    expect(state.breakoutSession).toBeNull();
    expect(state.myBreakoutIndex).toBeNull();
    expect(state.mainRoomId).toBeNull();
    expect(state.roomId).toBe("");
  });
});

describe("formatBreakoutRemaining", () => {
  test("returns null when the session has no time limit", () => {
    expect(formatBreakoutRemaining(null, 1000)).toBeNull();
  });

  test("reports time is up at and past the end", () => {
    expect(formatBreakoutRemaining(1000, 1000)).toBe("time is up");
    expect(formatBreakoutRemaining(1000, 2000)).toBe("time is up");
  });

  test("reports less than a minute under 60 seconds", () => {
    expect(formatBreakoutRemaining(30000, 0)).toBe("less than a minute left");
    expect(formatBreakoutRemaining(59000, 0)).toBe("less than a minute left");
  });

  test("formats minutes and zero-padded seconds", () => {
    expect(formatBreakoutRemaining(754000, 0)).toBe("12:34 left");
    expect(formatBreakoutRemaining(90000, 0)).toBe("1:30 left");
  });

  test("counts down from the same end as time passes", () => {
    expect(formatBreakoutRemaining(120000, 0)).toBe("2:00 left");
    expect(formatBreakoutRemaining(120000, 61000)).toBe("less than a minute left");
  });
});

describe("parseBreakoutDurationMinutes", () => {
  test("blank means no limit", () => {
    expect(parseBreakoutDurationMinutes("")).toBeNull();
    expect(parseBreakoutDurationMinutes("   ")).toBeNull();
  });

  test("accepts 1 to 180, trimming whitespace", () => {
    expect(parseBreakoutDurationMinutes("1")).toBe(1);
    expect(parseBreakoutDurationMinutes(" 45 ")).toBe(45);
    expect(parseBreakoutDurationMinutes("180")).toBe(180);
  });

  test("rejects out-of-range and non-numeric input", () => {
    expect(parseBreakoutDurationMinutes("0")).toBeNull();
    expect(parseBreakoutDurationMinutes("181")).toBeNull();
    expect(parseBreakoutDurationMinutes("abc")).toBeNull();
    expect(parseBreakoutDurationMinutes("1.5")).toBeNull();
  });
});

describe("normalizeBreakoutName", () => {
  test("trims the name", () => {
    expect(normalizeBreakoutName("  Group A  ")).toBe("Group A");
  });

  test("rejects an empty name", () => {
    expect(normalizeBreakoutName("")).toBeNull();
    expect(normalizeBreakoutName("   ")).toBeNull();
  });

  test("rejects a name over 40 chars", () => {
    expect(normalizeBreakoutName("a".repeat(40))).toBe("a".repeat(40));
    expect(normalizeBreakoutName("a".repeat(41))).toBeNull();
  });
});

describe("visitingBreakout", () => {
  test("a visit move sets the flag and the breakout index", () => {
    const state = callReducer(
      freshState(),
      breakoutMoved({ session: session(), breakoutIndex: 1, mainRoomId: "main", visit: true }),
    );
    expect(state.visitingBreakout).toBe(true);
    expect(state.myBreakoutIndex).toBe(1);
    expect(state.mainRoomId).toBe("main");
  });

  test("a return to the main room clears the flag and the index", () => {
    let state = callReducer(
      freshState(),
      breakoutMoved({ session: session(), breakoutIndex: 0, mainRoomId: "main", visit: true }),
    );
    state = callReducer(
      state,
      breakoutMoved({ session: session(), breakoutIndex: null, mainRoomId: "main" }),
    );
    expect(state.visitingBreakout).toBe(false);
    expect(state.myBreakoutIndex).toBeNull();
    expect(state.mainRoomId).toBe("main");
    expect(state.breakoutSession?.rooms.length).toBe(2);
  });

  test("an ordinary move is not a visit", () => {
    const state = callReducer(
      freshState(),
      breakoutMoved({ session: session(), breakoutIndex: 0, mainRoomId: "main" }),
    );
    expect(state.visitingBreakout).toBe(false);
  });

  test("joinStarted preserves the visit through a leave + re-join", () => {
    let state = callReducer(
      freshState(),
      breakoutMoved({ session: session(), breakoutIndex: 0, mainRoomId: "main", visit: true }),
    );
    state = callReducer(state, joinStarted({ roomId: "main" }));
    expect(state.visitingBreakout).toBe(true);
    expect(state.myBreakoutIndex).toBe(0);
  });

  test("breakoutRecalled clears the visit", () => {
    let state = callReducer(
      freshState(),
      breakoutMoved({ session: session(), breakoutIndex: 0, mainRoomId: "main", visit: true }),
    );
    state = callReducer(state, breakoutRecalled());
    expect(state.visitingBreakout).toBe(false);
    expect(state.myBreakoutIndex).toBeNull();
  });

  test("callEnded clears the visit", () => {
    let state = callReducer(
      freshState(),
      breakoutMoved({ session: session(), breakoutIndex: 0, mainRoomId: "main", visit: true }),
    );
    state = callReducer(state, callEnded());
    expect(state.visitingBreakout).toBe(false);
  });
});
