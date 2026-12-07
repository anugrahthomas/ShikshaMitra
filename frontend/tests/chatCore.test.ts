import { expect, test } from "vitest";
import callReducer, {
  chatHistorySet,
  chatMessageDeleted,
  chatMessageReceived,
  chatOpenChanged,
} from "../src/store/callSlice.ts";
import type { ChatMessageState } from "../src/store/callSlice.ts";

function freshState() {
  return callReducer(undefined, { type: "@@INIT" });
}

function message(id: string, text = "hello", mine = false): ChatMessageState {
  return { id, socketId: "peer-1", name: "Ana", text, at: 1000, mine };
}

test("chatHistorySet replaces the chat list and clears unread", () => {
  let state = freshState();
  state = callReducer(state, chatMessageReceived({ message: message("old-1") }));
  state = callReducer(state, chatMessageReceived({ message: message("old-2") }));
  expect(state.chat.length).toBe(2);
  expect(state.unread).toBe(2);
  state = callReducer(state, chatHistorySet({ messages: [message("new-1", "from history")] }));
  expect(state.chat.map((m) => m.id)).toEqual(["new-1"]);
  expect(state.chat.at(0)?.text).toBe("from history");
  expect(state.unread).toBe(0);
});

test("chatHistorySet dedups repeated ids, keeping the first", () => {
  let state = freshState();
  state = callReducer(
    state,
    chatHistorySet({
      messages: [message("m1", "first"), message("m2"), message("m1", "duplicate")],
    }),
  );
  expect(state.chat.map((m) => m.id)).toEqual(["m1", "m2"]);
  expect(state.chat.at(0)?.text).toBe("first");
});

test("chatHistorySet caps the list at 100, dropping the oldest", () => {
  let state = freshState();
  const messages: ChatMessageState[] = [];
  for (let i = 0; i < 105; i++) messages.push(message("h" + i));
  state = callReducer(state, chatHistorySet({ messages }));
  expect(state.chat.length).toBe(100);
  expect(state.chat.at(0)?.id).toBe("h5");
  expect(state.chat.at(-1)?.id).toBe("h104");
});

test("chatMessageReceived ignores a duplicate id and does not bump unread twice", () => {
  let state = freshState();
  state = callReducer(state, chatMessageReceived({ message: message("srv-1") }));
  state = callReducer(state, chatMessageReceived({ message: message("srv-1") }));
  expect(state.chat.length).toBe(1);
  expect(state.unread).toBe(1);
});

test("chatMessageReceived caps unread at 100 while the panel is closed", () => {
  let state = freshState();
  expect(state.chatOpen).toBe(false);
  for (let i = 0; i < 105; i++) {
    state = callReducer(state, chatMessageReceived({ message: message("u" + i) }));
  }
  expect(state.chat.length).toBe(100);
  expect(state.unread).toBe(100);
});

test("chatMessageReceived stores the given server id verbatim", () => {
  let state = freshState();
  state = callReducer(
    state,
    chatMessageReceived({ message: message("123e4567-e89b-12d3-a456-426614174000") }),
  );
  expect(state.chat.at(0)?.id).toBe("123e4567-e89b-12d3-a456-426614174000");
});

test("chatMessageDeleted removes only the named message", () => {
  let state = freshState();
  state = callReducer(state, chatMessageReceived({ message: message("m1") }));
  state = callReducer(state, chatMessageReceived({ message: message("m2") }));
  state = callReducer(state, chatMessageReceived({ message: message("m3") }));
  state = callReducer(state, chatMessageDeleted({ id: "m2" }));
  expect(state.chat.map((m) => m.id)).toEqual(["m1", "m3"]);
});

test("chatMessageDeleted is a no-op for an unknown id", () => {
  let state = freshState();
  state = callReducer(state, chatMessageReceived({ message: message("m1") }));
  state = callReducer(state, chatMessageDeleted({ id: "no-such-message" }));
  expect(state.chat.map((m) => m.id)).toEqual(["m1"]);
  expect(state.unread).toBe(1);
});

test("chatOpenChanged still clears unread after history and live messages", () => {
  let state = freshState();
  state = callReducer(state, chatMessageReceived({ message: message("m1") }));
  state = callReducer(state, chatOpenChanged({ open: true }));
  expect(state.unread).toBe(0);
  expect(state.chat.length).toBe(1);
});
