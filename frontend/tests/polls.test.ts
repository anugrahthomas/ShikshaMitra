import { describe, expect, test } from "vitest";
import callReducer, {
  joinStarted,
  participationChanged,
  pollVoted,
} from "../src/store/callSlice.ts";
import {
  buildCreatePollPayload,
  formatPollRemaining,
  parsePollDurationMinutes,
  pollCorrectCount,
  pollDurationSeconds,
  toggleMultiSelection,
  voteIncludes,
} from "../src/call/polls.ts";
import type { PollView } from "../src/call/protocol.ts";

function freshState() {
  return callReducer(undefined, { type: "@@INIT" });
}

function view(overrides: Partial<PollView> = {}): PollView {
  return {
    id: "p1",
    question: "Capital of France?",
    options: ["Paris", "London", "Rome"],
    createdBy: { socketId: "peer-1", name: "Ana" },
    anonymous: false,
    status: "open",
    allowMultiple: false,
    isQuiz: false,
    counts: [3, 1, 0],
    totalVotes: 4,
    createdAt: 1000,
    ...overrides,
  };
}

describe("parsePollDurationMinutes", () => {
  test("blank means no limit", () => {
    expect(parsePollDurationMinutes("")).toBeNull();
    expect(parsePollDurationMinutes("   ")).toBeNull();
  });

  test("accepts 1 to 60 minutes", () => {
    expect(parsePollDurationMinutes("1")).toBe(1);
    expect(parsePollDurationMinutes("5")).toBe(5);
    expect(parsePollDurationMinutes("60")).toBe(60);
    expect(parsePollDurationMinutes(" 10 ")).toBe(10);
  });

  test("rejects out of range and non-integer input", () => {
    expect(parsePollDurationMinutes("0")).toBeNull();
    expect(parsePollDurationMinutes("61")).toBeNull();
    expect(parsePollDurationMinutes("abc")).toBeNull();
    expect(parsePollDurationMinutes("5.5")).toBeNull();
    expect(parsePollDurationMinutes("-3")).toBeNull();
  });
});

describe("pollDurationSeconds", () => {
  test("null minutes means no duration sent", () => {
    expect(pollDurationSeconds(null)).toBeUndefined();
  });

  test("converts minutes to seconds", () => {
    expect(pollDurationSeconds(1)).toBe(60);
    expect(pollDurationSeconds(5)).toBe(300);
    expect(pollDurationSeconds(60)).toBe(3600);
  });
});

describe("formatPollRemaining", () => {
  test("no endsAt means no countdown", () => {
    expect(formatPollRemaining(undefined, 1000)).toBeNull();
  });

  test("expired polls report time is up", () => {
    expect(formatPollRemaining(1000, 1000)).toBe("time is up");
    expect(formatPollRemaining(500, 1000)).toBe("time is up");
  });

  test("under a minute left", () => {
    expect(formatPollRemaining(1000 + 30 * 1000, 1000)).toBe("less than a minute left");
    expect(formatPollRemaining(1000 + 59 * 1000, 1000)).toBe("less than a minute left");
  });

  test("formats minutes and seconds", () => {
    expect(formatPollRemaining(1000 + 90 * 1000, 1000)).toBe("1:30 left");
    expect(formatPollRemaining(1000 + 61 * 1000, 1000)).toBe("1:01 left");
    expect(formatPollRemaining(1000 + 3600 * 1000, 1000)).toBe("60:00 left");
  });
});

describe("voteIncludes", () => {
  test("no vote includes nothing", () => {
    expect(voteIncludes(undefined, 0)).toBe(false);
  });

  test("single-choice vote matches one index", () => {
    expect(voteIncludes(1, 1)).toBe(true);
    expect(voteIncludes(1, 0)).toBe(false);
  });

  test("multi-choice vote matches any picked index", () => {
    expect(voteIncludes([0, 2], 2)).toBe(true);
    expect(voteIncludes([0, 2], 1)).toBe(false);
    expect(voteIncludes([], 0)).toBe(false);
  });
});

describe("toggleMultiSelection", () => {
  test("adds an unpicked option, sorted", () => {
    expect(toggleMultiSelection([2], 0)).toEqual([0, 2]);
    expect(toggleMultiSelection([], 1)).toEqual([1]);
  });

  test("removes a picked option", () => {
    expect(toggleMultiSelection([0, 2], 0)).toEqual([2]);
    expect(toggleMultiSelection([1], 1)).toEqual([]);
  });

  test("does not mutate the input", () => {
    const selected = [0, 2];
    toggleMultiSelection(selected, 1);
    expect(selected).toEqual([0, 2]);
  });
});

