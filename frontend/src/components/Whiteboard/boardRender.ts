/**
 * Interactive whiteboard — canvas rendering for one page of elements.
 * Used both by the on-screen Whiteboard component and by the PNG/PDF
 * export path (same draw, different canvas), so what you export is
 * what the room sees.
 *
 * Elements draw in array order (the z-order), except pdf elements:
 * a pdf element is a page background and always draws first, under
 * everything else, regardless of its array position. Images and PDF
 * backgrounds come from the caller's asset caches; a not-yet-loaded
 * asset simply draws nothing until its load triggers a redraw.
 */

import {
  STICKY_FONT_PX,
  STICKY_LINE_HEIGHT_PX,
  STICKY_PADDING_PX,
  STICKY_WIDTH,
  arrowHeadPoints,
  wrapText,
} from "../../call/boardGeometry.ts";
import { pdfPageCacheKey } from "../../call/pdfRender.ts";
import type { WhiteboardElement, WhiteboardPoint } from "../../call/protocol.ts";

export interface BoardRenderAssets {
  images: Map<string, HTMLImageElement>;
  pdfPages: Map<string, HTMLCanvasElement>;
}

/** Marker strokes render translucent (same alpha on screen and export). */
const MARKER_ALPHA = 0.45;

function pxScale(canvasWidth: number): number {
  return canvasWidth / 960;
}

export function drawStrokePath(
  ctx: CanvasRenderingContext2D,
  points: WhiteboardPoint[],
  color: string,
  width: number,
  tool: "pen" | "marker",
  canvasWidth: number,
  canvasHeight: number,
): void {
  if (points.length < 2) return;
  ctx.save();
  if (tool === "marker") ctx.globalAlpha = MARKER_ALPHA;
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = width * pxScale(canvasWidth);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.moveTo(points[0].x * canvasWidth, points[0].y * canvasHeight);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x * canvasWidth, points[i].y * canvasHeight);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawShapeGeometry(
  ctx: CanvasRenderingContext2D,
  shape: "rect" | "ellipse",
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  width: number,
  canvasWidth: number,
  canvasHeight: number,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width * pxScale(canvasWidth);
  ctx.beginPath();
  if (shape === "rect") {
    ctx.rect(x * canvasWidth, y * canvasHeight, w * canvasWidth, h * canvasHeight);
  } else {
    ctx.ellipse(
      (x + w / 2) * canvasWidth,
      (y + h / 2) * canvasHeight,
      (Math.abs(w) * canvasWidth) / 2,
      (Math.abs(h) * canvasHeight) / 2,
      0,
      0,
      Math.PI * 2,
    );
  }
  ctx.stroke();
  ctx.restore();
}

