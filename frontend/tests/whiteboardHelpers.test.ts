import { describe, expect, test } from "vitest";
import {
  WHITEBOARD_STICKY_COLORS,
  buildArrowInput,
  buildImageInput,
  buildLineInput,
  buildPdfInput,
  buildShapeInput,
  buildStickyInput,
  buildStrokeInput,
  buildTextInput,
  capWhiteboardElements,
  isWhiteboardElement,
  isWhiteboardPoint,
  normaliseShapeRect,
  normaliseWhiteboardElement,
  validateWhiteboardElementInput,
  whiteboardElementKey,
} from "../src/call/whiteboard.ts";
import type { WhiteboardElement } from "../src/call/protocol.ts";

function stroke(id: string): WhiteboardElement {
  return {
    id,
    pageId: "p1",
    type: "stroke",
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.3, y: 0.4 },
    ],
    color: "#000000",
    width: 3,
    tool: "pen",
    by: { socketId: "peer-1", name: "Ana" },
    at: 1000,
  };
}

describe("isWhiteboardPoint", () => {
  test("accepts 0-1 coordinates and rejects the rest", () => {
    expect(isWhiteboardPoint({ x: 0, y: 1 })).toBe(true);
    expect(isWhiteboardPoint({ x: 0.5, y: 0.5 })).toBe(true);
    expect(isWhiteboardPoint({ x: -0.1, y: 0.5 })).toBe(false);
    expect(isWhiteboardPoint({ x: 0.5, y: 1.1 })).toBe(false);
    expect(isWhiteboardPoint({ x: "0.5", y: 0.5 })).toBe(false);
    expect(isWhiteboardPoint(null)).toBe(false);
  });
});

describe("isWhiteboardElement", () => {
  test("accepts a complete stroke element", () => {
    expect(isWhiteboardElement(stroke("e1"))).toBe(true);
  });

  test("rejects elements missing id, page, author or timestamp", () => {
    const noId = stroke("e1");
    delete (noId as Partial<WhiteboardElement>).id;
    expect(isWhiteboardElement(noId)).toBe(false);
    expect(isWhiteboardElement({ ...stroke("e1"), pageId: "" })).toBe(false);
    expect(isWhiteboardElement({ ...stroke("e1"), at: "soon" })).toBe(false);
    expect(isWhiteboardElement({ ...stroke("e1"), by: { socketId: "", name: "Ana" } })).toBe(
      false,
    );
  });

  test("rejects bad per-type fields and unknown types", () => {
    expect(isWhiteboardElement({ ...stroke("e1"), color: "#ffffff" })).toBe(false);
    expect(isWhiteboardElement({ ...stroke("e1"), tool: "brush" })).toBe(false);
    expect(isWhiteboardElement({ ...stroke("e1"), points: [{ x: 0.1, y: 0.2 }] })).toBe(
      false,
    );
    expect(isWhiteboardElement({ ...stroke("e1"), type: "scribble" })).toBe(false);
  });

  test("accepts every other element type", () => {
    const base = { id: "e1", pageId: "p1", by: { socketId: "s", name: "Ana" }, at: 1 };
    expect(
      isWhiteboardElement({
        ...base,
        type: "shape",
        shape: "rect",
        x: 0.1,
        y: 0.1,
        w: 0.2,
        h: 0.2,
        color: "#e03131",
        width: 2,
      }),
    ).toBe(true);
    expect(
      isWhiteboardElement({
        ...base,
        type: "line",
        x1: 0,
        y1: 0,
        x2: 1,
        y2: 1,
        color: "#1971c2",
        width: 2,
      }),
    ).toBe(true);
    expect(
      isWhiteboardElement({
        ...base,
        type: "arrow",
        x1: 0,
        y1: 0,
        x2: 1,
        y2: 1,
        color: "#1971c2",
        width: 2,
      }),
    ).toBe(true);
    expect(
      isWhiteboardElement({
        ...base,
        type: "text",
        x: 0.1,
        y: 0.1,
        text: "hello",
        color: "#000000",
        size: 16,
      }),
    ).toBe(true);
    expect(
      isWhiteboardElement({
        ...base,
        type: "sticky",
        x: 0.1,
        y: 0.1,
        text: "note",
        color: "#fff3bf",
      }),
    ).toBe(true);
    expect(
      isWhiteboardElement({
        ...base,
        type: "image",
        x: 0.1,
        y: 0.1,
        w: 0.3,
        h: 0.3,
        url: "/api/media/board-files/abc.png",
      }),
    ).toBe(true);
    expect(
      isWhiteboardElement({ ...base, type: "pdf", url: "/api/media/board-files/a.pdf", page: 2 }),
    ).toBe(true);
  });
});

