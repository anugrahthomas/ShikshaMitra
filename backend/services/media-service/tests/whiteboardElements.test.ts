import { describe, expect, test } from "vitest";
import { Room } from "../src/mediasoup/room.ts";
import {
  BOARD_FILE_MAX_BYTES,
  WHITEBOARD_MAX_ELEMENTS_PER_PAGE,
  WHITEBOARD_STICKY_COLORS,
  appendWhiteboardElement,
  buildWhiteboardElement,
  defaultWhiteboardPageName,
  distancePointToSegment,
  filterErasableElements,
  findWhiteboardElement,
  isAllowedBoardFileMime,
  isBoardFileUrl,
  isSafeBoardFileId,
  isValidBoardFileSize,
  isValidWhiteboardPdfPageCount,
  isWhiteboardDrawingAllowed,
  isWhiteboardElementHit,
  normaliseWhiteboardRect,
  parseWhiteboardElementInput,
  removeWhiteboardElements,
  sanitizeWhiteboardPageName,
  type WhiteboardElement,
  type WhiteboardPage,
  type WhiteboardPoint,
  type WhiteboardStroke,
} from "../src/signaling/validation.ts";

// Whiteboard elements (pages + element types + eraser + undo/redo).
// The socket handlers themselves have no harness (no socket-handler
// tests exist anywhere); their pure cores live in validation.ts and
// on Room, and are tested here.

const BOARD_PDF_URL = "/api/media/board-files/123e4567-e89b-12d3-a456-426614174000.pdf";
const BOARD_PNG_URL = "/api/media/board-files/123e4567-e89b-12d3-a456-426614174000.png";

function strokeEl(id: string, socketId = "s1"): WhiteboardElement {
  return {
    id,
    pageId: "p1",
    type: "stroke",
    points: [
      { x: 0.1, y: 0.1 },
      { x: 0.5, y: 0.1 },
    ],
    color: "#000000",
    width: 3,
    tool: "pen",
    by: { socketId, name: socketId === "s1" ? "Ana" : "Ben" },
    at: 1000,
  };
}

function shapeEl(id: string, socketId = "s1"): WhiteboardElement {
  return {
    id,
    pageId: "p1",
    type: "shape",
    shape: "rect",
    x: 0.2,
    y: 0.2,
    w: 0.3,
    h: 0.2,
    color: "#1971c2",
    width: 2,
    by: { socketId, name: socketId === "s1" ? "Ana" : "Ben" },
    at: 1000,
  };
}

function lineEl(id: string, socketId = "s1"): WhiteboardElement {
  return {
    id,
    pageId: "p1",
    type: "line",
    x1: 0.1,
    y1: 0.1,
    x2: 0.5,
    y2: 0.5,
    color: "#000000",
    width: 2,
    by: { socketId, name: socketId === "s1" ? "Ana" : "Ben" },
    at: 1000,
  };
}

function textEl(id: string, socketId = "s1"): WhiteboardElement {
  return {
    id,
    pageId: "p1",
    type: "text",
    x: 0.3,
    y: 0.3,
    text: "hello",
    color: "#1971c2",
    size: 16,
    by: { socketId, name: socketId === "s1" ? "Ana" : "Ben" },
    at: 1000,
  };
}

function pdfEl(id: string, page: number, socketId = "s1"): WhiteboardElement {
  return {
    id,
    pageId: "p1",
    type: "pdf",
    url: BOARD_PDF_URL,
    page,
    by: { socketId, name: socketId === "s1" ? "Ana" : "Ben" },
    at: 1000,
  };
}

/**
 * A Room without a mediasoup Router: Room.create needs a worker, and
 * the whiteboard methods touch no media state, so the tests seed the
 * whiteboard fields directly on a bare instance. EVERY new field a
 * Room whiteboard method reads is seeded here: pages, current page
 * id, drawing flag, and both undo/redo stacks. (An unseeded bare
 * instance is covered separately: ensureWhiteboardState fills the
 * gaps, so a future caller that forgets a field does not crash.)
 */
function bareRoom(): Room {
  const room = Object.create(Room.prototype) as Room;
  const fields = room as unknown as Record<string, unknown>;
  fields.id = "room1";
  fields.whiteboardPages = [{ id: "p1", name: "Page 1", elements: [] }] as WhiteboardPage[];
  fields.whiteboardCurrentPageId = "p1";
  fields.whiteboardDrawingEnabled = true;
  fields.whiteboardUndoStacks = new Map<string, unknown[]>();
  fields.whiteboardRedoStacks = new Map<string, unknown[]>();
  return room;
}

