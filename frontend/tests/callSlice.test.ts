import { expect, test } from "vitest";
import callReducer, {
  chatMessageReceived,
  handRaiseReceived,
  joinConnected,
  peerJoined,
  peerLeft,
  reactionReceived,
  reactionRemoved,
  subtitleReceived,
  subtitleRemoved,
  subtitlesChanged,
  translatedVoiceChanged,
  translatedAudioPlaying,
} from "../src/store/callSlice.ts";
import type { ChatMessageState, ReactionState, SubtitleState } from "../src/store/callSlice.ts";

function freshState() {
  return callReducer(undefined, { type: "@@INIT" });
}

function reaction(id: string, emoji = "👍"): ReactionState {
  return { id, socketId: "peer-1", name: "Ana", emoji, at: 1000, mine: false };
}

function peer(state: ReturnType<typeof freshState>, socketId: string) {
  const found = state.peers.find((p) => p.socketId === socketId);
  expect(found, "expected peer " + socketId).toBeTruthy();
  return found;
}

test("reactionReceived appends reactions", () => {
  let state = freshState();
  state = callReducer(state, reactionReceived({ reaction: reaction("r1") }));
  state = callReducer(state, reactionReceived({ reaction: reaction("r2", "👏") }));
  expect(state.reactions.length).toBe(2);
  expect(state.reactions.at(1)?.emoji).toBe("👏");
});

test("reactionReceived caps the list at 20, dropping the oldest", () => {
  let state = freshState();
  for (let i = 0; i < 21; i++) {
    state = callReducer(state, reactionReceived({ reaction: reaction("r" + i) }));
  }
  expect(state.reactions.length).toBe(20);
  expect(state.reactions.at(0)?.id).toBe("r1");
  expect(state.reactions.at(-1)?.id).toBe("r20");
});

test("reactionRemoved drops only that id", () => {
  let state = freshState();
  state = callReducer(state, reactionReceived({ reaction: reaction("r1") }));
  state = callReducer(state, reactionReceived({ reaction: reaction("r2") }));
  state = callReducer(state, reactionRemoved({ id: "r1" }));
  expect(
    state.reactions.map((r) => r.id),
  ).toEqual(["r2"]);
});

test("handRaiseReceived updates own hand when the socket id is mine", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(
    state,
    handRaiseReceived({ socketId: "me", name: "Me", raised: true }),
  );
  expect(state.handRaised).toBe(true);
  state = callReducer(
    state,
    handRaiseReceived({ socketId: "me", name: "Me", raised: false }),
  );
  expect(state.handRaised).toBe(false);
});

test("handRaiseReceived updates a peer hand", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(state, peerJoined({ socketId: "peer-1", name: "Ana" }));
  expect(peer(state, "peer-1").handRaised).toBe(false);
  state = callReducer(
    state,
    handRaiseReceived({ socketId: "peer-1", name: "Ana", raised: true }),
  );
  expect(peer(state, "peer-1").handRaised).toBe(true);
});

test("handRaiseReceived adds an unknown peer instead of dropping the event", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(
    state,
    handRaiseReceived({ socketId: "peer-9", name: "Bo", raised: true }),
  );
  expect(state.peers.length).toBe(1);
  expect(peer(state, "peer-9").name).toBe("Bo");
  expect(peer(state, "peer-9").handRaised).toBe(true);
});

test("peerLeft removes the peer and their raised hand with them", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(state, peerJoined({ socketId: "peer-1", name: "Ana" }));
  state = callReducer(
    state,
    handRaiseReceived({ socketId: "peer-1", name: "Ana", raised: true }),
  );
  state = callReducer(state, peerLeft({ socketId: "peer-1" }));
  expect(state.peers.length).toBe(0);
});

function subtitle(id: string): SubtitleState {
  return {
    id,
    socketId: "peer-1",
    name: "Ana",
    original: "Hello, how are you?",
    translated: "नमस्ते, आप कैसे हैं?",
    language: "en",
    source: "en",
    target: "hi",
    at: 1000,
    mine: false,
  };
}

