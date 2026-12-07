/**
 * Interactive whiteboard — pure board geometry (no canvas, no socket,
 * no store). The Whiteboard component and the board renderer share
 * these helpers; Vitest covers them in tests/boardGeometry.test.ts.
 *
 * Coordinates are normalised 0-1 on the 960x540 board (see
 * protocol.ts); pixel math below converts through BOARD_WIDTH_PX and
 * BOARD_HEIGHT_PX so angles stay true on the 16:9 board.
 */

export const BOARD_WIDTH_PX = 960;
export const BOARD_HEIGHT_PX = 540;

/** Marker strokes render translucent and wide; 14 is the default width. */
export const MARKER_DEFAULT_WIDTH = 14;

/** Text sizes offered in the toolbar; the server allows 10-96. */
export const TEXT_SIZE_MIN = 10;
export const TEXT_SIZE_MAX = 96;
export const TEXT_SIZE_CHOICES = [16, 24, 32] as const;

/**
 * Sticky-note colours: the server's separate four-colour palette
 * (media-service WHITEBOARD_STICKY_COLORS) — not the six stroke
 * colours. The state layer's validateWhiteboardElementInput checks
 * stickies against this same palette (WHITEBOARD_STICKY_COLORS in
 * whiteboard.ts), so the two lists must stay in step.
 */
export const STICKY_COLORS = ["#fff3bf", "#ffd6e8", "#d3f9d8", "#d0ebff"] as const;

export const STICKY_COLOR_LABELS: Record<string, string> = {
  "#fff3bf": "Yellow",
  "#ffd6e8": "Pink",
  "#d3f9d8": "Green",
  "#d0ebff": "Blue",
};

export function isStickyColor(color: string): boolean {
  return (STICKY_COLORS as readonly string[]).includes(color);
}

/** Clamp a text size into the server's valid 10-96 range. */
export function clampTextSize(size: number): number {
  if (!Number.isFinite(size)) return TEXT_SIZE_CHOICES[0];
  return Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, size));
}

/** A sticky note's fixed width on the board, normalised (192px). */
export const STICKY_WIDTH = 0.2;
/** Sticky-note text metrics, in board pixels at 960x540. */
export const STICKY_FONT_PX = 14;
export const STICKY_LINE_HEIGHT_PX = 18;
export const STICKY_PADDING_PX = 10;

/**
 * Fit an image onto the board, centred, keeping its aspect ratio and
 * never upscaling: at most 80% of the board in either direction.
 * Returns null when the natural size is not usable.
 */
export function fitImageIntoBoard(
  naturalWidth: number,
  naturalHeight: number,
): { x: number; y: number; w: number; h: number } | null {
  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    return null;
  }
  const scale = Math.min(
    (0.8 * BOARD_WIDTH_PX) / naturalWidth,
    (0.8 * BOARD_HEIGHT_PX) / naturalHeight,
    1,
  );
  const w = (naturalWidth * scale) / BOARD_WIDTH_PX;
  const h = (naturalHeight * scale) / BOARD_HEIGHT_PX;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

export interface ArrowHead {
  tip: { x: number; y: number };
  left: { x: number; y: number };
  right: { x: number; y: number };
}

/**
 * The three points of an arrowhead (tip + two base corners) in
 * normalised coordinates. The angle is computed in board pixels so a
 * diagonal arrow's head is symmetric on the 16:9 board. Returns null
 * for a zero-length arrow (no direction to point in).
 */
export function arrowHeadPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): ArrowHead | null {
  const dx = (x2 - x1) * BOARD_WIDTH_PX;
  const dy = (y2 - y1) * BOARD_HEIGHT_PX;
  const length = Math.hypot(dx, dy);
  if (!(length > 1)) return null;
  const ux = dx / length;
  const uy = dy / length;
  const headLength = 16;
  const halfWidth = 6;
  const baseX = x2 * BOARD_WIDTH_PX - ux * headLength;
  const baseY = y2 * BOARD_HEIGHT_PX - uy * headLength;
  const perpX = -uy;
  const perpY = ux;
  return {
    tip: { x: x2, y: y2 },
    left: {
      x: (baseX + perpX * halfWidth) / BOARD_WIDTH_PX,
      y: (baseY + perpY * halfWidth) / BOARD_HEIGHT_PX,
    },
    right: {
      x: (baseX - perpX * halfWidth) / BOARD_WIDTH_PX,
      y: (baseY - perpY * halfWidth) / BOARD_HEIGHT_PX,
    },
  };
}

/** Greedy character split for one word wider than the line. */
function splitLongWord(
  word: string,
  measure: (line: string) => number,
  maxWidth: number,
): string[] {
  const chunks: string[] = [];
  let chunk = "";
  for (const ch of word) {
    if (chunk !== "" && measure(chunk + ch) > maxWidth) {
      chunks.push(chunk);
      chunk = "";
    }
    chunk += ch;
  }
  if (chunk !== "") chunks.push(chunk);
  return chunks;
}

/**
 * Word-wrap text to a pixel width: `measure` reports a line's width
 * (the renderer passes ctx.measureText). Explicit line breaks are
 * kept; a single word wider than maxWidth is hard-split. Returns []
 * for empty text.
 */
export function wrapText(
  text: string,
  measure: (line: string) => number,
  maxWidth: number,
): string[] {
  if (text === "") return [];
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    if (paragraph === "") {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of paragraph.split(" ")) {
      if (word === "") continue;
      const candidate = current === "" ? word : current + " " + word;
      if (measure(candidate) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current !== "") {
        lines.push(current);
        current = "";
      }
      if (measure(word) <= maxWidth) {
        current = word;
        continue;
      }
      const chunks = splitLongWord(word, measure, maxWidth);
      for (let i = 0; i < chunks.length - 1; i++) lines.push(chunks[i]);
      current = chunks[chunks.length - 1];
    }
    if (current !== "") lines.push(current);
  }
  return lines;
}
