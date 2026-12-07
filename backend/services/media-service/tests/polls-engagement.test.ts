import { describe, expect, test } from "vitest";
import {
  isValidPollDurationSeconds,
  isValidPollOptionIndices,
  participationPatchError,
  pollEndsAt,
  quizPollError,
  tallyPollVotes,
  votersByOption,
} from "../src/signaling/validation.ts";
import { Room } from "../src/mediasoup/room.ts";

// Room-method tests use the same bare-instance pattern as
// roomChatHistory.test.ts: Room.create needs a mediasoup worker, and
// the poll methods touch no media state, so the tests build a bare
// instance and seed the fields they touch directly.
function bareRoom(): Room {
  const room = Object.create(Room.prototype) as Room;
  const seeded = room as unknown as {
    polls: Map<string, unknown>;
    pollTimers: Map<string, ReturnType<typeof setTimeout>>;
    peers: Map<string, { name: string }>;
    reactionsEnabled: boolean;
    pollVotingEnabled: boolean;
  };
  seeded.polls = new Map();
  seeded.pollTimers = new Map();
  seeded.peers = new Map([
    ["s1", { name: "Ana" }],
    ["s2", { name: "Bo" }],
    ["s3", { name: "Cy" }],
  ]);
  // A fresh Room starts with both participation flags on (the field
  // initializers in room.ts); the bare instance is seeded the same way.
  seeded.reactionsEnabled = true;
  seeded.pollVotingEnabled = true;
  return room;
}

function multiRoom(): Room {
  const room = bareRoom();
  room.createPoll("s1", "Lunch?", ["Yes", "No", "Maybe"], false, { allowMultiple: true });
  return room;
}

describe("isValidPollDurationSeconds", () => {
  test("accepts integers from 10 to 3600 seconds", () => {
    expect(isValidPollDurationSeconds(10)).toBe(true);
    expect(isValidPollDurationSeconds(60)).toBe(true);
    expect(isValidPollDurationSeconds(3600)).toBe(true);
    expect(isValidPollDurationSeconds(9)).toBe(false);
    expect(isValidPollDurationSeconds(3601)).toBe(false);
    expect(isValidPollDurationSeconds(60.5)).toBe(false);
    expect(isValidPollDurationSeconds("60")).toBe(false);
    expect(isValidPollDurationSeconds(undefined)).toBe(false);
  });
});

describe("pollEndsAt", () => {
  test("adds the duration in milliseconds to now", () => {
    expect(pollEndsAt(60, 1000)).toBe(61000);
    expect(pollEndsAt(10, 0)).toBe(10000);
    expect(pollEndsAt(3600, 500)).toBe(3600500);
  });
});

describe("isValidPollOptionIndices", () => {
  test("accepts a non-empty array of distinct in-range indexes", () => {
    expect(isValidPollOptionIndices([0], 3)).toBe(true);
    expect(isValidPollOptionIndices([0, 2], 3)).toBe(true);
    expect(isValidPollOptionIndices([2, 1, 0], 3)).toBe(true);
  });
  test("rejects empty, duplicate, out-of-range, non-integer or non-array values", () => {
    expect(isValidPollOptionIndices([], 3)).toBe(false);
    expect(isValidPollOptionIndices([0, 0], 3)).toBe(false);
    expect(isValidPollOptionIndices([3], 3)).toBe(false);
    expect(isValidPollOptionIndices([-1], 3)).toBe(false);
    expect(isValidPollOptionIndices([1.5], 3)).toBe(false);
    expect(isValidPollOptionIndices(["1"], 3)).toBe(false);
    expect(isValidPollOptionIndices(1, 3)).toBe(false);
    expect(isValidPollOptionIndices(undefined, 3)).toBe(false);
  });
});

