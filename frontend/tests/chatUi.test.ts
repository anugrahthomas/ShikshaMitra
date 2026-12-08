import { describe, expect, test } from "vitest";
import { CHAT_EMOJIS, insertEmojiAtCursor } from "../src/components/Chat/EmojiPicker.tsx";
import { groupChatMessages } from "../src/call/chatGroups.ts";
import { linkifySegments } from "../src/call/linkify.ts";

describe("insertEmojiAtCursor", () => {
  test("inserts in the middle of the text", () => {
    expect(insertEmojiAtCursor("hello world", 5, 5, "😀")).toBe("hello😀 world");
  });

  test("inserts at the end of the text", () => {
    expect(insertEmojiAtCursor("hello", 5, 5, "🎉")).toBe("hello🎉");
  });

  test("replaces the current selection", () => {
    expect(insertEmojiAtCursor("hello world", 6, 11, "🌈")).toBe("hello 🌈");
  });

  test("inserts into an empty draft", () => {
    expect(insertEmojiAtCursor("", 0, 0, "👍")).toBe("👍");
  });

  test("clamps an out-of-range cursor to the end", () => {
    expect(insertEmojiAtCursor("hi", 99, 99, "🔥")).toBe("hi🔥");
  });
});

describe("chat emoji set", () => {
  test("is a curated set of about fifty, separate from the reaction set", () => {
    expect(CHAT_EMOJIS.length).toBeGreaterThanOrEqual(40);
    expect(CHAT_EMOJIS.length).toBeLessThanOrEqual(60);
    expect(new Set(CHAT_EMOJIS).size).toBe(CHAT_EMOJIS.length);
  });
});

describe("linkifySegments", () => {
  test("plain text stays one text segment", () => {
    expect(linkifySegments("hello there")).toEqual([{ kind: "text", text: "hello there" }]);
  });

  test("empty text has no segments", () => {
    expect(linkifySegments("")).toEqual([]);
  });

  test("one URL splits into text, url and text", () => {
    expect(linkifySegments("see https://example.com/docs for details")).toEqual([
      { kind: "text", text: "see " },
      { kind: "url", text: "https://example.com/docs", href: "https://example.com/docs" },
      { kind: "text", text: " for details" },
    ]);
  });

  test("two URLs both link", () => {
    const segments = linkifySegments("a http://one.example and https://two.example b");
    expect(segments.filter((s) => s.kind === "url")).toEqual([
      { kind: "url", text: "http://one.example", href: "http://one.example" },
      { kind: "url", text: "https://two.example", href: "https://two.example" },
    ]);
  });

  test("trailing punctuation is not part of the URL", () => {
    expect(linkifySegments("see https://example.com." )).toEqual([
      { kind: "text", text: "see " },
      { kind: "url", text: "https://example.com", href: "https://example.com" },
      { kind: "text", text: "." },
    ]);
    const paren = linkifySegments("(see https://example.com/docs)");
    expect(paren.filter((s) => s.kind === "url")).toEqual([
      { kind: "url", text: "https://example.com/docs", href: "https://example.com/docs" },
    ]);
    expect(paren.at(-1)).toEqual({ kind: "text", text: ")" });
  });

  test("a bare URL on its own is one url segment", () => {
    expect(linkifySegments("https://example.com")).toEqual([
      { kind: "url", text: "https://example.com", href: "https://example.com" },
    ]);
  });
});

describe("groupChatMessages", () => {
  const at = (day: number, hour: number, minute: number) =>
    new Date(2026, 10, day, hour, minute, 0).getTime();
  const msg = (id: string, socketId: string, time: number) => ({
    id,
    socketId,
    name: socketId === "a" ? "Ana" : "Ben",
    text: id,
    at: time,
    mine: false,
  });

  test("consecutive messages from the same sender form one group", () => {
    const groups = groupChatMessages([
      msg("m1", "a", at(25, 10, 0)),
      msg("m2", "a", at(25, 10, 1)),
      msg("m3", "a", at(25, 10, 4)),
    ]);
    expect(groups.length).toBe(1);
    expect(groups[0].messages.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
  });

  test("a different sender breaks the group", () => {
    const groups = groupChatMessages([
      msg("m1", "a", at(25, 10, 0)),
      msg("m2", "b", at(25, 10, 0)),
      msg("m3", "a", at(25, 10, 1)),
    ]);
    expect(groups.length).toBe(3);
  });

  test("a gap over 5 minutes breaks the group, exactly 5 minutes does not", () => {
    const groups = groupChatMessages([
      msg("m1", "a", at(25, 10, 0)),
      msg("m2", "a", at(25, 10, 5)),
      msg("m3", "a", at(25, 10, 11)),
    ]);
    expect(groups.length).toBe(2);
    expect(groups[0].messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(groups[1].messages.map((m) => m.id)).toEqual(["m3"]);
  });

  test("a day change starts a new group with a different date key", () => {
    const groups = groupChatMessages([
      msg("m1", "a", at(25, 23, 58)),
      msg("m2", "a", at(26, 0, 1)),
    ]);
    expect(groups.length).toBe(2);
    expect(groups[0].dateKey).not.toBe(groups[1].dateKey);
    expect(groups[1].dateLabel.length).toBeGreaterThan(0);
  });

  test("an empty list has no groups", () => {
    expect(groupChatMessages([])).toEqual([]);
  });
});