describe("validateWhiteboardElementInput", () => {
  test("a valid stroke passes", () => {
    expect(
      validateWhiteboardElementInput(
        buildStrokeInput(
          [
            { x: 0, y: 0 },
            { x: 1, y: 1 },
          ],
          "#000000",
          3,
        ),
      ),
    ).toBeNull();
  });

  test("a stroke needs at least two points", () => {
    expect(
      validateWhiteboardElementInput({
        type: "stroke",
        points: [{ x: 0.1, y: 0.1 }],
        color: "#000000",
        width: 3,
        tool: "pen",
      }),
    ).toBe("a stroke needs at least two points");
  });

  test("a bad colour or tool is rejected", () => {
    const base = {
      type: "stroke",
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
      width: 3,
      tool: "pen",
    };
    expect(validateWhiteboardElementInput({ ...base, color: "#ffffff" })).toBe(
      "that colour is not allowed",
    );
    expect(validateWhiteboardElementInput({ ...base, color: "#000000", tool: "brush" })).toBe(
      "stroke tool must be pen or marker",
    );
  });

  test("empty text is rejected", () => {
    expect(
      validateWhiteboardElementInput({
        type: "text",
        x: 0.1,
        y: 0.1,
        text: "   ",
        color: "#000000",
        size: 16,
      }),
    ).toBe("text must not be empty");
    expect(
      validateWhiteboardElementInput({
        type: "sticky",
        x: 0.1,
        y: 0.1,
        text: "",
        color: "#f76707",
      }),
    ).toBe("sticky text must not be empty");
  });

  test("sticky notes accept only the four sticky colours", () => {
    const base = {
      type: "sticky",
      x: 0.1,
      y: 0.1,
      text: "note",
    };
    for (const color of WHITEBOARD_STICKY_COLORS) {
      expect(validateWhiteboardElementInput({ ...base, color })).toBeNull();
    }
    expect(validateWhiteboardElementInput({ ...base, color: "#f76707" })).toBe(
      "that colour is not allowed",
    );
  });

  test("a pdf page must be a whole number of at least 1", () => {
    expect(validateWhiteboardElementInput({ type: "pdf", url: "/a.pdf", page: 0 })).toBe(
      "pdf page must be a whole number of at least 1",
    );
    expect(validateWhiteboardElementInput({ type: "pdf", url: "/a.pdf", page: 1.5 })).toBe(
      "pdf page must be a whole number of at least 1",
    );
    expect(validateWhiteboardElementInput({ type: "pdf", url: "/a.pdf", page: 2 })).toBeNull();
  });

  test("unknown types and non-objects are rejected", () => {
    expect(validateWhiteboardElementInput({ type: "scribble" })).toBe(
      "unknown whiteboard element type",
    );
    expect(validateWhiteboardElementInput(null)).toBe("element must be an object");
    expect(validateWhiteboardElementInput("stroke")).toBe("element must be an object");
  });
});

describe("normaliseShapeRect", () => {
  test("a positive rect is unchanged", () => {
    expect(normaliseShapeRect(0.1, 0.2, 0.3, 0.4)).toEqual({
      x: 0.1,
      y: 0.2,
      w: 0.3,
      h: 0.4,
    });
  });

  test("a backwards drag flips the origin", () => {
    expect(normaliseShapeRect(0.5, 0.5, -0.2, -0.3)).toEqual({
      x: 0.3,
      y: 0.2,
      w: 0.2,
      h: 0.3,
    });
    expect(normaliseShapeRect(0.5, 0.1, -0.2, 0.3)).toEqual({
      x: 0.3,
      y: 0.1,
      w: 0.2,
      h: 0.3,
    });
  });
});

