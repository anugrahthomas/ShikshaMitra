import { describe, expect, test } from "vitest";
import { isDuplicateJoin } from "../src/signaling/validation.ts";
import {
  addWaitingPeer,
  isUserIdWaiting,
  removeWaitingPeer,
  type WaitingPeerInfo,
} from "../src/signaling/waiting.ts";

/**
 * Duplicate-session blocking (preventDuplicates): when the flag is
 * on and the joiner is signed in, a peer — or a waiting socket —
 * with the same user id already in the room refuses the join with
 * "already in this meeting from another device". The socket handler
 * itself has no test harness in this suite (like admit-waiting /
 * deny-waiting, which have none either), so these tests pin the pure
 * decision core the handler runs: isDuplicateJoin decides, and
 * isUserIdWaiting scans the waiting list with the joiner's own
 * socket excluded. The decide() below is the handler's gate in pure
 * form, fed by a small stand-in for the room's peer user ids.
 */

const DUPLICATE_ERROR = "already in this meeting from another device";

function waiter(socketId: string, userId?: string): WaitingPeerInfo {
  return { socketId, name: "Ana", userId, requestedAt: 1000, reason: "admission" };
}

/** The room's peers, as (socketId, userId) pairs — the stand-in for
 *  Room.hasPeerWithUserId, including its excludeSocketId behaviour. */
function peerWithSameUserId(
  peers: { socketId: string; userId?: string }[],
  userId: string,
  excludeSocketId?: string,
): boolean {
  return peers.some((p) => p.userId === userId && p.socketId !== excludeSocketId);
}

type Meeting = { preventDuplicates: boolean } | null;

function decide(args: {
  meeting: Meeting;
  userId?: string;
  socketId: string;
  peers: { socketId: string; userId?: string }[];
  waiting: WaitingPeerInfo[];
}): "join" | "refused: already in this meeting from another device" {
  // Ad-hoc rooms have no meeting, so the flag never applies.
  if (!args.meeting) return "join";
  const duplicate = isDuplicateJoin({
    preventDuplicates: args.meeting.preventDuplicates,
    userId: args.userId,
    peerWithSameUserId: args.userId
      ? peerWithSameUserId(args.peers, args.userId, args.socketId)
      : false,
    waiterWithSameUserId: args.userId
      ? isUserIdWaiting(args.waiting, args.userId, args.socketId)
      : false,
  });
  if (duplicate) return "refused: already in this meeting from another device";
  return "join";
}

describe("isUserIdWaiting", () => {
  test("finds a waiter with the same user id", () => {
    const list = [waiter("a", "user-1"), waiter("b", "user-2")];
    expect(isUserIdWaiting(list, "user-1")).toBe(true);
    expect(isUserIdWaiting(list, "user-2")).toBe(true);
  });

  test("a different user id, or an empty list, is not waiting", () => {
    const list = [waiter("a", "user-1")];
    expect(isUserIdWaiting(list, "user-9")).toBe(false);
    expect(isUserIdWaiting([], "user-1")).toBe(false);
  });

  test("a guest waiter (no user id) never matches", () => {
    const list = [waiter("a")];
    expect(isUserIdWaiting(list, "user-1")).toBe(false);
  });

  test("the excluded socket does not count as a duplicate of itself", () => {
    const list = [waiter("a", "user-1")];
    expect(isUserIdWaiting(list, "user-1", "a")).toBe(false);
    expect(isUserIdWaiting(list, "user-1", "other-socket")).toBe(true);
  });
});

describe("isDuplicateJoin", () => {
  test("flag on + peer with the same user id refuses", () => {
    expect(
      isDuplicateJoin({
        preventDuplicates: true,
        userId: "user-1",
        peerWithSameUserId: true,
        waiterWithSameUserId: false,
      }),
    ).toBe(true);
  });

  test("flag on + waiter with the same user id refuses", () => {
    expect(
      isDuplicateJoin({
        preventDuplicates: true,
        userId: "user-1",
        peerWithSameUserId: false,
        waiterWithSameUserId: true,
      }),
    ).toBe(true);
  });

  test("flag off means the old behaviour: same user id joins", () => {
    expect(
      isDuplicateJoin({
        preventDuplicates: false,
        userId: "user-1",
        peerWithSameUserId: true,
        waiterWithSameUserId: true,
      }),
    ).toBe(false);
  });

  test("a guest (no user id) is never a duplicate", () => {
    expect(
      isDuplicateJoin({
        preventDuplicates: true,
        userId: undefined,
        peerWithSameUserId: false,
        waiterWithSameUserId: false,
      }),
    ).toBe(false);
  });

  test("nobody with the same user id inside means no duplicate", () => {
    expect(
      isDuplicateJoin({
        preventDuplicates: true,
        userId: "user-1",
        peerWithSameUserId: false,
        waiterWithSameUserId: false,
      }),
    ).toBe(false);
  });
});

