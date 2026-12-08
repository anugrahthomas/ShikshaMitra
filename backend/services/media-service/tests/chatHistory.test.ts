import { describe, expect, test } from "vitest";
import {
  CHAT_HISTORY_MAX_MESSAGES,
  appendChatMessage,
  canDeleteChatMessage,
  isValidChatMessageId,
  type ChatMessage,
} from "../src/signaling/validation.ts";

function message(id: string, socketId = "s1", name = "Ana"): ChatMessage {
  return { id, socketId, name, text: "hello " + id, at: 1000 };
}

describe("canDeleteChatMessage", () => {
  test("the sender may delete their own message, whatever their role", () => {
    expect(canDeleteChatMessage("student", "s1", "s1")).toBe(true);
    expect(canDeleteChatMessage("host", "s1", "s1")).toBe(true);
    expect(canDeleteChatMessage("teacher", "s1", "s1")).toBe(true);
  });

  test("a moderator may delete a student's message", () => {
    expect(canDeleteChatMessage("host", "s-host", "s-student")).toBe(true);
    expect(canDeleteChatMessage("co-host", "s-cohost", "s-student")).toBe(true);
    expect(canDeleteChatMessage("teacher", "s-teacher", "s-student")).toBe(true);
  });

  test("a student may not delete another peer's message", () => {
    expect(canDeleteChatMessage("student", "s1", "s2")).toBe(false);
    expect(canDeleteChatMessage("student", "s1", "s-host")).toBe(false);
  });

  test("delete is not rank-ordered: a teacher may delete a co-host's message", () => {
    expect(canDeleteChatMessage("teacher", "s-teacher", "s-cohost")).toBe(true);
    expect(canDeleteChatMessage("co-host", "s-cohost", "s-host")).toBe(true);
    expect(canDeleteChatMessage("teacher", "s-teacher", "s-teacher2")).toBe(true);
  });
});

describe("isValidChatMessageId", () => {
  test("accepts any non-blank string id", () => {
    expect(isValidChatMessageId("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isValidChatMessageId("")).toBe(false);
    expect(isValidChatMessageId("   ")).toBe(false);
    expect(isValidChatMessageId(undefined)).toBe(false);
    expect(isValidChatMessageId(7)).toBe(false);
  });
});

describe("appendChatMessage", () => {
  test("appends in order, oldest first", () => {
    const out = appendChatMessage([message("m0")], message("m1"));
    expect(out.map((m) => m.id)).toEqual(["m0", "m1"]);
  });

  test("caps at 50, dropping the oldest", () => {
    expect(CHAT_HISTORY_MAX_MESSAGES).toBe(50);
    let history: ChatMessage[] = [];
    for (let i = 0; i < 51; i++) {
      history = appendChatMessage(history, message("m" + i));
    }
    expect(history.length).toBe(50);
    expect(history.at(0)?.id).toBe("m1");
    expect(history.at(-1)?.id).toBe("m50");
  });

  test("does not mutate the input list", () => {
    const before = [message("m0")];
    appendChatMessage(before, message("m1"));
    expect(before.length).toBe(1);
  });
});