describe("quizPollError", () => {
  test("accepts a quiz with a valid correct index, and a non-quiz", () => {
    expect(quizPollError(true, 1, 3, false)).toBeNull();
    expect(quizPollError(true, 0, 3, false)).toBeNull();
    expect(quizPollError(false, undefined, 3, false)).toBeNull();
    expect(quizPollError(undefined, undefined, 3, false)).toBeNull();
  });
  test("rejects a missing or out-of-range correct index, a quiz combined with allowMultiple, and a non-boolean isQuiz", () => {
    expect(quizPollError(true, undefined, 3, false)).toBe("correctOptionIndex must be a valid option index");
    expect(quizPollError(true, 3, 3, false)).toBe("correctOptionIndex must be a valid option index");
    expect(quizPollError(true, 0, 3, true)).toBe(
      "quiz polls are single-choice only: isQuiz cannot be combined with allowMultiple",
    );
    expect(quizPollError("yes", 0, 3, false)).toBe("isQuiz must be a boolean");
  });
});

describe("participationPatchError", () => {
  test("accepts either flag alone or both together", () => {
    expect(participationPatchError(true, undefined)).toBeNull();
    expect(participationPatchError(undefined, false)).toBeNull();
    expect(participationPatchError(false, true)).toBeNull();
  });
  test("rejects an empty patch and non-boolean flags", () => {
    expect(participationPatchError(undefined, undefined)).toBe(
      "at least one of reactionsEnabled or pollVotingEnabled is required",
    );
    expect(participationPatchError("yes", undefined)).toBe("reactionsEnabled must be a boolean");
    expect(participationPatchError(undefined, 1)).toBe("pollVotingEnabled must be a boolean");
  });
});

describe("tallyPollVotes with multi-choice votes", () => {
  test("counts every option a voter picked, mixing single and multi votes", () => {
    const votes = new Map<string, number | number[]>([
      ["s1", [0, 2]],
      ["s2", 1],
      ["s3", [0, 1]],
    ]);
    expect(tallyPollVotes(votes, 3)).toEqual([2, 2, 1]);
  });
});

describe("votersByOption with multi-choice votes", () => {
  test("a voter appears under every option they picked", () => {
    const votes = new Map<string, number | number[]>([
      ["s1", [0, 1]],
      ["s2", 1],
    ]);
    const names: Record<string, string> = { s1: "Ana", s2: "Bo" };
    expect(votersByOption(votes, 2, (id) => names[id])).toEqual([["Ana"], ["Ana", "Bo"]]);
  });
});

describe("Room multi-choice polls", () => {
  test("one voter picking two options counts once in totalVotes and under both options", () => {
    const room = multiRoom();
    const pollId = room.getPollViews()[0]?.id as string;
    const result = room.votePoll("s1", pollId, [0, 2]);
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.poll.counts).toEqual([1, 0, 1]);
    expect(result.poll.totalVotes).toBe(1);
    expect(result.poll.voters).toEqual([["Ana"], [], ["Ana"]]);
  });
  test("a re-vote replaces the previous selection and keeps the counts consistent", () => {
    const room = multiRoom();
    const pollId = room.getPollViews()[0]?.id as string;
    room.votePoll("s1", pollId, [0, 2]);
    const result = room.votePoll("s1", pollId, [1]);
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.poll.counts).toEqual([0, 1, 0]);
    expect(result.poll.totalVotes).toBe(1);
    expect(result.poll.voters).toEqual([[], ["Ana"], []]);
    room.votePoll("s2", pollId, [0, 1]);
    const view = room.getPollView(pollId);
    expect(view?.counts).toEqual([1, 2, 0]);
    expect(view?.totalVotes).toBe(2);
  });
  test("a second vote on a single-choice poll is still rejected", () => {
    const room = bareRoom();
    room.createPoll("s1", "Lunch?", ["Yes", "No"], false);
    const pollId = room.getPollViews()[0]?.id as string;
    expect(room.votePoll("s1", pollId, 0)).not.toHaveProperty("error");
    expect(room.votePoll("s1", pollId, 1)).toEqual({ error: "already voted" });
  });
  test("duplicate indexes in one multi-choice vote are rejected", () => {
    const room = multiRoom();
    const pollId = room.getPollViews()[0]?.id as string;
    expect(room.votePoll("s1", pollId, [0, 0])).toEqual({
      error: "optionIndices must not contain duplicates",
    });
  });
  test("an out-of-range index in a multi-choice vote is rejected", () => {
    const room = multiRoom();
    const pollId = room.getPollViews()[0]?.id as string;
    expect(room.votePoll("s1", pollId, [0, 5])).toEqual({ error: "optionIndex out of range" });
  });
});

