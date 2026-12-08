/**
 * Interactive whiteboard — client-side export helpers (pure where
 * possible; the canvas itself is rendered by boardRender.ts and the
 * jsPDF import lives in the Whiteboard component, loaded on demand).
 *
 * The single-page export covers the current page only: only the
 * current page's elements live in Redux, and switching pages to
 * render the others would broadcast a page change to the whole
 * room. The whole-board export instead takes a snapshot from
 * get-whiteboard-board (every page with its elements) and renders
 * each page offscreen, so no page switch is ever broadcast.
 */

import type { WhiteboardBoardPage } from "./protocol.ts";

/** "Page 1" -> "whiteboard-page-1.png"; falls back to the 1-based index. */
export function whiteboardExportFileName(
  pageName: string,
  pageIndex: number,
  ext: "png" | "pdf",
): string {
  const slug = pageName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const base = slug === "" ? "page-" + (pageIndex + 1) : slug;
  return "whiteboard-" + base + "." + ext;
}

/** Whole-board PDF filename: one fixed name, with no page in it. */
export function whiteboardAllPagesFileName(): string {
  return "whiteboard-all-pages.pdf";
}

/**
 * Validate a get-whiteboard-board ack payload before anything
 * renders from it: pages must be a list, and every page must carry
 * an id, a name and an elements list. Returns the typed snapshot.
 * Throws a clear error on the first bad shape, so a malformed ack
 * aborts the export instead of producing a wrong-looking PDF.
 */
export function validateWhiteboardBoardSnapshot(value: unknown): WhiteboardBoardPage[] {
  if (!Array.isArray(value)) {
    throw new Error("the board snapshot has no pages list");
  }
  for (const page of value) {
    if (typeof page !== "object" || page === null) {
      throw new Error("the board snapshot has a page that is not an object");
    }
    const candidate = page as { id?: unknown; name?: unknown; elements?: unknown };
    if (typeof candidate.id !== "string" || candidate.id === "") {
      throw new Error("the board snapshot has a page without an id");
    }
    if (typeof candidate.name !== "string") {
      throw new Error("the board snapshot has a page without a name");
    }
    if (!Array.isArray(candidate.elements)) {
      throw new Error("the board snapshot page " + candidate.name + " has no elements list");
    }
  }
  return value as WhiteboardBoardPage[];
}

/** Download a blob through a temporary anchor element. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A canvas as a PNG blob; throws when the canvas cannot render one. */
export async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/png");
  });
  if (!blob) throw new Error("could not render the board as a PNG");
  return blob;
}
