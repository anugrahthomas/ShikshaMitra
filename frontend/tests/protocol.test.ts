import { expect, test } from "vitest";
import { REACTION_EMOJIS, SUBTITLE_PAIRS } from "../src/call/protocol.ts";

test("REACTION_EMOJIS is exactly the 10 emoji the server allowlists", () => {
  // Must stay identical to REACTION_EMOJIS in
  // backend/services/media-service/src/signaling/validation.ts.
  expect([...REACTION_EMOJIS]).toEqual([
    "👍", "👎", "👏", "😂", "🥲", "😭", "🥳", "🥰", "😡", "☠️",
  ]);
});

test("SUBTITLE_PAIRS is exactly English and Hindi, both directions", () => {
  // Must stay identical to isSupportedSubtitlePair in
  // backend/services/media-service/src/signaling/validation.ts.
  expect([...SUBTITLE_PAIRS]).toEqual([
    { source: "en", target: "hi", sourceName: "English", targetName: "Hindi" },
    { source: "hi", target: "en", sourceName: "Hindi", targetName: "English" },
  ]);
});