describe("join-room duplicate gate", () => {
  const meeting = { preventDuplicates: true };

  test("a duplicate peer is refused with the duplicate error", () => {
    expect(
      decide({
        meeting,
        userId: "user-1",
        socketId: "second-tab",
        peers: [{ socketId: "first-tab", userId: "user-1" }],
        waiting: [],
      }),
    ).toBe("refused: " + DUPLICATE_ERROR);
  });

  test("a duplicate waiter is refused with the duplicate error", () => {
    expect(
      decide({
        meeting,
        userId: "user-1",
        socketId: "second-tab",
        peers: [],
        waiting: [waiter("first-tab", "user-1")],
      }),
    ).toBe("refused: " + DUPLICATE_ERROR);
  });

  test("the same socket re-joining is not refused (peer)", () => {
    expect(
      decide({
        meeting,
        userId: "user-1",
        socketId: "only-tab",
        peers: [{ socketId: "only-tab", userId: "user-1" }],
        waiting: [],
      }),
    ).toBe("join");
  });

  test("the same socket re-joining is not refused (waiting)", () => {
    expect(
      decide({
        meeting,
        userId: "user-1",
        socketId: "only-tab",
        peers: [],
        waiting: [waiter("only-tab", "user-1")],
      }),
    ).toBe("join");
  });

  test("a guest (no user id) is unaffected", () => {
    expect(
      decide({
        meeting,
        userId: undefined,
        socketId: "guest-tab",
        peers: [{ socketId: "first-tab", userId: "user-1" }],
        waiting: [waiter("waiter-tab", "user-1")],
      }),
    ).toBe("join");
  });

  test("a different signed-in account is unaffected", () => {
    expect(
      decide({
        meeting,
        userId: "user-2",
        socketId: "second-tab",
        peers: [{ socketId: "first-tab", userId: "user-1" }],
        waiting: [waiter("waiter-tab", "user-1")],
      }),
    ).toBe("join");
  });

  test("flag off restores the old behaviour for peers and waiters", () => {
    const off = { preventDuplicates: false };
    expect(
      decide({
        meeting: off,
        userId: "user-1",
        socketId: "second-tab",
        peers: [{ socketId: "first-tab", userId: "user-1" }],
        waiting: [waiter("waiter-tab", "user-1")],
      }),
    ).toBe("join");
  });

  test("an ad-hoc room (no meeting) is unaffected", () => {
    expect(
      decide({
        meeting: null,
        userId: "user-1",
        socketId: "second-tab",
        peers: [{ socketId: "first-tab", userId: "user-1" }],
        waiting: [waiter("waiter-tab", "user-1")],
      }),
    ).toBe("join");
  });

  test("a rejoin after the old peer disconnects succeeds", () => {
    const peers = [{ socketId: "first-tab", userId: "user-1" }];
    expect(
      decide({ meeting, userId: "user-1", socketId: "second-tab", peers, waiting: [] }),
    ).toBe("refused: " + DUPLICATE_ERROR);
    // The old peer leaves (disconnect removes it from the room).
    const afterDisconnect = peers.filter((p) => p.socketId !== "first-tab");
    expect(
      decide({ meeting, userId: "user-1", socketId: "second-tab", peers: afterDisconnect, waiting: [] }),
    ).toBe("join");
  });

  test("a rejoin after the old waiter leaves succeeds", () => {
    let waiting: WaitingPeerInfo[] = [];
    waiting = addWaitingPeer(waiting, waiter("first-tab", "user-1"));
    expect(
      decide({ meeting, userId: "user-1", socketId: "second-tab", peers: [], waiting }),
    ).toBe("refused: " + DUPLICATE_ERROR);
    // The old waiter leaves (deny / disconnect removes them).
    waiting = removeWaitingPeer(waiting, "first-tab");
    expect(
      decide({ meeting, userId: "user-1", socketId: "second-tab", peers: [], waiting }),
    ).toBe("join");
  });
});
