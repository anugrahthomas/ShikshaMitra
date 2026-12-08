import { expect, test } from "vitest";
import {
  REACTION_EMOJIS,
  REACTION_MIN_GAP_MS,
  SUBTITLE_CHUNK_MAX_BYTES,
  canSendReaction,
  fileDownloadCorsHeaders,
  isAllowedReaction,
  isMeetingCode,
  isSupportedSubtitlePair,
  isValidAudioChunk,
  isValidBooleanFlag,
  isValidHandRaise,
  resolveMeetingId,
} from "../src/signaling/validation.js";

test("isAllowedReaction accepts exactly the 10 tray emoji", () => {
  expect(REACTION_EMOJIS.length).toBe(10);
  for (const emoji of REACTION_EMOJIS) {
    expect(isAllowedReaction(emoji)).toBe(true);
  }
});

test("isAllowedReaction rejects anything else", () => {
  const bad: unknown[] = ["", "hello", "👍🏽", "❤️", 42, null, undefined, {}, ["👍"]];
  for (const value of bad) {
    expect(isAllowedReaction(value)).toBe(false);
  }
});

test("canSendReaction enforces the 500ms gap", () => {
  expect(REACTION_MIN_GAP_MS).toBe(500);
  expect(canSendReaction(undefined, 1000)).toBe(true);
  expect(canSendReaction(1000, 1000)).toBe(false);
  expect(canSendReaction(1000, 1499)).toBe(false);
  expect(canSendReaction(1000, 1500)).toBe(true);
  expect(canSendReaction(1000, 2000)).toBe(true);
});

test("isValidHandRaise accepts only booleans", () => {
  expect(isValidHandRaise(true)).toBe(true);
  expect(isValidHandRaise(false)).toBe(true);
  const bad: unknown[] = ["true", 1, 0, null, undefined, {}];
  for (const value of bad) {
    expect(isValidHandRaise(value)).toBe(false);
  }
});

test("isValidAudioChunk accepts a non-empty Buffer up to 1 MB", () => {
  expect(SUBTITLE_CHUNK_MAX_BYTES).toBe(1_000_000);
  expect(isValidAudioChunk(Buffer.alloc(1))).toBe(true);
  expect(isValidAudioChunk(Buffer.alloc(1_000_000))).toBe(true);
});

test("isValidAudioChunk rejects empty, oversized, and non-Buffer values", () => {
  expect(isValidAudioChunk(Buffer.alloc(0))).toBe(false);
  expect(isValidAudioChunk(Buffer.alloc(1_000_001))).toBe(false);
  const bad: unknown[] = ["audio", 42, null, undefined, {}, new Uint8Array(10)];
  for (const value of bad) {
    expect(isValidAudioChunk(value)).toBe(false);
  }
});

test("isSupportedSubtitlePair allows en->hi and hi->en", () => {
  expect(isSupportedSubtitlePair("en", "hi")).toBe(true);
  expect(isSupportedSubtitlePair("hi", "en")).toBe(true);
  expect(isSupportedSubtitlePair("en", "en")).toBe(false);
  expect(isSupportedSubtitlePair("hi", "hi")).toBe(false);
  expect(isSupportedSubtitlePair("en", "fr")).toBe(false);
  expect(isSupportedSubtitlePair("fr", "en")).toBe(false);
  expect(isSupportedSubtitlePair("pa", "en")).toBe(false);
  expect(isSupportedSubtitlePair(undefined, "hi")).toBe(false);
});

test("isValidBooleanFlag accepts only booleans", () => {
  expect(isValidBooleanFlag(true)).toBe(true);
  expect(isValidBooleanFlag(false)).toBe(true);
  const bad: unknown[] = ["true", 1, 0, null, undefined, {}];
  for (const value of bad) {
    expect(isValidBooleanFlag(value)).toBe(false);
  }
});

test("isMeetingCode accepts a 10-char code from the meeting alphabet", () => {
  expect(isMeetingCode("Ab3dEf7hJk")).toBe(true);
  expect(isMeetingCode("abcdefghij")).toBe(true);
  expect(isMeetingCode("23456789AB")).toBe(true);
});

test("isMeetingCode rejects a 6-char ad-hoc room code", () => {
  expect(isMeetingCode("ABC123")).toBe(false);
  expect(isMeetingCode("abc123")).toBe(false);
});

test("isMeetingCode rejects the wrong alphabet and the wrong length", () => {
  // Ambiguous lookalikes are not in the alphabet: 0, O, 1, l.
  expect(isMeetingCode("Ab3dEf7hJ0")).toBe(false);
  expect(isMeetingCode("Ab3dEf7hJO")).toBe(false);
  expect(isMeetingCode("Ab3dEf7hJ1")).toBe(false);
  expect(isMeetingCode("Ab3dEf7hJl")).toBe(false);
  expect(isMeetingCode("Ab3dEf7hJ!")).toBe(false);
  expect(isMeetingCode("Ab3dEf7hJ-")).toBe(false);
  expect(isMeetingCode("Ab3dEf7hJ")).toBe(false);
  expect(isMeetingCode("Ab3dEf7hJk2")).toBe(false);
  expect(isMeetingCode("")).toBe(false);
});

test("isMeetingCode rejects non-strings", () => {
  const bad: unknown[] = [42, null, undefined, {}, ["Ab3dEf7hJk"]];
  for (const value of bad) {
    expect(isMeetingCode(value)).toBe(false);
  }
});

test("resolveMeetingId prefers the supplied meetingId", () => {
  expect(resolveMeetingId("Ab3dEf7hJk", "Ab3dEf7hJk")).toBe("Ab3dEf7hJk");
  expect(resolveMeetingId("  Ab3dEf7hJk  ", "Ab3dEf7hJk")).toBe("Ab3dEf7hJk");
});

test("resolveMeetingId falls back to the room id when it looks like a meeting code", () => {
  expect(resolveMeetingId(undefined, "Ab3dEf7hJk")).toBe("Ab3dEf7hJk");
  expect(resolveMeetingId("", "Ab3dEf7hJk")).toBe("Ab3dEf7hJk");
  expect(resolveMeetingId("   ", "Ab3dEf7hJk")).toBe("Ab3dEf7hJk");
  expect(resolveMeetingId(null, "Ab3dEf7hJk")).toBe("Ab3dEf7hJk");
});

test("resolveMeetingId is undefined for an ad-hoc room with no meetingId", () => {
  expect(resolveMeetingId(undefined, "ABC123")).toBe(undefined);
  expect(resolveMeetingId("", "my-room")).toBe(undefined);
  expect(resolveMeetingId(undefined, "")).toBe(undefined);
});

test("fileDownloadCorsHeaders echoes the configured frontend origin", () => {
  expect(fileDownloadCorsHeaders("https://localhost:5173")).toEqual({
    "Access-Control-Allow-Origin": "https://localhost:5173",
  });
});

test("fileDownloadCorsHeaders sets no header for an empty origin", () => {
  expect(fileDownloadCorsHeaders("")).toEqual({});
  expect(fileDownloadCorsHeaders("   ")).toEqual({});
  expect(fileDownloadCorsHeaders(undefined as unknown as string)).toEqual({});
});
