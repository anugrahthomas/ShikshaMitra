import { describe, expect, test } from "vitest";
import {
  PRIVATE_MESSAGE_MAX_CHARS,
  cleanPrivateMessageText,
  isValidPrivateMessageTarget,
} from "../src/signaling/validation.ts";

describe("PRIVATE_MESSAGE_MAX_CHARS", () => {
  test("matches the room chat limit of 1000 chars", () => {
    expect(PRIVATE_MESSAGE_MAX_CHARS).toBe(1000);
  });
});

describe("cleanPrivateMessageText", () => {
  test("trims surrounding whitespace", () => {
    expect(cleanPrivateMessageText("  hello  ")).toBe("hello");
  });

  test("caps text at 1000 chars, like room chat", () => {
    const long = "x".repeat(1500);
    const cleaned = cleanPrivateMessageText(long);
    expect(cleaned.length).toBe(1000);
    expect(cleaned).toBe("x".repeat(1000));
  });

  test("keeps a 1000-char message intact", () => {
    const exact = "y".repeat(1000);
    expect(cleanPrivateMessageText(exact)).toBe(exact);
  });

  test("returns an empty string for empty or whitespace-only text", () => {
    expect(cleanPrivateMessageText("")).toBe("");
    expect(cleanPrivateMessageText("   ")).toBe("");
    expect(cleanPrivateMessageText("\n\t")).toBe("");
  });

  test("returns an empty string for non-string values", () => {
    const bad: unknown[] = [42, null, undefined, {}, ["hello"], true];
    for (const value of bad) {
      expect(cleanPrivateMessageText(value)).toBe("");
    }
  });
});

describe("isValidPrivateMessageTarget", () => {
  test("accepts any non-empty socket id string", () => {
    expect(isValidPrivateMessageTarget("abc123")).toBe(true);
    expect(isValidPrivateMessageTarget("socket-id-1")).toBe(true);
  });

  test("rejects empty and non-string targets", () => {
    const bad: unknown[] = ["", 42, null, undefined, {}, ["abc"]];
    for (const value of bad) {
      expect(isValidPrivateMessageTarget(value)).toBe(false);
    }
  });
});