describe("parseWhiteboardElementInput", () => {
  test("accepts a pen stroke, defaulting tool to pen", () => {
    const parsed = parseWhiteboardElementInput({
      type: "stroke",
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.4 },
      ],
      color: "#1971c2",
      width: 5,
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.input.type).toBe("stroke");
      if (parsed.input.type === "stroke") expect(parsed.input.tool).toBe("pen");
    }
  });

  test("accepts a marker stroke", () => {
    const parsed = parseWhiteboardElementInput({
      type: "stroke",
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.4 },
      ],
      color: "#e03131",
      width: 12,
      tool: "marker",
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.input.type === "stroke") expect(parsed.input.tool).toBe("marker");
  });

  test("rejects a stroke with any bad field", () => {
    const base = {
      type: "stroke",
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.4 },
      ],
      color: "#1971c2",
      width: 5,
    };
    expect(parseWhiteboardElementInput({ ...base, color: "#ff0000" }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, points: [{ x: 0.1, y: 0.2 }] }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, width: 21 }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, tool: "brush" }).ok).toBe(false);
    expect(parseWhiteboardElementInput(null).ok).toBe(false);
  });

  test("accepts a shape and normalises negative spans", () => {
    const parsed = parseWhiteboardElementInput({
      type: "shape",
      shape: "ellipse",
      x: 0.5,
      y: 0.5,
      w: -0.2,
      h: -0.1,
      color: "#000000",
      width: 3,
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.input.type === "shape") {
      expect(parsed.input.x).toBe(0.3);
      expect(parsed.input.y).toBe(0.4);
      expect(parsed.input.w).toBe(0.2);
      expect(parsed.input.h).toBe(0.1);
    }
  });

  test("rejects a shape with a bad shape, coord, span, colour or width", () => {
    const base = {
      type: "shape",
      shape: "rect",
      x: 0.2,
      y: 0.2,
      w: 0.3,
      h: 0.2,
      color: "#000000",
      width: 2,
    };
    expect(parseWhiteboardElementInput({ ...base, shape: "circle" }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, x: 1.5 }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, w: 0 }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, w: 2 }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, color: "red" }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, width: 0 }).ok).toBe(false);
  });

  test("accepts lines and arrows; rejects out-of-range endpoints", () => {
    const line = { type: "line", x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5, color: "#000000", width: 2 };
    expect(parseWhiteboardElementInput(line).ok).toBe(true);
    expect(parseWhiteboardElementInput({ ...line, type: "arrow" }).ok).toBe(true);
    expect(parseWhiteboardElementInput({ ...line, x2: -0.1 }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...line, color: "#00ff00" }).ok).toBe(false);
  });

  test("accepts text and trims it; rejects empty, over-long, bad size or colour", () => {
    const parsed = parseWhiteboardElementInput({
      type: "text",
      x: 0.3,
      y: 0.3,
      text: "  hello  ",
      color: "#1971c2",
      size: 16,
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.input.type === "text") expect(parsed.input.text).toBe("hello");
    const base = { type: "text", x: 0.3, y: 0.3, text: "hi", color: "#1971c2", size: 16 };
    expect(parseWhiteboardElementInput({ ...base, text: "   " }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, text: "a".repeat(501) }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, text: "a".repeat(500) }).ok).toBe(true);
    expect(parseWhiteboardElementInput({ ...base, size: 9 }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, size: 97 }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, color: "#ff0000" }).ok).toBe(false);
  });

  test("accepts stickies in the four sticky colours only", () => {
    expect(WHITEBOARD_STICKY_COLORS.length).toBe(4);
    for (const color of WHITEBOARD_STICKY_COLORS) {
      const parsed = parseWhiteboardElementInput({
        type: "sticky",
        x: 0.3,
        y: 0.3,
        text: "note",
        color,
      });
      expect(parsed.ok, color).toBe(true);
    }
    const base = { type: "sticky", x: 0.3, y: 0.3, text: "note", color: "#fff3bf" };
    expect(parseWhiteboardElementInput({ ...base, color: "#000000" }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, text: "a".repeat(201) }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, text: "a".repeat(200) }).ok).toBe(true);
  });

  test("accepts an image with a board-file url; rejects other urls", () => {
    const parsed = parseWhiteboardElementInput({
      type: "image",
      x: 0.2,
      y: 0.2,
      w: 0.3,
      h: 0.2,
      url: BOARD_PNG_URL,
      name: "  photo.png  ",
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.input.type === "image") {
      expect(parsed.input.url).toBe(BOARD_PNG_URL);
      expect(parsed.input.name).toBe("photo.png");
    }
    const base = { type: "image", x: 0.2, y: 0.2, w: 0.3, h: 0.2, url: BOARD_PNG_URL };
    expect(
      parseWhiteboardElementInput({ ...base, url: "https://example.com/x.png" }).ok,
    ).toBe(false);
    expect(
      parseWhiteboardElementInput({
        ...base,
        url: "/api/media/chat-files/123e4567-e89b-12d3-a456-426614174000.png",
      }).ok,
    ).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, w: 0 }).ok).toBe(false);
    expect(parseWhiteboardElementInput({ ...base, url: BOARD_PDF_URL }).ok).toBe(true);
  });

  test("rejects a pdf payload and unknown types", () => {
    expect(
      parseWhiteboardElementInput({ type: "pdf", url: BOARD_PDF_URL, page: 1 }).ok,
    ).toBe(false);
    expect(parseWhiteboardElementInput({ type: "freehand" }).ok).toBe(false);
    expect(parseWhiteboardElementInput({}).ok).toBe(false);
    expect(parseWhiteboardElementInput("stroke").ok).toBe(false);
  });

  test("buildWhiteboardElement assigns the server fields", () => {
    const parsed = parseWhiteboardElementInput({
      type: "line",
      x1: 0.1,
      y1: 0.1,
      x2: 0.5,
      y2: 0.5,
      color: "#000000",
      width: 2,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const element = buildWhiteboardElement(parsed.input, "e1", "p9", { socketId: "s1", name: "Ana" }, 1234);
    expect(element.id).toBe("e1");
    expect(element.pageId).toBe("p9");
    expect(element.by).toEqual({ socketId: "s1", name: "Ana" });
    expect(element.at).toBe(1234);
    expect(element.type).toBe("line");
  });
});

