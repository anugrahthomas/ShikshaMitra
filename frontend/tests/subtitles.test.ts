import { expect, test } from "vitest";
import { rmsLevel, SUBTITLE_SILENCE_RMS } from "../src/call/subtitles.ts";

test("rmsLevel is 0 for flat silence", () => {
  expect(rmsLevel(new Uint8Array([128, 128, 128, 128]))).toBe(0);
});

test("rmsLevel is near 1 for full-scale alternating samples", () => {
  expect(rmsLevel(new Uint8Array([0, 255, 0, 255])) > 0.99).toBeTruthy();
});

test("rmsLevel is 0 for an empty buffer", () => {
  expect(rmsLevel(new Uint8Array([]))).toBe(0);
});

test("rmsLevel sits below the silence threshold for near-silence", () => {
  // +/-1 LSB around the 128 centre: background hiss, not speech.
  expect(rmsLevel(new Uint8Array([127, 129, 127, 129])) < SUBTITLE_SILENCE_RMS).toBeTruthy();
});

test("rmsLevel sits above the silence threshold for speech-level audio", () => {
  expect(rmsLevel(new Uint8Array([64, 192, 64, 192])) > SUBTITLE_SILENCE_RMS).toBeTruthy();
});
