import { afterEach, describe, expect, test, vi } from "vitest";

// The media config throws unless JWT_SECRET is at least 32 chars.
// Set a test-only secret before the module (and its config) loads,
// as in auth-service tests/tokens.test.ts. dotenv will not override
// a variable that is already set.
process.env.JWT_SECRET = "test-secret-that-is-long-enough-1234";

const { MAX_SYNTHESIS_TEXT_CHARS, roomWantsTranslatedAudio, synthesizeSpeech } =
  await import("../src/signaling/subtitles.js");

test("roomWantsTranslatedAudio is true when any peer wants clips", () => {
  const wants = new Map([
    ["peer-1", false],
    ["peer-2", true],
  ]);
  expect(roomWantsTranslatedAudio(["peer-1", "peer-2"], wants)).toBe(true);
});

test("roomWantsTranslatedAudio is false when nobody wants clips", () => {
  const wants = new Map([
    ["peer-1", false],
    ["peer-2", false],
  ]);
  expect(roomWantsTranslatedAudio(["peer-1", "peer-2"], wants)).toBe(false);
  expect(roomWantsTranslatedAudio(["peer-1", "peer-2"], new Map())).toBe(false);
});

test("roomWantsTranslatedAudio ignores sockets outside the room", () => {
  const wants = new Map([["peer-9", true]]);
  expect(roomWantsTranslatedAudio(["peer-1"], wants)).toBe(false);
});

test("roomWantsTranslatedAudio is false for an empty room", () => {
  expect(roomWantsTranslatedAudio([], new Map([["peer-1", true]]))).toBe(false);
});

describe("synthesizeSpeech", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("truncates text over 1000 chars before calling /synthesize", async () => {
    let sentBody = "";
    vi.stubGlobal(
      "fetch",
      async (_url: unknown, init?: { body?: string }) => {
        sentBody = init?.body ?? "";
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(3) };
      },
    );
    expect(MAX_SYNTHESIS_TEXT_CHARS).toBe(1000);
    const clip = await synthesizeSpeech("a".repeat(1500), "hi");
    expect(clip.length).toBe(3);
    const parsed = JSON.parse(sentBody) as { text: string; target_lang: string };
    expect(parsed.text).toHaveLength(1000);
    expect(parsed.target_lang).toBe("hi");
  });

  test("text within the limit is sent unchanged", async () => {
    let sentBody = "";
    vi.stubGlobal(
      "fetch",
      async (_url: unknown, init?: { body?: string }) => {
        sentBody = init?.body ?? "";
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(3) };
      },
    );
    await synthesizeSpeech("hello", "en");
    const parsed = JSON.parse(sentBody) as { text: string; target_lang: string };
    expect(parsed.text).toBe("hello");
    expect(parsed.target_lang).toBe("en");
  });
});
