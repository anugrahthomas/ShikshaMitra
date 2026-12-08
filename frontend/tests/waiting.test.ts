import { expect, test } from "vitest";
import callReducer, {
  joinConnected,
  joinStarted,
  waitingListSet,
  waitingStatusChanged,
} from "../src/store/callSlice.ts";
import type { WaitingPeerInfo } from "../src/call/protocol.ts";

function freshState() {
  return callReducer(undefined, { type: "@@INIT" });
}

const waiting: WaitingPeerInfo[] = [
  { socketId: "w-1", name: "Ana", requestedAt: 1000 },
  { socketId: "w-2", name: "Bo", requestedAt: 2000 },
];

test("waitingStatusChanged tracks whether this client is waiting to be admitted", () => {
  let state = freshState();
  expect(state.waitingToJoin).toBe(false);
  state = callReducer(state, waitingStatusChanged({ waiting: true }));
  expect(state.waitingToJoin).toBe(true);
  state = callReducer(state, waitingStatusChanged({ waiting: false }));
  expect(state.waitingToJoin).toBe(false);
});

test("waitingListSet stores the pending peers for moderators", () => {
  let state = freshState();
  state = callReducer(state, waitingListSet({ waiting }));
  expect(state.waitingList.length).toBe(2);
  expect(state.waitingList[0].name).toBe("Ana");
  state = callReducer(state, waitingListSet({ waiting: [] }));
  expect(state.waitingList).toEqual([]);
});

test("joinConnected clears the waiting flag when admission completes the join", () => {
  let state = freshState();
  state = callReducer(state, waitingStatusChanged({ waiting: true }));
  state = callReducer(state, joinConnected({ socketId: "me" }));
  expect(state.waitingToJoin).toBe(false);
  expect(state.status).toBe("connected");
});

test("admit-all needs no new state: the server's waiting-updated broadcast clears the list", () => {
  // Admit-all admits every waiter through the same server path as a
  // single admit, so each admission broadcasts waiting-updated and
  // the final broadcast carries an empty list — waitingListSet is
  // the whole client-side wiring, and the count comes from the ack.
  let state = freshState();
  state = callReducer(state, waitingListSet({ waiting }));
  expect(state.waitingList.length).toBe(2);
  state = callReducer(state, waitingListSet({ waiting: [waiting[1]] }));
  expect(state.waitingList.length).toBe(1);
  expect(state.waitingList[0].socketId).toBe("w-2");
  state = callReducer(state, waitingListSet({ waiting: [] }));
  expect(state.waitingList).toEqual([]);
});

test("joinStarted resets the waiting list and flag with the rest of the call state", () => {
  let state = freshState();
  state = callReducer(state, waitingStatusChanged({ waiting: true }));
  state = callReducer(state, waitingListSet({ waiting }));
  state = callReducer(state, joinStarted({ roomId: "room-1" }));
  expect(state.waitingToJoin).toBe(false);
  expect(state.waitingList).toEqual([]);
  expect(state.status).toBe("joining");
});

test("waitingStatusChanged stores the waiting reason from the join ack", () => {
  let state = freshState();
  expect(state.waitingReason).toBe(null);
  state = callReducer(state, waitingStatusChanged({ waiting: true, waitingReason: "host" }));
  expect(state.waitingToJoin).toBe(true);
  expect(state.waitingReason).toBe("host");
  state = callReducer(state, waitingStatusChanged({ waiting: true, waitingReason: "admission" }));
  expect(state.waitingReason).toBe("admission");
});

test("waitingStatusChanged defaults to admission when the ack carries no reason", () => {
  let state = freshState();
  state = callReducer(state, waitingStatusChanged({ waiting: true }));
  expect(state.waitingReason).toBe("admission");
});

test("waitingStatusChanged clears the reason when waiting ends", () => {
  let state = freshState();
  state = callReducer(state, waitingStatusChanged({ waiting: true, waitingReason: "host" }));
  state = callReducer(state, waitingStatusChanged({ waiting: false }));
  expect(state.waitingToJoin).toBe(false);
  expect(state.waitingReason).toBe(null);
});

test("joinConnected clears the waiting reason when admission completes the join", () => {
  let state = freshState();
  state = callReducer(state, waitingStatusChanged({ waiting: true, waitingReason: "host" }));
  state = callReducer(state, joinConnected({ socketId: "me" }));
  expect(state.waitingToJoin).toBe(false);
  expect(state.waitingReason).toBe(null);
});

test("joinStarted resets the waiting reason with the rest of the call state", () => {
  let state = freshState();
  state = callReducer(state, waitingStatusChanged({ waiting: true, waitingReason: "host" }));
  state = callReducer(state, joinStarted({ roomId: "room-1" }));
  expect(state.waitingReason).toBe(null);
});

test("waiting list entries carry their reason for moderators", () => {
  let state = freshState();
  const withReasons: WaitingPeerInfo[] = [
    { socketId: "w-1", name: "Ana", requestedAt: 1000, reason: "host" },
    { socketId: "w-2", name: "Bo", requestedAt: 2000, reason: "admission" },
  ];
  state = callReducer(state, waitingListSet({ waiting: withReasons }));
  expect(state.waitingList[0].reason).toBe("host");
  expect(state.waitingList[1].reason).toBe("admission");
});
