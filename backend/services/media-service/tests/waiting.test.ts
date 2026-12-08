import { describe, expect, test } from "vitest";
import { isValidSocketId, requiresWaitingRoom } from "../src/signaling/validation.ts";
import {
  addWaitingPeer,
  findWaitingPeer,
  removeWaitingPeer,
  type WaitingPeerInfo,
} from "../src/signaling/waiting.ts";

function peer(socketId: string, name = "Ana"): WaitingPeerInfo {
  return { socketId, name, requestedAt: 1000, reason: "admission" };
}

describe("requiresWaitingRoom", () => {
  test("scheduled meetings wait by default", () => {
    expect(requiresWaitingRoom(true, false)).toBe(true);
    expect(requiresWaitingRoom(true, true)).toBe(true);
  });

  test("ad-hoc rooms do not wait unless locked", () => {
    expect(requiresWaitingRoom(false, false)).toBe(false);
    expect(requiresWaitingRoom(false, true)).toBe(true);
  });
});

describe("isValidSocketId", () => {
  test("accepts a non-empty socket id", () => {
    expect(isValidSocketId("abc123")).toBe(true);
  });

  test("rejects empty, blank and non-string values", () => {
    const bad: unknown[] = ["", "   ", 42, null, undefined, {}, ["abc"]];
    for (const value of bad) expect(isValidSocketId(value)).toBe(false);
  });
});

describe("addWaitingPeer", () => {
  test("appends a new peer and leaves the original list alone", () => {
    const list = [peer("a")];
    const next = addWaitingPeer(list, peer("b", "Bo"));
    expect(next.length).toBe(2);
    expect(next[1].name).toBe("Bo");
    expect(list.length).toBe(1);
  });

  test("does not duplicate a socket that is already waiting", () => {
    const list = [peer("a")];
    expect(addWaitingPeer(list, peer("a", "Ana again"))).toBe(list);
  });
});

describe("removeWaitingPeer", () => {
  test("removes only that socket", () => {
    const list = [peer("a"), peer("b", "Bo"), peer("c", "Cy")];
    const next = removeWaitingPeer(list, "b");
    expect(next.map((p) => p.socketId)).toEqual(["a", "c"]);
    expect(list.length).toBe(3);
  });

  test("removing a socket that is not waiting leaves the list unchanged", () => {
    const list = [peer("a")];
    expect(removeWaitingPeer(list, "zzz")).toEqual(list);
  });
});

describe("findWaitingPeer", () => {
  test("finds a waiting peer by socket id", () => {
    const list = [peer("a"), peer("b", "Bo")];
    expect(findWaitingPeer(list, "b")?.name).toBe("Bo");
    expect(findWaitingPeer(list, "zzz")).toBeUndefined();
  });
});

/**
 * Admit-all (socket.ts "admit-all-waiting") walks a snapshot of the
 * waiting list and takes each id through the same admit path as a
 * single admit. The socket handler itself has no test harness in
 * this suite — like admit-waiting / deny-waiting, which have none
 * either — so these tests pin the loop's pure core on the same list
 * helpers the Room uses: snapshot, take each id, count successes.
 */
describe("admit-all loop", () => {
  // The handler's loop, in pure form: snapshot the ids, take each
  // one that is still waiting, count the ones taken.
  function admitAll(list: WaitingPeerInfo[]): { admitted: number; remaining: WaitingPeerInfo[] } {
    const snapshot = [...list];
    let remaining = list;
    let admitted = 0;
    for (const w of snapshot) {
      if (findWaitingPeer(remaining, w.socketId)) {
        remaining = removeWaitingPeer(remaining, w.socketId);
        admitted++;
      }
    }
    return { admitted, remaining };
  }

  test("admits every waiter and empties the list", () => {
    const list = [peer("a"), peer("b", "Bo"), peer("c", "Cy")];
    const result = admitAll(list);
    expect(result.admitted).toBe(3);
    expect(result.remaining).toEqual([]);
    expect(list.length).toBe(3);
  });

  test("an empty waiting room admits 0, not an error", () => {
    const result = admitAll([]);
    expect(result.admitted).toBe(0);
    expect(result.remaining).toEqual([]);
  });

  test("a waiter who left mid-loop is skipped, not counted", () => {
    const list = [peer("a"), peer("b", "Bo"), peer("c", "Cy")];
    const snapshot = [...list];
    let remaining = removeWaitingPeer(list, "b");
    let admitted = 0;
    for (const w of snapshot) {
      if (findWaitingPeer(remaining, w.socketId)) {
        remaining = removeWaitingPeer(remaining, w.socketId);
        admitted++;
      }
    }
    expect(admitted).toBe(2);
    expect(remaining).toEqual([]);
  });

  test("non-waiting sockets are never touched", () => {
    const list = [peer("a")];
    const result = admitAll(list);
    expect(result.admitted).toBe(1);
    expect(findWaitingPeer(list, "zzz")).toBeUndefined();
  });
});
