import { describe, expect, test } from "vitest";
import {
  validateWhiteboardBoardSnapshot,
  whiteboardAllPagesFileName,
  whiteboardExportFileName,
} from "../src/call/boardExport.ts";

describe("whiteboardExportFileName", () => {
  test("slugifies the page name", () => {
    expect(whiteboardExportFileName("Page 1", 0, "png")).toBe("whiteboard-page-1.png");
  });

  test("honours the pdf extension", () => {
    expect(whiteboardExportFileName("My Notes!", 2, "pdf")).toBe("whiteboard-my-notes.pdf");
  });

  test("an empty name falls back to the 1-based page number", () => {
    expect(whiteboardExportFileName("", 1, "png")).toBe("whiteboard-page-2.png");
    expect(whiteboardExportFileName("   ", 4, "png")).toBe("whiteboard-page-5.png");
  });

  test("collapses punctuation and whitespace into single dashes", () => {
    expect(whiteboardExportFileName("  Q&A — Week 3  ", 0, "pdf")).toBe(
      "whiteboard-q-a-week-3.pdf",
    );
  });

  test("keeps digits in the slug", () => {
    expect(whiteboardExportFileName("Class 10A", 0, "png")).toBe("whiteboard-class-10a.png");
  });
});

describe("whiteboardAllPagesFileName", () => {
  test("is one fixed name for the whole board", () => {
    expect(whiteboardAllPagesFileName()).toBe("whiteboard-all-pages.pdf");
  });
});

describe("validateWhiteboardBoardSnapshot", () => {
  test("passes a well-shaped snapshot through", () => {
    const snapshot = [
      { id: "p1", name: "Page 1", elements: [] },
      { id: "p2", name: "Page 2", elements: [] },
    ];
    expect(validateWhiteboardBoardSnapshot(snapshot)).toEqual(snapshot);
  });

  test("an empty board is valid (nothing to export)", () => {
    expect(validateWhiteboardBoardSnapshot([])).toEqual([]);
  });

  test("rejects a snapshot that is not a list", () => {
    expect(() => validateWhiteboardBoardSnapshot(null)).toThrow("no pages list");
    expect(() => validateWhiteboardBoardSnapshot({})).toThrow("no pages list");
  });

  test("rejects a page without an id", () => {
    expect(() =>
      validateWhiteboardBoardSnapshot([{ name: "Page 1", elements: [] }]),
    ).toThrow("without an id");
  });

  test("rejects a page without a name", () => {
    expect(() => validateWhiteboardBoardSnapshot([{ id: "p1", elements: [] }])).toThrow(
      "without a name",
    );
  });

  test("rejects a page whose elements are not a list", () => {
    expect(() =>
      validateWhiteboardBoardSnapshot([{ id: "p1", name: "Page 1", elements: null }]),
    ).toThrow("no elements list");
  });
});
