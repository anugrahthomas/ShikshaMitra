import { describe, expect, test } from "vitest";
import {
  canCreatePoll,
  isValidPollId,
  isValidPollOptionIndex,
  isValidPollOptions,
  isValidPollQuestion,
  sanitizePollOptions,
  tallyPollVotes,
  votersByOption,
} from "../src/signaling/validation.ts";

describe("isValidPollQuestion", () => {
  test("accepts 1 to 200 chars, trims before measuring", () => {
    expect(isValidPollQuestion("Lunch?")).toBe(true);
    expect(isValidPollQuestion("  Lunch?  ")).toBe(true);
    expect(isValidPollQuestion("x".repeat(200))).toBe(true);
    expect(isValidPollQuestion("")).toBe(false);
    expect(isValidPollQuestion("   ")).toBe(false);
    expect(isValidPollQuestion("x".repeat(201))).toBe(false);
    expect(isValidPollQuestion(undefined)).toBe(false);
    expect(isValidPollQuestion(42)).toBe(false);
  });
});

describe("sanitizePollOptions / isValidPollOptions", () => {
  test("accepts 2 to 5 options and trims each", () => {
    expect(sanitizePollOptions([" Yes ", "No"])).toEqual(["Yes", "No"]);
    expect(sanitizePollOptions(["a", "b", "c", "d", "e"])).toEqual(["a", "b", "c", "d", "e"]);
    expect(isValidPollOptions(["Yes", "No"])).toBe(true);
  });
  test("rejects too few, too many, blank, overlong or non-string options", () => {
    expect(sanitizePollOptions(["only one"])).toBeNull();
    expect(sanitizePollOptions(["a", "b", "c", "d", "e", "f"])).toBeNull();
    expect(sanitizePollOptions(["Yes", "  "])).toBeNull();
    expect(sanitizePollOptions(["Yes", "x".repeat(101)])).toBeNull();
    expect(sanitizePollOptions(["Yes", 3])).toBeNull();
    expect(sanitizePollOptions("Yes, No")).toBeNull();
    expect(sanitizePollOptions(undefined)).toBeNull();
    expect(isValidPollOptions(["only one"])).toBe(false);
  });
});

describe("isValidPollOptionIndex", () => {
  test("accepts only integers inside the option range", () => {
    expect(isValidPollOptionIndex(0, 3)).toBe(true);
    expect(isValidPollOptionIndex(2, 3)).toBe(true);
    expect(isValidPollOptionIndex(3, 3)).toBe(false);
    expect(isValidPollOptionIndex(-1, 3)).toBe(false);
    expect(isValidPollOptionIndex(1.5, 3)).toBe(false);
    expect(isValidPollOptionIndex("1", 3)).toBe(false);
    expect(isValidPollOptionIndex(undefined, 3)).toBe(false);
  });
});

describe("isValidPollId", () => {
  test("accepts any non-blank string id", () => {
    expect(isValidPollId("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isValidPollId("")).toBe(false);
    expect(isValidPollId("   ")).toBe(false);
    expect(isValidPollId(undefined)).toBe(false);
    expect(isValidPollId(7)).toBe(false);
  });
});

describe("canCreatePoll", () => {
  test("host, co-host and teacher may create polls; students may not", () => {
    expect(canCreatePoll("host")).toBe(true);
    expect(canCreatePoll("co-host")).toBe(true);
    expect(canCreatePoll("teacher")).toBe(true);
    expect(canCreatePoll("student")).toBe(false);
  });
});

describe("tallyPollVotes", () => {
  test("counts one vote per voter per option", () => {
    const votes = new Map([
      ["s1", 0],
      ["s2", 1],
      ["s3", 0],
      ["s4", 2],
    ]);
    expect(tallyPollVotes(votes, 3)).toEqual([2, 1, 1]);
  });
  test("empty votes give all-zero counts", () => {
    expect(tallyPollVotes(new Map(), 2)).toEqual([0, 0]);
  });
  test("out-of-range votes are ignored, never crash the tally", () => {
    const votes = new Map([
      ["s1", 5],
      ["s2", -1],
      ["s3", 1],
    ]);
    expect(tallyPollVotes(votes, 2)).toEqual([0, 1]);
  });
});

describe("votersByOption", () => {
  test("groups voter names per option in vote order", () => {
    const votes = new Map([
      ["s1", 0],
      ["s2", 1],
      ["s3", 0],
    ]);
    const names: Record<string, string> = { s1: "Ana", s2: "Bo", s3: "Cy" };
    expect(votersByOption(votes, 2, (id) => names[id])).toEqual([["Ana", "Cy"], ["Bo"]]);
  });
  test("skips voters whose name cannot be resolved", () => {
    const votes = new Map([
      ["s1", 0],
      ["gone", 0],
    ]);
    expect(votersByOption(votes, 1, (id) => (id === "s1" ? "Ana" : undefined))).toEqual([["Ana"]]);
  });
});