describe("normaliseWhiteboardElement", () => {
  test("a shape with negative size becomes canonical", () => {
    const shape: WhiteboardElement = {
      id: "e1",
      pageId: "p1",
      type: "shape",
      shape: "rect",
      x: 0.5,
      y: 0.5,
      w: -0.2,
      h: -0.3,
      color: "#000000",
      width: 2,
      by: { socketId: "s", name: "Ana" },
      at: 1,
    };
    expect(normaliseWhiteboardElement(shape)).toEqual({
      ...shape,
      x: 0.3,
      y: 0.2,
      w: 0.2,
      h: 0.3,
    });
  });

  test("a stroke is returned unchanged", () => {
    const element = stroke("e1");
    expect(normaliseWhiteboardElement(element)).toBe(element);
  });
});

describe("whiteboardElementKey", () => {
  test("the key is the server-assigned id", () => {
    expect(whiteboardElementKey(stroke("e9"))).toBe("e9");
  });
});

describe("capWhiteboardElements", () => {
  test("keeps only the newest 500", () => {
    const many = Array.from({ length: 502 }, (_v, i) => stroke("e" + i));
    const capped = capWhiteboardElements(many);
    expect(capped.length).toBe(500);
    expect(capped.at(0)?.id).toBe("e2");
    expect(capped.at(-1)?.id).toBe("e501");
  });
});

describe("element factories", () => {
  test("buildStrokeInput defaults to the pen tool", () => {
    expect(
      buildStrokeInput(
        [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
        "#e03131",
        4,
      ),
    ).toEqual({
      type: "stroke",
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
      color: "#e03131",
      width: 4,
      tool: "pen",
    });
    expect(
      buildStrokeInput(
        [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
        "#e03131",
        8,
        "marker",
      ),
    ).toEqual({
      type: "stroke",
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
      color: "#e03131",
      width: 8,
      tool: "marker",
    });
  });

  test("buildShapeInput normalises a backwards drag", () => {
    expect(buildShapeInput("rect", 0.5, 0.5, -0.2, -0.3, "#000000", 2)).toEqual({
      type: "shape",
      shape: "rect",
      x: 0.3,
      y: 0.2,
      w: 0.2,
      h: 0.3,
      color: "#000000",
      width: 2,
    });
  });

  test("line, arrow, text, sticky, image and pdf factories build payloads", () => {
    expect(buildLineInput(0, 0, 1, 1, "#1971c2", 2).type).toBe("line");
    expect(buildArrowInput(0, 0, 1, 1, "#1971c2", 2).type).toBe("arrow");
    expect(buildTextInput(0.1, 0.1, "hi", "#000000", 16)).toEqual({
      type: "text",
      x: 0.1,
      y: 0.1,
      text: "hi",
      color: "#000000",
      size: 16,
    });
    expect(buildStickyInput(0.1, 0.1, "note", "#fff3bf").type).toBe("sticky");
    expect(
      buildImageInput(0.1, 0.1, 0.3, 0.3, "/api/media/board-files/a.png"),
    ).toEqual({
      type: "image",
      x: 0.1,
      y: 0.1,
      w: 0.3,
      h: 0.3,
      url: "/api/media/board-files/a.png",
    });
    expect(
      buildImageInput(0.1, 0.1, 0.3, 0.3, "/api/media/board-files/a.png", "a.png"),
    ).toEqual({
      type: "image",
      x: 0.1,
      y: 0.1,
      w: 0.3,
      h: 0.3,
      url: "/api/media/board-files/a.png",
      name: "a.png",
    });
    expect(buildPdfInput("/api/media/board-files/a.pdf", 3)).toEqual({
      type: "pdf",
      url: "/api/media/board-files/a.pdf",
      page: 3,
    });
  });
});
