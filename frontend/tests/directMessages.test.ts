import { expect, test } from "vitest";
import callReducer, {
  directMessageReceived,
  directThreadClosed,
  directThreadOpened,
  joinConnected,
  joinStarted,
  peerJoined,
  peerLeft,
} from "../src/store/callSlice.ts";
import type { DirectMessageState } from "../src/store/callSlice.ts";

function freshState() {
  return callReducer(undefined, { type: "@@INIT" });
}

function incoming(id: string, at = 1000): DirectMessageState {
  return {
    id,
    socketId: "peer-1",
    name: "Ana",
    text: "hello",
    at,
    mine: false,
    toSocketId: "me",
    toName: "Me",
  };
}

function ownEcho(id: string, at = 1000): DirectMessageState {
  return {
    id,
    socketId: "me",
    name: "Me",
    text: "hi back",
    at,
    mine: true,
    toSocketId: "peer-1",
    toName: "Ana",
  };
}

test("directMessageReceived creates a thread for an incoming message", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(state, directMessageReceived({ message: incoming("m1") }));
  const thread = state.directThreads["peer-1"];
  expect(thread).toBeTruthy();
  expect(thread.peerName).toBe("Ana");
  expect(thread.messages.length).toBe(1);
  expect(thread.messages.at(0)?.text).toBe("hello");
  expect(thread.peerLeft).toBe(false);
});

test("directMessageReceived appends to the same thread and counts unread while closed", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(state, directMessageReceived({ message: incoming("m1") }));
  state = callReducer(state, directMessageReceived({ message: incoming("m2", 2000) }));
  const thread = state.directThreads["peer-1"];
  expect(thread.messages.length).toBe(2);
  expect(thread.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
  expect(thread.unread).toBe(2);
});

test("directMessageReceived does not count unread while the thread is open", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(state, directThreadOpened({ peerSocketId: "peer-1", peerName: "Ana" }));
  state = callReducer(state, directMessageReceived({ message: incoming("m1") }));
  expect(state.directThreads["peer-1"].messages.length).toBe(1);
  expect(state.directThreads["peer-1"].unread).toBe(0);
});

test("directMessageReceived files my own echo under the recipient thread, with no unread", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(state, directMessageReceived({ message: ownEcho("m1") }));
  const thread = state.directThreads["peer-1"];
  expect(thread).toBeTruthy();
  expect(thread.peerName).toBe("Ana");
  expect(thread.messages.length).toBe(1);
  expect(thread.messages.at(0)?.mine).toBe(true);
  expect(thread.unread).toBe(0);
});

test("directThreadOpened creates an empty thread and clears its unread count", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(state, directMessageReceived({ message: incoming("m1") }));
  state = callReducer(state, directMessageReceived({ message: incoming("m2", 2000) }));
  expect(state.directThreads["peer-1"].unread).toBe(2);
  state = callReducer(state, directThreadOpened({ peerSocketId: "peer-1", peerName: "Ana" }));
  expect(state.activeDmPeerId).toBe("peer-1");
  expect(state.directThreads["peer-1"].unread).toBe(0);
  expect(state.directThreads["peer-1"].messages.length).toBe(2);
  state = callReducer(state, directThreadClosed());
  expect(state.activeDmPeerId).toBeNull();
});

test("directThreadOpened creates an empty thread for a peer with no messages yet", () => {
  let state = freshState();
  state = callReducer(state, directThreadOpened({ peerSocketId: "peer-9", peerName: "Bo" }));
  const thread = state.directThreads["peer-9"];
  expect(thread).toBeTruthy();
  expect(thread.peerName).toBe("Bo");
  expect(thread.messages).toEqual([]);
  expect(thread.unread).toBe(0);
  expect(thread.peerLeft).toBe(false);
});

test("peerLeft marks the thread as left but keeps its messages", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(state, peerJoined({ socketId: "peer-1", name: "Ana" }));
  state = callReducer(state, directMessageReceived({ message: incoming("m1") }));
  state = callReducer(state, peerLeft({ socketId: "peer-1" }));
  expect(state.peers.length).toBe(0);
  const thread = state.directThreads["peer-1"];
  expect(thread).toBeTruthy();
  expect(thread.peerLeft).toBe(true);
  expect(thread.messages.length).toBe(1);
});

test("directMessageReceived caps a thread at 100 messages, dropping the oldest", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  for (let i = 0; i < 101; i++) {
    state = callReducer(
      state,
      directMessageReceived({ message: incoming("m" + i, 1000 + i) }),
    );
  }
  const thread = state.directThreads["peer-1"];
  expect(thread.messages.length).toBe(100);
  expect(thread.messages.at(0)?.id).toBe("m1");
  expect(thread.messages.at(-1)?.id).toBe("m100");
});

test("joinStarted resets DM threads with the rest of the call state", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(state, directMessageReceived({ message: incoming("m1") }));
  expect(Object.keys(state.directThreads).length).toBe(1);
  state = callReducer(state, joinStarted({ roomId: "room-1" }));
  expect(state.directThreads).toEqual({});
  expect(state.activeDmPeerId).toBeNull();
});