describe("pollCorrectCount", () => {
  test("open quiz reveals nothing", () => {
    expect(pollCorrectCount(view({ isQuiz: true, correctOptionIndex: 0 }))).toBeNull();
  });

  test("closed non-quiz has no correct count", () => {
    expect(pollCorrectCount(view({ status: "closed" }))).toBeNull();
  });

  test("closed quiz without a revealed answer has no correct count", () => {
    expect(pollCorrectCount(view({ status: "closed", isQuiz: true }))).toBeNull();
  });

  test("closed quiz returns the tally of the correct option", () => {
    const poll = view({ status: "closed", isQuiz: true, correctOptionIndex: 0 });
    expect(pollCorrectCount(poll)).toBe(3);
    const other = view({ status: "closed", isQuiz: true, correctOptionIndex: 2 });
    expect(pollCorrectCount(other)).toBe(0);
  });
});

describe("buildCreatePollPayload", () => {
  const base = {
    question: "Lunch today?",
    options: ["Pizza", "Salad"],
    anonymous: false,
  };

  test("plain poll omits every optional field", () => {
    expect(buildCreatePollPayload(base)).toEqual(base);
  });

  test("multi-choice and duration are carried through", () => {
    expect(buildCreatePollPayload({ ...base, allowMultiple: true, durationSeconds: 300 })).toEqual({
      ...base,
      allowMultiple: true,
      durationSeconds: 300,
    });
  });

  test("quiz carries the correct option and forces single-choice", () => {
    expect(buildCreatePollPayload({ ...base, isQuiz: true, correctOptionIndex: 1 })).toEqual({
      ...base,
      isQuiz: true,
      correctOptionIndex: 1,
    });
  });

  test("quiz combined with allowMultiple is rejected", () => {
    expect(() =>
      buildCreatePollPayload({ ...base, isQuiz: true, correctOptionIndex: 0, allowMultiple: true }),
    ).toThrow("quiz polls are single-choice only");
  });

  test("quiz without a correct option is rejected", () => {
    expect(() => buildCreatePollPayload({ ...base, isQuiz: true })).toThrow(
      "quiz polls need a correct option",
    );
  });

  test("durations outside 10 to 3600 seconds are rejected", () => {
    expect(() => buildCreatePollPayload({ ...base, durationSeconds: 5 })).toThrow(
      "poll duration must be 10 to 3600 seconds",
    );
    expect(() => buildCreatePollPayload({ ...base, durationSeconds: 3601 })).toThrow(
      "poll duration must be 10 to 3600 seconds",
    );
    expect(buildCreatePollPayload({ ...base, durationSeconds: 10 }).durationSeconds).toBe(10);
    expect(buildCreatePollPayload({ ...base, durationSeconds: 3600 }).durationSeconds).toBe(3600);
  });
});

describe("participation state", () => {
  test("both flags default to true", () => {
    const state = freshState();
    expect(state.participation).toEqual({ reactionsEnabled: true, pollVotingEnabled: true });
  });

  test("participationChanged flips one flag and keeps the other", () => {
    let state = freshState();
    state = callReducer(state, participationChanged({ reactionsEnabled: false }));
    expect(state.participation).toEqual({ reactionsEnabled: false, pollVotingEnabled: true });
    state = callReducer(state, participationChanged({ pollVotingEnabled: false }));
    expect(state.participation).toEqual({ reactionsEnabled: false, pollVotingEnabled: false });
    state = callReducer(state, participationChanged({ reactionsEnabled: true }));
    expect(state.participation).toEqual({ reactionsEnabled: true, pollVotingEnabled: false });
  });

  test("participationChanged with no flags changes nothing", () => {
    let state = freshState();
    state = callReducer(state, participationChanged({ reactionsEnabled: false }));
    state = callReducer(state, participationChanged({}));
    expect(state.participation.reactionsEnabled).toBe(false);
  });

  test("joinStarted resets participation to both true", () => {
    let state = freshState();
    state = callReducer(state, participationChanged({ reactionsEnabled: false, pollVotingEnabled: false }));
    state = callReducer(state, joinStarted({ roomId: "room-1" }));
    expect(state.participation).toEqual({ reactionsEnabled: true, pollVotingEnabled: true });
  });
});

describe("multi-choice vote state", () => {
  test("pollVoted stores an array of indices for multi-choice polls", () => {
    let state = freshState();
    state = callReducer(state, pollVoted({ pollId: "p1", optionIndex: [0, 2] }));
    expect(state.myVotes["p1"]).toEqual([0, 2]);
  });

  test("a re-vote replaces the previous selection", () => {
    let state = freshState();
    state = callReducer(state, pollVoted({ pollId: "p1", optionIndex: [0, 2] }));
    state = callReducer(state, pollVoted({ pollId: "p1", optionIndex: [1] }));
    expect(state.myVotes["p1"]).toEqual([1]);
  });

  test("single-choice votes still store a number", () => {
    let state = freshState();
    state = callReducer(state, pollVoted({ pollId: "p1", optionIndex: 1 }));
    expect(state.myVotes["p1"]).toBe(1);
  });
});
