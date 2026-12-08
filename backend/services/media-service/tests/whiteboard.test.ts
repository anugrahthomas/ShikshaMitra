import { describe, expect, test } from "vitest";
import {
  WHITEBOARD_COLORS,
  WHITEBOARD_MAX_STROKES,
  appendWhiteboardStroke,
  isValidWhiteboardColor,
  isValidWhiteboardPoint,
  isValidWhiteboardStrokeInput,
  isValidWhiteboardStrokePoints,
  isValidWhiteboardWidth,
  type WhiteboardStroke,
} from "../src/signaling/validation.ts";

function stroke(id: string): WhiteboardStroke {
  return {
    id,
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.3, y: 0.4 },
    ],
    color: "#000000",
    width: 3,
    by: { socketId: "peer-1", name: "Ana" },
    at: 1000,
  };
}

describe("isValidWhiteboardPoint", () => {
  test("accepts normalised 0-1 coordinates, edges included", () => {
    expect(isValidWhiteboardPoint({ x: 0, y: 0 })).toBe(true);
    expect(isValidWhiteboardPoint({ x: 1, y: 1 })).toBe(true);
    expect(isValidWhiteboardPoint({ x: 0.5, y: 0.25 })).toBe(true);
  });

  test("rejects out-of-range, non-numeric and missing coordinates", () => {
    expect(isValidWhiteboardPoint({ x: -0.1, y: 0.5 })).toBe(false);
    expect(isValidWhiteboardPoint({ x: 0.5, y: 1.01 })).toBe(false);
    expect(isValidWhiteboardPoint({ x: "0.5", y: 0.5 })).toBe(false);
    expect(isValidWhiteboardPoint({ x: 0.5 })).toBe(false);
    expect(isValidWhiteboardPoint({ x: Number.NaN, y: 0.5 })).toBe(false);
    expect(isValidWhiteboardPoint(null)).toBe(false);
    expect(isValidWhiteboardPoint("0.5,0.5")).toBe(false);
  });
});

describe("isValidWhiteboardStrokePoints", () => {
  test("needs 2-500 valid points", () => {
    expect(isValidWhiteboardStrokePoints([{ x: 0, y: 0 }, { x: 1, y: 1 }])).toBe(true);
    expect(isValidWhiteboardStrokePoints([{ x: 0, y: 0 }])).toBe(false);
    expect(isValidWhiteboardStrokePoints([])).toBe(false);
    expect(isValidWhiteboardStrokePoints("not an array")).toBe(false);
    expect(
      isValidWhiteboardStrokePoints([{ x: 0, y: 0 }, { x: 2, y: 0 }]),
    ).toBe(false);
  });

  test("rejects more than 500 points", () => {
    const points = Array.from({ length: 501 }, () => ({ x: 0.5, y: 0.5 }));
    expect(isValidWhiteboardStrokePoints(points)).toBe(false);
    const ok = Array.from({ length: 500 }, () => ({ x: 0.5, y: 0.5 }));
    expect(isValidWhiteboardStrokePoints(ok)).toBe(true);
  });
});

describe("isValidWhiteboardColor", () => {
  test("accepts exactly the six allowlisted colours", () => {
    expect(WHITEBOARD_COLORS.length).toBe(6);
    for (const color of WHITEBOARD_COLORS) {
      expect(isValidWhiteboardColor(color)).toBe(true);
    }
  });

  test("rejects other hex values, colour names and non-strings", () => {
    expect(isValidWhiteboardColor("#ff0000")).toBe(false);
    expect(isValidWhiteboardColor("red")).toBe(false);
    expect(isValidWhiteboardColor("#000")).toBe(false);
    expect(isValidWhiteboardColor("")).toBe(false);
    expect(isValidWhiteboardColor(undefined)).toBe(false);
    expect(isValidWhiteboardColor(0)).toBe(false);
  });
});

describe("isValidWhiteboardWidth", () => {
  test("accepts 1-20", () => {
    expect(isValidWhiteboardWidth(1)).toBe(true);
    expect(isValidWhiteboardWidth(20)).toBe(true);
    expect(isValidWhiteboardWidth(7.5)).toBe(true);
  });

  test("rejects out-of-range and non-numeric widths", () => {
    expect(isValidWhiteboardWidth(0)).toBe(false);
    expect(isValidWhiteboardWidth(21)).toBe(false);
    expect(isValidWhiteboardWidth(-1)).toBe(false);
    expect(isValidWhiteboardWidth("5")).toBe(false);
    expect(isValidWhiteboardWidth(Number.NaN)).toBe(false);
    expect(isValidWhiteboardWidth(undefined)).toBe(false);
  });
});

describe("isValidWhiteboardStrokeInput", () => {
  test("accepts a well-formed stroke payload", () => {
    expect(
      isValidWhiteboardStrokeInput({
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.3, y: 0.4 },
        ],
        color: "#1971c2",
        width: 5,
      }),
    ).toBe(true);
  });

  test("rejects a payload with any bad field", () => {
    expect(
      isValidWhiteboardStrokeInput({
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.3, y: 0.4 },
        ],
        color: "#ff0000",
        width: 5,
      }),
    ).toBe(false);
    expect(
      isValidWhiteboardStrokeInput({
        points: [{ x: 0.1, y: 0.2 }],
        color: "#1971c2",
        width: 5,
      }),
    ).toBe(false);
    expect(
      isValidWhiteboardStrokeInput({
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.3, y: 0.4 },
        ],
        color: "#1971c2",
      }),
    ).toBe(false);
    expect(isValidWhiteboardStrokeInput(null)).toBe(false);
    expect(isValidWhiteboardStrokeInput("stroke")).toBe(false);
  });
});

describe("appendWhiteboardStroke", () => {
  test("appends to a short list", () => {
    const out = appendWhiteboardStroke([stroke("s0")], stroke("s1"));
    expect(out.map((s) => s.id)).toEqual(["s0", "s1"]);
  });

  test("caps at 500, dropping the oldest", () => {
    let strokes: WhiteboardStroke[] = [];
    for (let i = 0; i < WHITEBOARD_MAX_STROKES; i++) {
      strokes = appendWhiteboardStroke(strokes, stroke("s" + i));
    }
    expect(strokes.length).toBe(500);
    const out = appendWhiteboardStroke(strokes, stroke("s500"));
    expect(out.length).toBe(500);
    expect(out.at(0)?.id).toBe("s1");
    expect(out.at(-1)?.id).toBe("s500");
  });

  test("does not mutate the input list", () => {
    const before = [stroke("s0")];
    appendWhiteboardStroke(before, stroke("s1"));
    expect(before.length).toBe(1);
  });
});
