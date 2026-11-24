import { expect, test } from "vitest";
import { roomWantsTranslatedAudio } from "../src/signaling/subtitles.js";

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
