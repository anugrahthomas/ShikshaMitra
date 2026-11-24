import { expect, test } from "vitest";
import {
  REACTION_EMOJIS,
  REACTION_MIN_GAP_MS,
  SUBTITLE_CHUNK_MAX_BYTES,
  canSendReaction,
  isAllowedReaction,
  isSupportedSubtitlePair,
  isValidAudioChunk,
  isValidBooleanFlag,
  isValidHandRaise,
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