export function drawLineGeometry(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width: number,
  withArrow: boolean,
  canvasWidth: number,
  canvasHeight: number,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width * pxScale(canvasWidth);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x1 * canvasWidth, y1 * canvasHeight);
  ctx.lineTo(x2 * canvasWidth, y2 * canvasHeight);
  ctx.stroke();
  if (withArrow) {
    const head = arrowHeadPoints(x1, y1, x2, y2);
    if (head) {
      ctx.beginPath();
      ctx.moveTo(head.tip.x * canvasWidth, head.tip.y * canvasHeight);
      ctx.lineTo(head.left.x * canvasWidth, head.left.y * canvasHeight);
      ctx.lineTo(head.right.x * canvasWidth, head.right.y * canvasHeight);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/** The eraser's drag path, drawn dashed red so the user sees the path. */
export function drawErasePreview(
  ctx: CanvasRenderingContext2D,
  points: WhiteboardPoint[],
  canvasWidth: number,
  canvasHeight: number,
): void {
  if (points.length < 2) return;
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = "#e03131";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.moveTo(points[0].x * canvasWidth, points[0].y * canvasHeight);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x * canvasWidth, points[i].y * canvasHeight);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawTextAt(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  color: string,
  size: number,
  canvasWidth: number,
  canvasHeight: number,
): void {
  const px = size * pxScale(canvasWidth);
  ctx.save();
  ctx.font = px + "px sans-serif";
  ctx.fillStyle = color;
  ctx.textBaseline = "top";
  const maxWidth = Math.max(10, canvasWidth - x * canvasWidth - 8);
  const lines = wrapText(text, (line) => ctx.measureText(line).width, maxWidth);
  lines.forEach((line, i) => {
    ctx.fillText(line, x * canvasWidth, y * canvasHeight + i * px * 1.25);
  });
  ctx.restore();
}

export function drawStickyAt(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  color: string,
  canvasWidth: number,
  canvasHeight: number,
): void {
  const scale = pxScale(canvasWidth);
  const fontPx = STICKY_FONT_PX * scale;
  const lineHeight = STICKY_LINE_HEIGHT_PX * scale;
  const padding = STICKY_PADDING_PX * scale;
  const rectW = STICKY_WIDTH * canvasWidth;
  const rectX = x * canvasWidth;
  const rectY = y * canvasHeight;
  ctx.save();
  ctx.font = fontPx + "px sans-serif";
  const lines = wrapText(text, (line) => ctx.measureText(line).width, rectW - padding * 2);
  const rectH = padding * 2 + lines.length * lineHeight;
  ctx.fillStyle = color;
  ctx.fillRect(rectX, rectY, rectW, rectH);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.15)";
  ctx.lineWidth = 1;
  ctx.strokeRect(rectX, rectY, rectW, rectH);
  ctx.fillStyle = "#1f2937";
  ctx.textBaseline = "top";
  lines.forEach((line, i) => {
    ctx.fillText(line, rectX + padding, rectY + padding + i * lineHeight);
  });
  ctx.restore();
}

export function drawImageAt(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  canvasWidth: number,
  canvasHeight: number,
): void {
  if (!img.complete || img.naturalWidth === 0) return;
  ctx.drawImage(img, x * canvasWidth, y * canvasHeight, w * canvasWidth, h * canvasHeight);
}

export function drawWhiteboardElement(
  ctx: CanvasRenderingContext2D,
  element: WhiteboardElement,
  assets: BoardRenderAssets,
  canvasWidth: number,
  canvasHeight: number,
): void {
  switch (element.type) {
    case "stroke":
      drawStrokePath(
        ctx,
        element.points,
        element.color,
        element.width,
        element.tool,
        canvasWidth,
        canvasHeight,
      );
      return;
    case "shape":
      drawShapeGeometry(
        ctx,
        element.shape,
        element.x,
        element.y,
        element.w,
        element.h,
        element.color,
        element.width,
        canvasWidth,
        canvasHeight,
      );
      return;
    case "line":
      drawLineGeometry(
        ctx,
        element.x1,
        element.y1,
        element.x2,
        element.y2,
        element.color,
        element.width,
        false,
        canvasWidth,
        canvasHeight,
      );
      return;
    case "arrow":
      drawLineGeometry(
        ctx,
        element.x1,
        element.y1,
        element.x2,
        element.y2,
        element.color,
        element.width,
        true,
        canvasWidth,
        canvasHeight,
      );
      return;
    case "text":
      drawTextAt(
        ctx,
        element.x,
        element.y,
        element.text,
        element.color,
        element.size,
        canvasWidth,
        canvasHeight,
      );
      return;
    case "sticky":
      drawStickyAt(
        ctx,
        element.x,
        element.y,
        element.text,
        element.color,
        canvasWidth,
        canvasHeight,
      );
      return;
    case "image": {
      const img = assets.images.get(element.url);
      if (img) drawImageAt(ctx, img, element.x, element.y, element.w, element.h, canvasWidth, canvasHeight);
      return;
    }
    case "pdf":
      // A pdf element is a page background; drawWhiteboardPage draws it first.
      return;
  }
}

/** One page: white base, the pdf background first, then elements in order. */
export function drawWhiteboardPage(
  ctx: CanvasRenderingContext2D,
  elements: WhiteboardElement[],
  assets: BoardRenderAssets,
  canvasWidth: number,
  canvasHeight: number,
): void {
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  const pdf = elements.find((el) => el.type === "pdf");
  if (pdf) {
    const pageCanvas = assets.pdfPages.get(pdfPageCacheKey(pdf.url, pdf.page));
    if (pageCanvas) ctx.drawImage(pageCanvas, 0, 0, canvasWidth, canvasHeight);
  }
  for (const element of elements) {
    if (element.type === "pdf") continue;
    drawWhiteboardElement(ctx, element, assets, canvasWidth, canvasHeight);
  }
}