test("subtitleReceived appends subtitles", () => {
  let state = freshState();
  state = callReducer(state, subtitleReceived({ subtitle: subtitle("s1") }));
  expect(state.subtitles.length).toBe(1);
  expect(state.subtitles.at(0)?.translated).toBe("नमस्ते, आप कैसे हैं?");
});

test("subtitleReceived caps the list at 5, dropping the oldest", () => {
  let state = freshState();
  for (let i = 0; i < 6; i++) {
    state = callReducer(state, subtitleReceived({ subtitle: subtitle("s" + i) }));
  }
  expect(state.subtitles.length).toBe(5);
  expect(state.subtitles.at(0)?.id).toBe("s1");
  expect(state.subtitles.at(-1)?.id).toBe("s5");
});

test("subtitleRemoved drops only that id", () => {
  let state = freshState();
  state = callReducer(state, subtitleReceived({ subtitle: subtitle("s1") }));
  state = callReducer(state, subtitleReceived({ subtitle: subtitle("s2") }));
  state = callReducer(state, subtitleRemoved({ id: "s1" }));
  expect(
    state.subtitles.map((s) => s.id),
  ).toEqual(["s2"]);
});

test("subtitlesChanged toggles the flag and clears subtitles when turned off", () => {
  let state = freshState();
  state = callReducer(state, subtitleReceived({ subtitle: subtitle("s1") }));
  state = callReducer(state, subtitlesChanged({ on: true, source: "en", target: "hi" }));
  expect(state.subtitlesOn).toBe(true);
  expect(state.subtitleSource).toBe("en");
  expect(state.subtitleTarget).toBe("hi");
  expect(state.subtitles.length).toBe(1);
  state = callReducer(state, subtitlesChanged({ on: false, source: "en", target: "hi" }));
  expect(state.subtitlesOn).toBe(false);
  expect(state.subtitles.length).toBe(0);
});

test("subtitlesChanged switches the pair from en->hi to hi->en", () => {
  let state = freshState();
  state = callReducer(state, subtitlesChanged({ on: true, source: "en", target: "hi" }));
  expect(state.subtitleSource).toBe("en");
  expect(state.subtitleTarget).toBe("hi");
  state = callReducer(state, subtitlesChanged({ on: true, source: "hi", target: "en" }));
  expect(state.subtitlesOn).toBe(true);
  expect(state.subtitleSource).toBe("hi");
  expect(state.subtitleTarget).toBe("en");
});

test("translatedVoiceChanged toggles the flag", () => {
  let state = freshState();
  state = callReducer(state, translatedVoiceChanged({ on: true }));
  expect(state.translatedVoiceOn).toBe(true);
  state = callReducer(state, translatedVoiceChanged({ on: false }));
  expect(state.translatedVoiceOn).toBe(false);
});

test("translatedAudioPlaying tracks clip playback", () => {
  let state = freshState();
  state = callReducer(state, translatedAudioPlaying({ playing: true }));
  expect(state.playingTranslated).toBe(true);
  state = callReducer(state, translatedAudioPlaying({ playing: false }));
  expect(state.playingTranslated).toBe(false);
});

function chatFileMessage(id: string): ChatMessageState {
  return {
    id,
    socketId: "peer-1",
    name: "Ana",
    text: "",
    at: 1000,
    mine: false,
    file: {
      id: "123e4567-e89b-12d3-a456-426614174000.png",
      name: "photo.png",
      size: 2048,
      mime: "image/png",
      url: "/api/media/chat-files/123e4567-e89b-12d3-a456-426614174000.png",
    },
  };
}

test("chatMessageReceived stores a file message with its attachment", () => {
  let state = freshState();
  state = callReducer(state, chatMessageReceived({ message: chatFileMessage("m1") }));
  expect(state.chat.length).toBe(1);
  expect(state.chat.at(0)?.file?.name).toBe("photo.png");
  expect(state.chat.at(0)?.file?.size).toBe(2048);
  expect(state.chat.at(0)?.file?.mime).toBe("image/png");
  // A peer file message counts as unread while the panel is closed.
  expect(state.unread).toBe(1);
});