describe("board file validators", () => {
  test("allows images and pdf only", () => {
    for (const mime of ["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf"]) {
      expect(isAllowedBoardFileMime(mime), mime).toBe(true);
    }
    for (const mime of ["text/plain", "application/zip", "audio/mpeg", "video/mp4", "text/html", ""]) {
      expect(isAllowedBoardFileMime(mime), mime).toBe(false);
    }
    expect(isAllowedBoardFileMime(undefined)).toBe(false);
  });

  test("size 1 byte through 10 MB is valid", () => {
    expect(BOARD_FILE_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(isValidBoardFileSize(1)).toBe(true);
    expect(isValidBoardFileSize(BOARD_FILE_MAX_BYTES)).toBe(true);
    expect(isValidBoardFileSize(0)).toBe(false);
    expect(isValidBoardFileSize(BOARD_FILE_MAX_BYTES + 1)).toBe(false);
    expect(isValidBoardFileSize("100")).toBe(false);
  });

  test("accepts a uuid plus extension; rejects traversal and odd shapes", () => {
    expect(isSafeBoardFileId("123e4567-e89b-12d3-a456-426614174000.png")).toBe(true);
    expect(isSafeBoardFileId("123e4567-e89b-12d3-a456-426614174000.pdf")).toBe(true);
    expect(isSafeBoardFileId("../etc/passwd")).toBe(false);
    expect(isSafeBoardFileId("123e4567-e89b-12d3-a456-426614174000")).toBe(false);
    expect(isSafeBoardFileId("123e4567-e89b-12d3-a456-426614174000.PNG")).toBe(false);
    expect(isSafeBoardFileId("")).toBe(false);
    expect(isSafeBoardFileId(undefined)).toBe(false);
  });

  test("accepts board-file urls only", () => {
    expect(isBoardFileUrl(BOARD_PNG_URL)).toBe(true);
    expect(isBoardFileUrl(BOARD_PDF_URL)).toBe(true);
    expect(isBoardFileUrl("https://example.com/x.png")).toBe(false);
    expect(
      isBoardFileUrl("/api/media/chat-files/123e4567-e89b-12d3-a456-426614174000.png"),
    ).toBe(false);
    expect(isBoardFileUrl("/api/media/board-files/../etc/passwd")).toBe(false);
    expect(isBoardFileUrl("/api/media/board-files/")).toBe(false);
    expect(isBoardFileUrl(undefined)).toBe(false);
  });

  test("a PDF import takes 1-50 pages", () => {
    expect(isValidWhiteboardPdfPageCount(1)).toBe(true);
    expect(isValidWhiteboardPdfPageCount(50)).toBe(true);
    expect(isValidWhiteboardPdfPageCount(0)).toBe(false);
    expect(isValidWhiteboardPdfPageCount(51)).toBe(false);
    expect(isValidWhiteboardPdfPageCount(1.5)).toBe(false);
    expect(isValidWhiteboardPdfPageCount("3")).toBe(false);
  });
});

describe("whiteboard eraser hit-testing", () => {
  test("distancePointToSegment measures to the segment, not the line", () => {
    expect(distancePointToSegment(0.5, 0, 0, 0, 1, 0)).toBe(0);
    expect(distancePointToSegment(0.5, 0.3, 0, 0, 1, 0)).toBeCloseTo(0.3);
    expect(distancePointToSegment(2, 0, 0, 0, 1, 0)).toBeCloseTo(1);
    expect(distancePointToSegment(0, 0.5, 0, 0, 0, 1)).toBe(0);
  });

  test("a stroke is hit near a segment and missed far away", () => {
    const stroke = strokeEl("s1");
    expect(isWhiteboardElementHit(stroke, [{ x: 0.3, y: 0.105 }])).toBe(true);
    expect(isWhiteboardElementHit(stroke, [{ x: 0.3, y: 0.2 }])).toBe(false);
    // On the infinite line past the endpoint, but 0.1 from its end.
    expect(isWhiteboardElementHit(stroke, [{ x: 0.6, y: 0.105 }])).toBe(false);
  });

  test("lines and arrows are hit by segment distance", () => {
    const line = lineEl("l1");
    expect(isWhiteboardElementHit(line, [{ x: 0.3, y: 0.31 }])).toBe(true);
    expect(isWhiteboardElementHit(line, [{ x: 0.3, y: 0.5 }])).toBe(false);
    const arrow: WhiteboardElement = {
      id: "a1",
      pageId: "p1",
      type: "arrow",
      x1: 0.1,
      y1: 0.1,
      x2: 0.5,
      y2: 0.5,
      color: "#000000",
      width: 2,
      by: { socketId: "s1", name: "Ana" },
      at: 1000,
    };
    expect(isWhiteboardElementHit(arrow, [{ x: 0.3, y: 0.31 }])).toBe(true);
  });

  test("shapes are hit inside their expanded bbox", () => {
    const shape = shapeEl("sh1");
    expect(isWhiteboardElementHit(shape, [{ x: 0.3, y: 0.3 }])).toBe(true);
    expect(isWhiteboardElementHit(shape, [{ x: 0.19, y: 0.3 }])).toBe(true);
    expect(isWhiteboardElementHit(shape, [{ x: 0.1, y: 0.1 }])).toBe(false);
  });

  test("text, sticky and image are hit by bbox; a pdf background is hit anywhere", () => {
    const text = textEl("t1");
    expect(isWhiteboardElementHit(text, [{ x: 0.4, y: 0.33 }])).toBe(true);
    expect(isWhiteboardElementHit(text, [{ x: 0.7, y: 0.7 }])).toBe(false);
    const pdf = pdfEl("pdf1", 1);
    expect(isWhiteboardElementHit(pdf, [{ x: 0.9, y: 0.9 }])).toBe(true);
    expect(isWhiteboardElementHit(pdf, [{ x: 0.01, y: 0.01 }])).toBe(true);
  });

  test("a student erases only their own elements; a moderator erases anyone's", () => {
    const elements = [strokeEl("s1", "s1"), shapeEl("sh1", "s2")];
    const nearStroke: WhiteboardPoint[] = [{ x: 0.15, y: 0.1 }];
    expect(filterErasableElements(elements, nearStroke, "s1", false)).toEqual(["s1"]);
    expect(filterErasableElements(elements, nearStroke, "s1", true)).toEqual(["s1"]);
    const insideShape: WhiteboardPoint[] = [{ x: 0.3, y: 0.3 }];
    expect(filterErasableElements(elements, insideShape, "s1", false)).toEqual([]);
    expect(filterErasableElements(elements, insideShape, "s1", true)).toEqual(["sh1"]);
    expect(filterErasableElements(elements, insideShape, "s2", false)).toEqual(["sh1"]);
  });
});

describe("whiteboard drawing gate", () => {
  test("moderators draw always; students only when drawing is on", () => {
    for (const role of ["host", "co-host", "teacher"] as const) {
      expect(isWhiteboardDrawingAllowed(role, false)).toBe(true);
      expect(isWhiteboardDrawingAllowed(role, true)).toBe(true);
    }
    expect(isWhiteboardDrawingAllowed("student", true)).toBe(true);
    expect(isWhiteboardDrawingAllowed("student", false)).toBe(false);
  });
});

describe("whiteboard page helpers", () => {
  test("sanitizeWhiteboardPageName trims and falls back", () => {
    expect(sanitizeWhiteboardPageName("  Notes  ", "Page 2")).toBe("Notes");
    expect(sanitizeWhiteboardPageName("", "Page 2")).toBe("Page 2");
    expect(sanitizeWhiteboardPageName("   ", "Page 2")).toBe("Page 2");
    expect(sanitizeWhiteboardPageName("a".repeat(41), "Page 2")).toBe("Page 2");
    expect(sanitizeWhiteboardPageName("a".repeat(40), "Page 2")).toBe("a".repeat(40));
    expect(sanitizeWhiteboardPageName(undefined, "Page 2")).toBe("Page 2");
  });

  test("defaultWhiteboardPageName counts pages", () => {
    expect(defaultWhiteboardPageName(1)).toBe("Page 2");
    expect(defaultWhiteboardPageName(0)).toBe("Page 1");
  });

  test("normaliseWhiteboardRect flips negative spans", () => {
    expect(normaliseWhiteboardRect(0.5, 0.5, -0.2, -0.1)).toEqual({ x: 0.3, y: 0.4, w: 0.2, h: 0.1 });
    expect(normaliseWhiteboardRect(0.2, 0.2, 0.3, 0.2)).toEqual({ x: 0.2, y: 0.2, w: 0.3, h: 0.2 });
  });

  test("appendWhiteboardElement caps at 500, dropping the oldest", () => {
    let elements: WhiteboardElement[] = [];
    for (let i = 0; i < WHITEBOARD_MAX_ELEMENTS_PER_PAGE; i++) {
      elements = appendWhiteboardElement(elements, strokeEl("s" + i));
    }
    expect(elements.length).toBe(500);
    const before = elements;
    const out = appendWhiteboardElement(elements, strokeEl("s500"));
    expect(out.length).toBe(500);
    expect(out[0]?.id).toBe("s1");
    expect(out[499]?.id).toBe("s500");
    expect(before.length).toBe(500);
  });

  test("removeWhiteboardElements reports only the ids present", () => {
    const elements = [strokeEl("e1"), shapeEl("e2"), lineEl("e3")];
    const result = removeWhiteboardElements(elements, ["e2", "gone"]);
    expect(result.removedIds).toEqual(["e2"]);
    expect(result.elements.map((e) => e.id)).toEqual(["e1", "e3"]);
    expect(elements.length).toBe(3);
  });

  test("findWhiteboardElement finds page, element and index", () => {
    const p2: WhiteboardPage = { id: "p2", name: "Page 2", elements: [strokeEl("e3")] };
    const pages: WhiteboardPage[] = [
      { id: "p1", name: "Page 1", elements: [strokeEl("e1"), shapeEl("e2")] },
      p2,
    ];
    const found = findWhiteboardElement(pages, "p1", "e2");
    expect(found?.page.id).toBe("p1");
    expect(found?.element.id).toBe("e2");
    expect(found?.index).toBe(1);
    expect(findWhiteboardElement(pages, "p2", "e1")).toBe(null);
    expect(findWhiteboardElement(pages, "nope", "e1")).toBe(null);
  });
});

describe("Room whiteboard pages and elements", () => {
  test("starts on Page 1 with drawing enabled", () => {
    const room = bareRoom();
    expect(room.getWhiteboardPages()).toEqual([{ id: "p1", name: "Page 1" }]);
    expect(room.getWhiteboardCurrentPageId()).toBe("p1");
    expect(room.getWhiteboardElements()).toEqual([]);
    expect(room.getWhiteboardDrawingEnabled()).toBe(true);
  });

  test("adds and lists elements on the current page", () => {
    const room = bareRoom();
    room.addWhiteboardElement(strokeEl("e1"));
    room.addWhiteboardElement(shapeEl("e2"));
    expect(room.getWhiteboardElements().map((e) => e.id)).toEqual(["e1", "e2"]);
    const copy = room.getWhiteboardElements();
    copy.push(strokeEl("x"));
    expect(room.getWhiteboardElements().length).toBe(2);
    expect(room.getWhiteboardPage("p1")?.elements.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(room.getWhiteboardPage("nope")).toBe(undefined);
  });

  test("add-page and switch-page move the current page", () => {
    const room = bareRoom();
    const p2 = room.addWhiteboardPage("Notes");
    expect(p2.name).toBe("Notes");
    expect(room.getWhiteboardPages().map((p) => p.name)).toEqual(["Page 1", "Notes"]);
    expect(room.getWhiteboardCurrentPageId()).toBe("p1");
    expect(room.switchWhiteboardPage(p2.id)).toBe(true);
    expect(room.getWhiteboardCurrentPageId()).toBe(p2.id);
    expect(room.switchWhiteboardPage("nope")).toBe(false);
    expect(room.getWhiteboardCurrentPageId()).toBe(p2.id);
  });

  test("add-and-select: the sequence the add-page handler performs lands on the new blank page", () => {
    const room = bareRoom();
    const p2 = room.addWhiteboardPage("Page 2");
    // addWhiteboardPage itself does not switch (see the test above);
    // the handler switches right after creating the page, so the
    // room ends on the new page with nothing on it yet.
    expect(room.switchWhiteboardPage(p2.id)).toBe(true);
    expect(room.getWhiteboardCurrentPageId()).toBe(p2.id);
    expect(room.getWhiteboardElements(p2.id)).toEqual([]);
    expect(room.getWhiteboardElements("p1")).toEqual([]);
  });

  test("per-page cap drops the oldest element", () => {
    const room = bareRoom();
    for (let i = 0; i <= WHITEBOARD_MAX_ELEMENTS_PER_PAGE; i++) {
      room.addWhiteboardElement(strokeEl("s" + i));
    }
    const elements = room.getWhiteboardElements();
    expect(elements.length).toBe(500);
    expect(elements[0]?.id).toBe("s1");
    expect(elements[499]?.id).toBe("s500");
  });

  test("clear empties the current page only", () => {
    const room = bareRoom();
    room.addWhiteboardElement(strokeEl("e1"));
    const p2 = room.addWhiteboardPage("Page 2");
    room.switchWhiteboardPage(p2.id);
    // shapeEl hardcodes pageId p1, so the page must be overridden:
    // addWhiteboardElement files by the element's own pageId.
    room.addWhiteboardElement({ ...shapeEl("e2"), pageId: p2.id });
    room.switchWhiteboardPage("p1");
    room.clearWhiteboardPage();
    expect(room.getWhiteboardElements("p1")).toEqual([]);
    expect(room.getWhiteboardElements(p2.id).map((e) => e.id)).toEqual(["e2"]);
  });

  test("removeWhiteboardElements drops by id", () => {
    const room = bareRoom();
    room.addWhiteboardElement(strokeEl("e1"));
    room.addWhiteboardElement(shapeEl("e2"));
    expect(room.removeWhiteboardElements("p1", ["e1", "gone"])).toEqual(["e1"]);
    expect(room.getWhiteboardElements().map((e) => e.id)).toEqual(["e2"]);
    expect(room.removeWhiteboardElements("nope", ["e2"])).toEqual([]);
  });

  test("undo removes the most recent own element; redo restores it at the same position", () => {
    const room = bareRoom();
    room.addWhiteboardElement(strokeEl("e1"));
    room.addWhiteboardElement(strokeEl("e2"));
    room.addWhiteboardElement(strokeEl("e3"));
    expect(room.undoWhiteboard("s1")).toEqual({ pageId: "p1", elementId: "e3" });
    expect(room.getWhiteboardElements().map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(room.undoWhiteboard("s1")).toEqual({ pageId: "p1", elementId: "e2" });
    expect(room.getWhiteboardElements().map((e) => e.id)).toEqual(["e1"]);
    expect(room.redoWhiteboard("s1")?.id).toBe("e2");
    expect(room.getWhiteboardElements().map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(room.redoWhiteboard("s1")?.id).toBe("e3");
    expect(room.getWhiteboardElements().map((e) => e.id)).toEqual(["e1", "e2", "e3"]);
  });

  test("undo skips elements already erased", () => {
    const room = bareRoom();
    room.addWhiteboardElement(strokeEl("e1"));
    room.addWhiteboardElement(strokeEl("e2"));
    expect(room.removeWhiteboardElements("p1", ["e2"])).toEqual(["e2"]);
    expect(room.undoWhiteboard("s1")).toEqual({ pageId: "p1", elementId: "e1" });
    expect(room.getWhiteboardElements()).toEqual([]);
  });

  test("undo and redo report nothing when their stacks are empty", () => {
    const room = bareRoom();
    expect(room.undoWhiteboard("s1")).toBe(null);
    expect(room.redoWhiteboard("s1")).toBe(null);
    room.addWhiteboardElement(strokeEl("e1"));
    expect(room.redoWhiteboard("s1")).toBe(null);
  });

  test("undo is own-actions-only", () => {
    const room = bareRoom();
    room.addWhiteboardElement(strokeEl("e1", "s1"));
    expect(room.undoWhiteboard("s2")).toBe(null);
    expect(room.getWhiteboardElements().map((e) => e.id)).toEqual(["e1"]);
    expect(room.undoWhiteboard("s1")?.elementId).toBe("e1");
  });

  test("a new element clears the redo stack", () => {
    const room = bareRoom();
    room.addWhiteboardElement(strokeEl("e1"));
    expect(room.undoWhiteboard("s1")?.elementId).toBe("e1");
    room.addWhiteboardElement(strokeEl("e2"));
    expect(room.redoWhiteboard("s1")).toBe(null);
    expect(room.getWhiteboardElements().map((e) => e.id)).toEqual(["e2"]);
  });

  test("addWhiteboardPdfPages creates one page per PDF page", () => {
    const room = bareRoom();
    const created = room.addWhiteboardPdfPages(BOARD_PDF_URL, 3, { socketId: "s1", name: "Ana" });
    expect(created.map((p) => p.name)).toEqual(["Page 2", "Page 3", "Page 4"]);
    const pdfPages = created.map((p) => {
      const el = p.elements[0];
      return el && el.type === "pdf" ? el.page : 0;
    });
    expect(pdfPages).toEqual([1, 2, 3]);
    expect(created[0]?.elements[0]?.type).toBe("pdf");
    expect(room.getWhiteboardPages().length).toBe(4);
    expect(room.getWhiteboardCurrentPageId()).toBe("p1");
  });

  test("the drawing flag round-trips", () => {
    const room = bareRoom();
    expect(room.setWhiteboardDrawingEnabled(false)).toBe(false);
    expect(room.getWhiteboardDrawingEnabled()).toBe(false);
    expect(room.setWhiteboardDrawingEnabled(true)).toBe(true);
  });

  test("the old stroke methods delegate to the current page", () => {
    const room = bareRoom();
    const stroke: WhiteboardStroke = {
      id: "s0",
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.2, y: 0.2 },
      ],
      color: "#000000",
      width: 3,
      by: { socketId: "s1", name: "Ana" },
      at: 1000,
    };
    room.addWhiteboardStroke(stroke);
    const elements = room.getWhiteboardElements();
    expect(elements.length).toBe(1);
    expect(elements[0]?.type).toBe("stroke");
    room.addWhiteboardElement(shapeEl("sh1"));
    expect(room.getWhiteboardStrokes().map((s) => s.id)).toEqual(["s0"]);
    const p2 = room.addWhiteboardPage("Page 2");
    room.addWhiteboardElement({ ...shapeEl("sh2"), pageId: p2.id });
    room.clearWhiteboardStrokes();
    expect(room.getWhiteboardElements().map((e) => e.id)).toEqual([]);
    expect(room.getWhiteboardElements(p2.id).map((e) => e.id)).toEqual(["sh2"]);
  });

  test("dropWhiteboardUndoStacks clears both stacks", () => {
    const room = bareRoom();
    room.addWhiteboardElement(strokeEl("e1"));
    room.undoWhiteboard("s1");
    room.dropWhiteboardUndoStacks("s1");
    expect(room.redoWhiteboard("s1")).toBe(null);
    expect(room.undoWhiteboard("s1")).toBe(null);
  });

  test("an unseeded bare instance still works via ensureWhiteboardState", () => {
    const room = Object.create(Room.prototype) as Room;
    const pages = room.getWhiteboardPages();
    expect(pages.length).toBe(1);
    expect(pages[0]?.name).toBe("Page 1");
    expect(room.getWhiteboardCurrentPageId()).toBe(pages[0]?.id);
    expect(room.getWhiteboardDrawingEnabled()).toBe(true);
  });
});

describe("Room whiteboard delete-page and board snapshot", () => {
  test("delete refuses the last remaining page", () => {
    const room = bareRoom();
    room.addWhiteboardElement(strokeEl("e1"));
    expect(room.deleteWhiteboardPage("p1")).toEqual({ ok: false, error: "cannot delete the last page" });
    expect(room.getWhiteboardPages()).toEqual([{ id: "p1", name: "Page 1" }]);
    expect(room.getWhiteboardElements().map((e) => e.id)).toEqual(["e1"]);
  });

  test("delete refuses an unknown page", () => {
    const room = bareRoom();
    room.addWhiteboardPage("Page 2");
    expect(room.deleteWhiteboardPage("nope")).toEqual({ ok: false, error: "page not found" });
    expect(room.getWhiteboardPages().length).toBe(2);
  });

  test("delete of a non-current page keeps the current page", () => {
    const room = bareRoom();
    const p2 = room.addWhiteboardPage("Page 2");
    room.addWhiteboardElement({ ...shapeEl("e2"), pageId: p2.id });
    room.addWhiteboardElement(strokeEl("e1"));
    expect(room.deleteWhiteboardPage(p2.id)).toEqual({ ok: true, currentPageId: "p1", moved: false });
    expect(room.getWhiteboardCurrentPageId()).toBe("p1");
    expect(room.getWhiteboardElements().map((e) => e.id)).toEqual(["e1"]);
    expect(room.getWhiteboardPage(p2.id)).toBe(undefined);
  });

  test("delete of the current page moves to the first remaining page", () => {
    const room = bareRoom();
    room.addWhiteboardElement(strokeEl("e1"));
    const p2 = room.addWhiteboardPage("Page 2");
    const p3 = room.addWhiteboardPage("Page 3");
    room.addWhiteboardElement({ ...shapeEl("e2"), pageId: p2.id });
    room.switchWhiteboardPage(p2.id);
    expect(room.deleteWhiteboardPage(p2.id)).toEqual({ ok: true, currentPageId: "p1", moved: true });
    expect(room.getWhiteboardCurrentPageId()).toBe("p1");
    expect(room.getWhiteboardPages().map((p) => p.id)).toEqual(["p1", p3.id]);
    // The elements a page-changed broadcast would carry for the new
    // current page are p1's, not the deleted page's.
    expect(room.getWhiteboardElements(room.getWhiteboardCurrentPageId()).map((e) => e.id)).toEqual(["e1"]);
  });

  test("delete renumbers the remaining pages so the list stays Page 1..N", () => {
    const room = bareRoom();
    const p2 = room.addWhiteboardPage("Page 2");
    room.addWhiteboardPage("Page 3");
    expect(room.deleteWhiteboardPage(p2.id).ok).toBe(true);
    expect(room.getWhiteboardPages().map((p) => p.name)).toEqual(["Page 1", "Page 2"]);
  });

  test("a page added after a delete never reuses a number", () => {
    const room = bareRoom();
    const p2 = room.addWhiteboardPage("Page 2");
    room.addWhiteboardPage("Page 3");
    room.deleteWhiteboardPage(p2.id);
    const added = room.addWhiteboardPage(
      defaultWhiteboardPageName(room.getWhiteboardPages().length),
    );
    expect(added.name).toBe("Page 3");
    expect(room.getWhiteboardPages().map((p) => p.name)).toEqual(["Page 1", "Page 2", "Page 3"]);
  });

  test("delete leaves custom page names alone and re-sequences the numbered ones", () => {
    const room = bareRoom();
    const notes = room.addWhiteboardPage("Notes");
    room.addWhiteboardPage("Page 3");
    room.deleteWhiteboardPage(notes.id);
    expect(room.getWhiteboardPages().map((p) => p.name)).toEqual(["Page 1", "Page 2"]);
    const room2 = bareRoom();
    room2.addWhiteboardPage("Notes");
    room2.addWhiteboardPage("Page 3");
    room2.deleteWhiteboardPage("p1");
    expect(room2.getWhiteboardPages().map((p) => p.name)).toEqual(["Notes", "Page 2"]);
  });

  test("delete drops the page's elements", () => {
    const room = bareRoom();
    const p2 = room.addWhiteboardPage("Page 2");
    room.addWhiteboardElement({ ...shapeEl("e2"), pageId: p2.id });
    room.addWhiteboardElement({ ...textEl("t2"), pageId: p2.id });
    expect(room.deleteWhiteboardPage(p2.id).ok).toBe(true);
    expect(room.getWhiteboardPage(p2.id)).toBe(undefined);
    expect(room.getWhiteboardBoard().map((p) => p.id)).toEqual(["p1"]);
    expect(room.getWhiteboardBoard()[0]?.elements).toEqual([]);
  });

  test("delete purges undo and redo entries for the deleted page", () => {
    const room = bareRoom();
    const p2 = room.addWhiteboardPage("Page 2");
    room.addWhiteboardElement(strokeEl("e1", "s1"));
    room.addWhiteboardElement({ ...shapeEl("e2", "s1"), pageId: p2.id });
    expect(room.undoWhiteboard("s1")).toEqual({ pageId: p2.id, elementId: "e2" });
    // s1 now holds an undo entry for e1 (p1) and a redo entry for e2 (p2).
    const fields = room as unknown as Record<string, Map<string, { pageId: string }[]>>;
    expect(fields.whiteboardUndoStacks.get("s1")?.map((e) => e.pageId)).toEqual(["p1"]);
    expect(fields.whiteboardRedoStacks.get("s1")?.map((e) => e.pageId)).toEqual([p2.id]);
    expect(room.deleteWhiteboardPage(p2.id).ok).toBe(true);
    expect(fields.whiteboardUndoStacks.get("s1")?.map((e) => e.pageId)).toEqual(["p1"]);
    expect(fields.whiteboardRedoStacks.get("s1")).toEqual([]);
    // A later undo removes e1 from p1 and never resurrects e2:
    expect(room.redoWhiteboard("s1")).toBe(null);
    expect(room.undoWhiteboard("s1")).toEqual({ pageId: "p1", elementId: "e1" });
    expect(room.getWhiteboardElements()).toEqual([]);
  });

  test("getWhiteboardBoard returns every page with its elements, in order", () => {
    const room = bareRoom();
    room.addWhiteboardElement(strokeEl("e1"));
    const p2 = room.addWhiteboardPage("Notes");
    room.addWhiteboardElement({ ...shapeEl("e2"), pageId: p2.id });
    const p3 = room.addWhiteboardPage("Page 3");
    const board = room.getWhiteboardBoard();
    expect(board.map((p) => p.id)).toEqual(["p1", p2.id, p3.id]);
    expect(board.map((p) => p.name)).toEqual(["Page 1", "Notes", "Page 3"]);
    expect(board[0]?.elements.map((e) => e.id)).toEqual(["e1"]);
    expect(board[1]?.elements.map((e) => e.id)).toEqual(["e2"]);
    expect(board[2]?.elements).toEqual([]);
    // The snapshot is a copy: mutating it must not touch the room.
    board[0]?.elements.push(strokeEl("x"));
    expect(room.getWhiteboardElements().map((e) => e.id)).toEqual(["e1"]);
  });
});
