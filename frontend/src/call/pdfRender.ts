/**
 * Interactive whiteboard — PDF rendering, contained in this one module
 * so a wrong pdf.js import breaks this file, not the whole board.
 *
 * pdfjs-dist 6.x with Vite: the worker is imported as a `?url` asset
 * and handed to GlobalWorkerOptions before any getDocument call, which
 * keeps the worker file version-matched to the installed package
 * (the `?url` import resolves from the same installed package, never
 * a CDN). The tsconfig already includes the vite/client types, so the
 * `?url` import typechecks.
 *
 * Board-file URLs are gateway paths (/api/media/board-files/<id>);
 * callers pass the full href (boardFileHref) so pdf.js can fetch them.
 */

import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

/** A PDF import creates at most 50 board pages (server rule). */
export const PDF_IMPORT_MAX_PAGES = 50;

/** Cache key for one rendered PDF page (a board background). */
export function pdfPageCacheKey(url: string, page: number): string {
  return url + "#page-" + page;
}

/** Loaded documents, cached per URL so a re-render never re-fetches. */
const documentCache = new Map<string, Promise<PDFDocumentProxy>>();

/**
 * Build the pdf.js getDocument params for a URL. pdfjs-dist 6.x reads
 * `src.url` off a params object — a bare string has no `.url`, so
 * getDocument(string) throws "getDocument - expected either `data`,
 * `range`, or `url` parameter" before any fetch happens. Throws a
 * clear error for an empty URL instead of surfacing the pdf.js error.
 */
export function pdfDocumentParams(url: string): { url: string } {
  if (typeof url !== "string" || url.trim() === "") {
    throw new Error("no PDF file URL to load");
  }
  return { url };
}

function loadPdfDocument(url: string): Promise<PDFDocumentProxy> {
  const cached = documentCache.get(url);
  if (cached) return cached;
  const loading = pdfjsLib.getDocument(pdfDocumentParams(url)).promise;
  documentCache.set(url, loading);
  loading.catch(() => {
    documentCache.delete(url);
  });
  return loading;
}

/** How many pages a PDF has (1-based pages elsewhere). */
export async function getPdfPageCount(url: string): Promise<number> {
  const doc = await loadPdfDocument(url);
  return doc.numPages;
}

/**
 * Render one PDF page onto a fresh canvas of the given size, fitted
 * inside it (aspect kept) and centred on white — the board's 960x540
 * background for that page. Throws when the PDF cannot be loaded or
 * the page does not exist.
 */
export async function renderPdfPageToCanvas(
  url: string,
  page: number,
  width: number,
  height: number,
): Promise<HTMLCanvasElement> {
  const doc = await loadPdfDocument(url);
  const pdfPage = await doc.getPage(page);
  const viewport = pdfPage.getViewport({ scale: 1 });
  const scale = Math.min(width / viewport.width, height / viewport.height);
  const scaled = pdfPage.getViewport({ scale });
  const source = document.createElement("canvas");
  source.width = Math.max(1, Math.round(scaled.width));
  source.height = Math.max(1, Math.round(scaled.height));
  const sourceCtx = source.getContext("2d");
  if (!sourceCtx) throw new Error("could not create a canvas for the PDF page");
  await pdfPage.render({ canvas: source, canvasContext: sourceCtx, viewport: scaled }).promise;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("could not create a canvas for the PDF page");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, (width - source.width) / 2, (height - source.height) / 2);
  return canvas;
}
