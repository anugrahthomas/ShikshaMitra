import { describe, expect, test } from "vitest";
import {
  STICKY_COLORS,
  arrowHeadPoints,
  clampTextSize,
  fitImageIntoBoard,
  isStickyColor,
  wrapText,
} from "../src/call/boardGeometry.ts";

/** Width in pixels when every character is 10px wide. */
function charMeasure(line: string): number {
  return line.length * 10;
}

describe("fitImageIntoBoard", () => {
  test("a wide image caps at 80% of the board width", () => {
    const rect = fitImageIntoBoard(1920, 1080);
    expect(rect?.w).toBeCloseTo(0.8);
    expect(rect?.h).toBeCloseTo(0.8);
    expect(rect?.x).toBeCloseTo(0.1);
    expect(rect?.y).toBeCloseTo(0.1);
  });

  test("a tall image caps at 80% of the board height", () => {
    const rect = fitImageIntoBoard(540, 1080);
    expect(rect?.w).toBeCloseTo(0.225);
    expect(rect?.h).toBeCloseTo(0.8);
    expect(rect?.x).toBeCloseTo(0.3875);
    expect(rect?.y).toBeCloseTo(0.1);
  });

  test("a small image is centred, never upscaled", () => {
    const rect = fitImageIntoBoard(100, 50);
    expect(rect?.w).toBeCloseTo(100 / 960);
    expect(rect?.h).toBeCloseTo(50 / 540);
    expect(rect?.x).toBeCloseTo((1 - 100 / 960) / 2);
    expect(rect?.y).toBeCloseTo((1 - 50 / 540) / 2);
  });

  test("a square image fits both caps", () => {
    const rect = fitImageIntoBoard(1000, 1000);
    expect(rect?.w).toBeCloseTo(0.45);
    expect(rect?.h).toBeCloseTo(0.8);
    expect(rect?.x).toBeCloseTo(0.275);
    expect(rect?.y).toBeCloseTo(0.1);
  });

  test("an unusable size returns null", () => {
    expect(fitImageIntoBoard(0, 100)).toBeNull();
    expect(fitImageIntoBoard(100, -5)).toBeNull();
    expect(fitImageIntoBoard(Number.NaN, 100)).toBeNull();
  });
});

describe("arrowHeadPoints", () => {
  test("a horizontal arrow points right", () => {
    const head = arrowHeadPoints(0, 0.5, 1, 0.5);
    expect(head?.tip).toEqual({ x: 1, y: 0.5 });
    expect(head?.left.x).toBeCloseTo(944 / 960);
    expect(head?.right.x).toBeCloseTo(944 / 960);
    expect(head?.left.y).toBeCloseTo(276 / 540);
    expect(head?.right.y).toBeCloseTo(264 / 540);
  });

  test("a vertical arrow points down", () => {
    const head = arrowHeadPoints(0.5, 0, 0.5, 1);
    expect(head?.tip).toEqual({ x: 0.5, y: 1 });
    expect(head?.left.x).toBeCloseTo(474 / 960);
    expect(head?.right.x).toBeCloseTo(486 / 960);
    expect(head?.left.y).toBeCloseTo(524 / 540);
    expect(head?.right.y).toBeCloseTo(524 / 540);
  });

  test("a zero-length arrow has no head", () => {
    expect(arrowHeadPoints(0.5, 0.5, 0.5, 0.5)).toBeNull();
  });
});

describe("clampTextSize", () => {
  test("clamps into the server's 10-96 range", () => {
    expect(clampTextSize(5)).toBe(10);
    expect(clampTextSize(100)).toBe(96);
    expect(clampTextSize(24)).toBe(24);
    expect(clampTextSize(Number.NaN)).toBe(16);
  });
});

describe("wrapText", () => {
  test("wraps words at the width", () => {
    expect(wrapText("hello world", charMeasure, 60)).toEqual(["hello", "world"]);
    expect(wrapText("hello world", charMeasure, 110)).toEqual(["hello world"]);
  });

  test("hard-splits one word wider than the line", () => {
    expect(wrapText("abcdefghij", charMeasure, 30)).toEqual(["abc", "def", "ghi", "j"]);
  });

  test("keeps explicit line breaks", () => {
    expect(wrapText("one\ntwo three", charMeasure, 100)).toEqual(["one", "two three"]);
  });

  test("empty text wraps to nothing", () => {
    expect(wrapText("", charMeasure, 100)).toEqual([]);
  });
});

describe("sticky palette", () => {
  test("is exactly the four server palette colours", () => {
    expect([...STICKY_COLORS]).toEqual(["#fff3bf", "#ffd6e8", "#d3f9d8", "#d0ebff"]);
  });

  test("accepts palette colours and rejects stroke colours", () => {
    expect(isStickyColor("#fff3bf")).toBe(true);
    expect(isStickyColor("#d0ebff")).toBe(true);
    expect(isStickyColor("#000000")).toBe(false);
    expect(isStickyColor("#e03131")).toBe(false);
  });
});