describe("Room poll timer", () => {
  test("a timed poll carries endsAt about durationSeconds in the future, visible to late joiners", () => {
    const room = bareRoom();
    const before = Date.now();
    const poll = room.createPoll("s1", "Timed?", ["Yes", "No"], false, { durationSeconds: 60 });
    const after = Date.now();
    expect(poll.endsAt).toBeGreaterThanOrEqual(before + 60000);
    expect(poll.endsAt).toBeLessThanOrEqual(after + 60000);
    expect(room.getPollViews()[0]?.endsAt).toBe(poll.endsAt);
  });
  test("a poll without a duration has no endsAt", () => {
    const room = bareRoom();
    const poll = room.createPoll("s1", "Open?", ["Yes", "No"], false);
    expect(poll.endsAt).toBeUndefined();
    expect(poll.allowMultiple).toBe(false);
  });
});

describe("Room quiz polls", () => {
  test("the correct option is hidden while open and revealed on close", () => {
    const room = bareRoom();
    const poll = room.createPoll("s1", "Capital?", ["Paris", "Rome"], false, {
      isQuiz: true,
      correctOptionIndex: 0,
    });
    expect(poll.correctOptionIndex).toBeUndefined();
    room.votePoll("s2", poll.id, 1);
    const closed = room.closePoll(poll.id);
    expect(closed?.status).toBe("closed");
    expect(closed?.correctOptionIndex).toBe(0);
    expect(closed?.counts).toEqual([0, 1]);
  });
  test("a closed non-quiz poll never reveals a correct option", () => {
    const room = bareRoom();
    const poll = room.createPoll("s1", "Lunch?", ["Yes", "No"], false);
    expect(room.closePoll(poll.id)?.correctOptionIndex).toBeUndefined();
  });
  test("an anonymous quiz reveals the correct index on close but no voter names", () => {
    const room = bareRoom();
    const poll = room.createPoll("s1", "Capital?", ["Paris", "Rome"], true, {
      isQuiz: true,
      correctOptionIndex: 1,
    });
    room.votePoll("s2", poll.id, 1);
    const closed = room.closePoll(poll.id);
    expect(closed?.correctOptionIndex).toBe(1);
    expect(closed?.counts).toEqual([0, 1]);
    expect(closed?.voters).toBeUndefined();
  });
});

describe("Room participation", () => {
  test("both flags default to on", () => {
    expect(bareRoom().getParticipation()).toEqual({ reactionsEnabled: true, pollVotingEnabled: true });
  });
  test("setParticipation toggles one flag at a time and returns the new state", () => {
    const room = bareRoom();
    expect(room.setParticipation({ reactionsEnabled: false })).toEqual({
      reactionsEnabled: false,
      pollVotingEnabled: true,
    });
    expect(room.setParticipation({ pollVotingEnabled: false })).toEqual({
      reactionsEnabled: false,
      pollVotingEnabled: false,
    });
    expect(room.setParticipation({ reactionsEnabled: true })).toEqual({
      reactionsEnabled: true,
      pollVotingEnabled: false,
    });
  });
  test("an empty patch changes nothing", () => {
    const room = bareRoom();
    room.setParticipation({ reactionsEnabled: false });
    expect(room.setParticipation({})).toEqual({ reactionsEnabled: false, pollVotingEnabled: true });
  });
});
