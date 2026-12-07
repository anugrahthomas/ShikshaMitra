/**
 * Interactive whiteboard — pure element helpers (no canvas, no socket,
 * no store). The component worker reuses these for the draft/preview
 * elements it builds before send, and the slice reuses the cap and the
 * shape normaliser so stored state is canonical. Dependency-free so
 * Vitest can import this file on its own.
 *
 * Coordinates are normalised 0-1 (see protocol.ts); colours are the
 * six allowlisted hex values — the server rejects anything else, and
 * validateWhiteboardElementInput mirrors that rule so a bad element
 * fails fast in the UI instead of after a round trip. Sticky notes
 * are the exception: they use their own four-colour palette.
 */

import { WHITEBOARD_COLORS, WHITEBOARD_MAX_STROKES } from "./protocol.ts";
import type {
  WhiteboardElement,
  WhiteboardElementInput,
  WhiteboardPoint,
} from "./protocol.ts";

/** A value is a finite number (not NaN, not Infinity). */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** A point is two finite numbers in the normalised 0-1 range. */
export function isWhiteboardPoint(value: unknown): value is WhiteboardPoint {
  if (typeof value !== "object" || value === null) return false;
  const point = value as { x?: unknown; y?: unknown };
  return (
    isFiniteNumber(point.x) &&
    point.x >= 0 &&
    point.x <= 1 &&
    isFiniteNumber(point.y) &&
    point.y >= 0 &&
    point.y <= 1
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isAllowedColor(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (WHITEBOARD_COLORS as readonly string[]).includes(value)
  );
}

/**
 * Sticky-note colours. The server validates stickies against this
 * palette, not the six stroke colours — the same four hexes as the
 * server's WHITEBOARD_STICKY_COLORS and the palette in boardGeometry.
 */
export const WHITEBOARD_STICKY_COLORS = ["#fff3bf", "#ffd6e8", "#d3f9d8", "#d0ebff"] as const;

function isStickyColor(value: unknown): value is string {
  return (
    typeof value === "string" &&
    (WHITEBOARD_STICKY_COLORS as readonly string[]).includes(value)
  );
}

function isPositiveWidth(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0;
}

function isAuthor(value: unknown): value is { socketId: string; name: string } {
  if (typeof value !== "object" || value === null) return false;
  const by = value as { socketId?: unknown; name?: unknown };
  return isNonEmptyString(by.socketId) && typeof by.name === "string";
}

/**
 * The per-type field problem in an element-shaped record, or null when
 * the fields are valid. Shared by isWhiteboardElement (stored elements,
 * with id/by/at/pageId) and validateWhiteboardElementInput (outgoing
 * payloads, without them) so both sides enforce the same rules.
 */
function elementProblem(el: { [key: string]: unknown }): string | null {
  const type = el.type;
  if (type === "stroke") {
    if (!Array.isArray(el.points) || el.points.length < 2) {
      return "a stroke needs at least two points";
    }
    for (const point of el.points) {
      if (!isWhiteboardPoint(point)) {
        return "stroke points must be normalised 0-1 coordinates";
      }
    }
    if (!isAllowedColor(el.color)) return "that colour is not allowed";
    if (!isPositiveWidth(el.width)) return "stroke width must be greater than zero";
    if (el.tool !== "pen" && el.tool !== "marker") {
      return "stroke tool must be pen or marker";
    }
    return null;
  }
  if (type === "shape") {
    if (el.shape !== "rect" && el.shape !== "ellipse") {
      return "shape must be rect or ellipse";
    }
    if (!isWhiteboardPoint({ x: el.x, y: el.y })) {
      return "shape position must be normalised 0-1 coordinates";
    }
    if (!isFiniteNumber(el.w) || !isFiniteNumber(el.h) || el.w === 0 || el.h === 0) {
      return "shape size must be non-zero";
    }
    if (!isAllowedColor(el.color)) return "that colour is not allowed";
    if (!isPositiveWidth(el.width)) return "shape width must be greater than zero";
    return null;
  }
  if (type === "line" || type === "arrow") {
    if (!isWhiteboardPoint({ x: el.x1, y: el.y1 })) {
      return "line start must be normalised 0-1 coordinates";
    }
    if (!isWhiteboardPoint({ x: el.x2, y: el.y2 })) {
      return "line end must be normalised 0-1 coordinates";
    }
    if (!isAllowedColor(el.color)) return "that colour is not allowed";
    if (!isPositiveWidth(el.width)) return "line width must be greater than zero";
    return null;
  }
  if (type === "text") {
    if (!isWhiteboardPoint({ x: el.x, y: el.y })) {
      return "text position must be normalised 0-1 coordinates";
    }
    if (typeof el.text !== "string" || el.text.trim().length === 0) {
      return "text must not be empty";
    }
    if (!isAllowedColor(el.color)) return "that colour is not allowed";
    if (!isPositiveWidth(el.size)) return "text size must be greater than zero";
    return null;
  }
  if (type === "sticky") {
    if (!isWhiteboardPoint({ x: el.x, y: el.y })) {
      return "sticky position must be normalised 0-1 coordinates";
    }
    if (typeof el.text !== "string" || el.text.trim().length === 0) {
      return "sticky text must not be empty";
    }
    if (!isStickyColor(el.color)) return "that colour is not allowed";
    return null;
  }
  if (type === "image") {
    if (!isWhiteboardPoint({ x: el.x, y: el.y })) {
      return "image position must be normalised 0-1 coordinates";
    }
    if (!isPositiveWidth(el.w) || !isPositiveWidth(el.h)) {
      return "image size must be greater than zero";
    }
    if (!isNonEmptyString(el.url)) return "image needs a url";
    if (el.name !== undefined && typeof el.name !== "string") {
      return "image name must be a string";
    }
    return null;
  }
  if (type === "pdf") {
    if (!isNonEmptyString(el.url)) return "pdf needs a url";
    if (!isFiniteNumber(el.page) || !Number.isInteger(el.page) || el.page < 1) {
      return "pdf page must be a whole number of at least 1";
    }
    return null;
  }
  return "unknown whiteboard element type";
}

/** True when the value is a complete stored element (id/by/at/pageId
 *  plus valid per-type fields) — e.g. for guarding a server echo. */
export function isWhiteboardElement(value: unknown): value is WhiteboardElement {
  if (typeof value !== "object" || value === null) return false;
  const el = value as { [key: string]: unknown };
  if (!isNonEmptyString(el.id)) return false;
  if (!isNonEmptyString(el.pageId)) return false;
  if (!isFiniteNumber(el.at)) return false;
  if (!isAuthor(el.by)) return false;
  return elementProblem(el) === null;
}

/**
 * Pre-send check for an outgoing element payload (no id/by/at/pageId):
 * null means the element may go out, otherwise the reason. Mirrors the
 * server rules, so a bad element fails fast in the UI.
 */
export function validateWhiteboardElementInput(input: unknown): string | null {
  if (typeof input !== "object" || input === null) {
    return "element must be an object";
  }
  return elementProblem(input as { [key: string]: unknown });
}

/**
 * A drag can draw a shape backwards (negative w/h): flip the origin so
 * w and h are always positive. The stored shape is canonical, so the
 * renderer never has to handle negative sizes.
 */
export function normaliseShapeRect(
  x: number,
  y: number,
  w: number,
  h: number,
): { x: number; y: number; w: number; h: number } {
  return {
    x: w < 0 ? x + w : x,
    y: h < 0 ? y + h : y,
    w: Math.abs(w),
    h: Math.abs(h),
  };
}

/** Normalise a stored element: shape rects become canonical; every
 *  other type is returned unchanged (same reference). */
export function normaliseWhiteboardElement(
  element: WhiteboardElement,
): WhiteboardElement {
  if (element.type !== "shape") return element;
  if (element.w >= 0 && element.h >= 0) return element;
  const rect = normaliseShapeRect(element.x, element.y, element.w, element.h);
  return { ...element, x: rect.x, y: rect.y, w: rect.w, h: rect.h };
}

/** The stable key for an element: its server-assigned id. */
export function whiteboardElementKey(element: WhiteboardElement): string {
  return element.id;
}

/** Keep only the newest elements on a page: the per-page cap drops
 *  the oldest (same cap as the server). */
export function capWhiteboardElements(
  elements: WhiteboardElement[],
): WhiteboardElement[] {
  return elements.slice(-WHITEBOARD_MAX_STROKES);
}

/** Build a stroke payload (pen by default) for sendWhiteboardElement. */
export function buildStrokeInput(
  points: WhiteboardPoint[],
  color: string,
  width: number,
  tool: "pen" | "marker" = "pen",
): WhiteboardElementInput {
  return { type: "stroke", points, color, width, tool };
}

/** Build a shape payload; a backwards drag is normalised here. */
export function buildShapeInput(
  shape: "rect" | "ellipse",
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  width: number,
): WhiteboardElementInput {
  const rect = normaliseShapeRect(x, y, w, h);
  return {
    type: "shape",
    shape,
    x: rect.x,
    y: rect.y,
    w: rect.w,
    h: rect.h,
    color,
    width,
  };
}

/** Build a straight-line payload. */
export function buildLineInput(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width: number,
): WhiteboardElementInput {
  return { type: "line", x1, y1, x2, y2, color, width };
}

/** Build an arrow payload. */
export function buildArrowInput(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width: number,
): WhiteboardElementInput {
  return { type: "arrow", x1, y1, x2, y2, color, width };
}

/** Build a text payload. */
export function buildTextInput(
  x: number,
  y: number,
  text: string,
  color: string,
  size: number,
): WhiteboardElementInput {
  return { type: "text", x, y, text, color, size };
}

/** Build a sticky-note payload. */
export function buildStickyInput(
  x: number,
  y: number,
  text: string,
  color: string,
): WhiteboardElementInput {
  return { type: "sticky", x, y, text, color };
}

/** Build an image payload from an uploaded board file. */
export function buildImageInput(
  x: number,
  y: number,
  w: number,
  h: number,
  url: string,
  name?: string,
): WhiteboardElementInput {
  if (name === undefined) return { type: "image", x, y, w, h, url };
  return { type: "image", x, y, w, h, url, name };
}

/** Build a pdf page-background payload (page is 1-based). */
export function buildPdfInput(url: string, page: number): WhiteboardElementInput {
  return { type: "pdf", url, page };
}
