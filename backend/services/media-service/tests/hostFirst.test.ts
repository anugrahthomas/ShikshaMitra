import { describe, expect, test } from "vitest";
import { resolveWaitingReason, shouldWaitForHost } from "../src/signaling/validation.ts";
import {
  addWaitingPeer,
  removeWaitingPeer,
  waitingWithReason,
  type WaitingPeerInfo,
} from "../src/signaling/waiting.ts";

/**
 * Host-first joining (requireHostFirst): when the meeting requires
 * the host to join first and the owner is not in the room yet, every
 * non-owner waits with reason "host" — even the first peer — and is
 * auto-admitted when the owner joins. The socket handler itself has
 * no test harness in this suite (like admit-waiting / deny-waiting,
 * which have none either), so these tests pin the pure decision
 * core the handler runs: resolveWaitingReason picks the reason, and
 * waitingWithReason picks the waiters the owner auto-admits.
 */

function peer(socketId: string, reason: "host" | "admission", name = "Ana"): WaitingPeerInfo {
  return { socketId, name, requestedAt: 1000, reason };
}

describe("shouldWaitForHost", () => {
  test("a non-owner waits when the flag is on and the owner is absent", () => {
    expect(shouldWaitForHost(true, false, false)).toBe(true);
  });

  test("the owner never waits for the host", () => {
    expect(shouldWaitForHost(true, true, false)).toBe(false);
  });

  test("nobody waits for the host once the owner is in the room", () => {
    expect(shouldWaitForHost(true, false, true)).toBe(false);
  });

  test("the flag off means nobody waits for the host", () => {
    expect(shouldWaitForHost(false, false, false)).toBe(false);
  });
});

describe("resolveWaitingReason", () => {
  const base = {
    requireHostFirst: true,
    isOwner: false,
    ownerPresent: false,
    meetingFound: true,
    roomLocked: false,
    roomHasPeers: false,
  };

  test("a non-owner first joiner waits with reason host (no first-peer bypass)", () => {
    expect(resolveWaitingReason(base)).toBe("host");
  });

  test("a non-owner also waits with reason host once peers are inside", () => {
    expect(resolveWaitingReason({ ...base, roomHasPeers: true })).toBe("host");
  });

  test("the owner joins directly, even as the first peer", () => {
    expect(resolveWaitingReason({ ...base, isOwner: true })).toBe(null);
  });

  test("the owner joining later joins directly, not through waiting", () => {
    expect(resolveWaitingReason({ ...base, isOwner: true, roomHasPeers: true })).toBe(null);
  });

  test("once the owner is present, a non-owner falls back to admission waiting", () => {
    expect(resolveWaitingReason({ ...base, ownerPresent: true, roomHasPeers: true })).toBe(
      "admission",
    );
  });

  test("flag off restores the old behaviour: first joiner in, later joiners wait for admission", () => {
    expect(resolveWaitingReason({ ...base, requireHostFirst: false })).toBe(null);
    expect(
      resolveWaitingReason({ ...base, requireHostFirst: false, roomHasPeers: true }),
    ).toBe("admission");
  });

  test("an instant meeting (flag off, no meeting) lets the first joiner straight in", () => {
    expect(
      resolveWaitingReason({
        requireHostFirst: false,
        isOwner: false,
        ownerPresent: false,
        meetingFound: false,
        roomLocked: false,
        roomHasPeers: false,
      }),
    ).toBe(null);
  });

  test("a guest in an unlocked ad-hoc room joins straight in", () => {
    expect(
      resolveWaitingReason({
        requireHostFirst: false,
        isOwner: false,
        ownerPresent: false,
        meetingFound: false,
        roomLocked: false,
        roomHasPeers: true,
      }),
    ).toBe(null);
  });

  test("a locked ad-hoc room still waits for admission, never for the host", () => {
    expect(
      resolveWaitingReason({
        requireHostFirst: false,
        isOwner: false,
        ownerPresent: false,
        meetingFound: false,
        roomLocked: true,
        roomHasPeers: true,
      }),
    ).toBe("admission");
  });
});

describe("waitingWithReason", () => {
  test("picks only the host waiters, in arrival order", () => {
    const list = [
      peer("a", "host"),
      peer("b", "admission", "Bo"),
      peer("c", "host", "Cy"),
    ];
    expect(waitingWithReason(list, "host").map((p) => p.socketId)).toEqual(["a", "c"]);
    expect(waitingWithReason(list, "admission").map((p) => p.socketId)).toEqual(["b"]);
  });

  test("an empty list, or no waiter with that reason, gives an empty list", () => {
    expect(waitingWithReason([], "host")).toEqual([]);
    expect(waitingWithReason([peer("a", "admission")], "host")).toEqual([]);
  });
});

describe("waiting list entries carry their reason", () => {
  test("addWaitingPeer keeps the reason on the entry", () => {
    const list = addWaitingPeer([], peer("a", "host"));
    expect(list[0].reason).toBe("host");
    const next = addWaitingPeer(list, peer("b", "admission", "Bo"));
    expect(next.map((p) => p.reason)).toEqual(["host", "admission"]);
  });
});

describe("owner join auto-admits host waiters only", () => {
  // The handler's loop, in pure form: snapshot the host waiters,
  // take each one that is still waiting, leave the rest parked.
  function autoAdmitHostWaiters(list: WaitingPeerInfo[]): {
    admitted: string[];
    remaining: WaitingPeerInfo[];
  } {
    const hostWaiters = waitingWithReason(list, "host");
    let remaining = list;
    const admitted: string[] = [];
    for (const w of hostWaiters) {
      remaining = removeWaitingPeer(remaining, w.socketId);
      admitted.push(w.socketId);
    }
    return { admitted, remaining };
  }

  test("host waiters are admitted and admission waiters stay waiting", () => {
    const list = [
      peer("a", "host"),
      peer("b", "admission", "Bo"),
      peer("c", "host", "Cy"),
      peer("d", "admission", "Di"),
    ];
    const result = autoAdmitHostWaiters(list);
    expect(result.admitted).toEqual(["a", "c"]);
    expect(result.remaining.map((p) => p.socketId)).toEqual(["b", "d"]);
    expect(result.remaining.map((p) => p.reason)).toEqual(["admission", "admission"]);
  });

  test("no host waiters means nobody is admitted", () => {
    const list = [peer("b", "admission", "Bo")];
    const result = autoAdmitHostWaiters(list);
    expect(result.admitted).toEqual([]);
    expect(result.remaining).toEqual(list);
  });

  test("an empty waiting room admits nobody", () => {
    expect(autoAdmitHostWaiters([])).toEqual({ admitted: [], remaining: [] });
  });
});
