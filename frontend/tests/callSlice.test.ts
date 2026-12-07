import { expect, test } from "vitest";
import callReducer, {
  chatMessageReceived,
  devicesChanged,
  handRaiseReceived,
  joinConnected,
  joinStarted,
  meetingNoticeSet,
  muteAllNoticeSet,
  ownRoleSet,
  peopleOpenChanged,
  peerJoined,
  peerLeft,
  peerRoleChanged,
  pollReceived,
  pollVoted,
  pollsOpenChanged,
  pollsReceived,
  reactionReceived,
  reactionRemoved,
  roomLockChanged,
  screenShareErrorSet,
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
  if (!found) throw new Error("expected peer " + socketId);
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

test("peerJoined stores the server-given role, defaulting to student", () => {
  let state = freshState();
  state = callReducer(
    state,
    peerJoined({ socketId: "peer-1", name: "Ana", role: "teacher" }),
  );
  expect(peer(state, "peer-1")?.role).toBe("teacher");
  state = callReducer(state, peerJoined({ socketId: "peer-2", name: "Bo" }));
  expect(peer(state, "peer-2")?.role).toBe("student");
});

test("ownRoleSet and peerRoleChanged track roles, including self", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(state, ownRoleSet({ role: "host" }));
  expect(state.myRole).toBe("host");
  state = callReducer(state, peerJoined({ socketId: "peer-1", name: "Ana", role: "student" }));
  state = callReducer(state, peerRoleChanged({ socketId: "peer-1", role: "co-host" }));
  expect(peer(state, "peer-1")?.role).toBe("co-host");
  state = callReducer(state, peerRoleChanged({ socketId: "me", role: "teacher" }));
  expect(state.myRole).toBe("teacher");
});

test("roomLockChanged, peopleOpenChanged and meetingNoticeSet", () => {
  let state = freshState();
  state = callReducer(state, roomLockChanged({ locked: true }));
  expect(state.roomLocked).toBe(true);
  state = callReducer(state, peopleOpenChanged({ open: true }));
  expect(state.peopleOpen).toBe(true);
  state = callReducer(state, meetingNoticeSet({ notice: "You were removed." }));
  expect(state.meetingNotice).toBe("You were removed.");
  state = callReducer(state, meetingNoticeSet({ notice: null }));
  expect(state.meetingNotice).toBeNull();
});

test("muteAllNoticeSet shows the transient mute-all toast and clears it", () => {
  let state = freshState();
  expect(state.muteAllNotice).toBeNull();
  state = callReducer(
    state,
    muteAllNoticeSet({ notice: "Ana muted everyone (3 participants)." }),
  );
  expect(state.muteAllNotice).toBe("Ana muted everyone (3 participants).");
  state = callReducer(state, muteAllNoticeSet({ notice: null }));
  expect(state.muteAllNotice).toBeNull();
});

test("joinStarted resets the mute-all notice with the rest of the call state", () => {
  let state = freshState();
  state = callReducer(state, muteAllNoticeSet({ notice: "Ana muted everyone (3 participants)." }));
  expect(state.muteAllNotice).not.toBeNull();
  state = callReducer(state, joinStarted({ roomId: "room-1" }));
  expect(state.muteAllNotice).toBeNull();
  expect(state.status).toBe("joining");
});

function poll(id: string, status: "open" | "closed" = "open") {
  return {
    id,
    question: "Lunch today?",
    options: ["Pizza", "Salad"],
    createdBy: { socketId: "peer-1", name: "Ana" },
    anonymous: false,
    status,
    allowMultiple: false,
    isQuiz: false,
    counts: [1, 0],
    totalVotes: 1,
    voters: [["Ana"], []],
    createdAt: 1000,
  };
}

test("pollsReceived keys polls by id, replacing any previous set", () => {
  let state = freshState();
  state = callReducer(state, pollsReceived({ polls: [poll("p1"), poll("p2")] }));
  expect(Object.keys(state.polls).sort()).toEqual(["p1", "p2"]);
  expect(state.polls["p1"].question).toBe("Lunch today?");
  state = callReducer(state, pollsReceived({ polls: [poll("p3")] }));
  expect(Object.keys(state.polls)).toEqual(["p3"]);
});

test("pollReceived upserts one poll, keeping the others", () => {
  let state = freshState();
  state = callReducer(state, pollsReceived({ polls: [poll("p1")] }));
  const updated = poll("p1");
  updated.counts = [1, 1];
  updated.totalVotes = 2;
  updated.voters = [["Ana"], ["Bo"]];
  state = callReducer(state, pollReceived({ poll: updated }));
  expect(state.polls["p1"].counts).toEqual([1, 1]);
  expect(state.polls["p1"].totalVotes).toBe(2);
  state = callReducer(state, pollReceived({ poll: poll("p2", "closed") }));
  expect(Object.keys(state.polls).sort()).toEqual(["p1", "p2"]);
  expect(state.polls["p2"].status).toBe("closed");
});

test("pollVoted records my vote per poll without touching the tally", () => {
  let state = freshState();
  state = callReducer(state, pollsReceived({ polls: [poll("p1")] }));
  state = callReducer(state, pollVoted({ pollId: "p1", optionIndex: 1 }));
  expect(state.myVotes["p1"]).toBe(1);
  expect(state.polls["p1"].counts).toEqual([1, 0]);
});

test("pollsOpenChanged toggles the polls panel", () => {
  let state = freshState();
  expect(state.pollsOpen).toBe(false);
  state = callReducer(state, pollsOpenChanged({ open: true }));
  expect(state.pollsOpen).toBe(true);
  state = callReducer(state, pollsOpenChanged({ open: false }));
  expect(state.pollsOpen).toBe(false);
});

test("joinStarted resets polls, the panel and my votes", () => {
  let state = freshState();
  state = callReducer(state, pollsReceived({ polls: [poll("p1")] }));
  state = callReducer(state, pollVoted({ pollId: "p1", optionIndex: 0 }));
  state = callReducer(state, pollsOpenChanged({ open: true }));
  state = callReducer(state, joinStarted({ roomId: "room-1" }));
  expect(state.polls).toEqual({});
  expect(state.myVotes).toEqual({});
  expect(state.pollsOpen).toBe(false);
});

test("devicesChanged starts unset and updates one device at a time", () => {
  let state = freshState();
  expect(state.micDeviceId).toBeUndefined();
  expect(state.cameraDeviceId).toBeUndefined();
  expect(state.audioOutputDeviceId).toBeUndefined();
  state = callReducer(state, devicesChanged({ micDeviceId: "mic-2" }));
  expect(state.micDeviceId).toBe("mic-2");
  expect(state.cameraDeviceId).toBeUndefined();
  state = callReducer(
    state,
    devicesChanged({ cameraDeviceId: "cam-1", audioOutputDeviceId: "spk-1" }),
  );
  expect(state.micDeviceId).toBe("mic-2");
  expect(state.cameraDeviceId).toBe("cam-1");
  expect(state.audioOutputDeviceId).toBe("spk-1");
});

test("screenShareErrorSet stores the failure and clears it", () => {
  let state = freshState();
  expect(state.screenShareError).toBeNull();
  state = callReducer(state, screenShareErrorSet({ error: "Screen sharing was blocked." }));
  expect(state.screenShareError).toBe("Screen sharing was blocked.");
  state = callReducer(state, screenShareErrorSet({ error: null }));
  expect(state.screenShareError).toBeNull();
});
