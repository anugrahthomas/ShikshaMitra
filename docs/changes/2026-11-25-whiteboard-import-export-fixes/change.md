# Whiteboard import/export fixes — 25 Nov 2026

Two errors the user reported while importing and exporting on the whiteboard, both diagnosed from the code first. Both are fixed in this change; nothing was run on the Mac, so the runbook in working.md is the check.

## Error 1 — getDocument: expected either data, range, or url parameter (pdf.js)

### What broke

Every PDF path failed: importing a PDF (the raw pdf.js error surfaced in the UI), PDF backgrounds on the board (silently — the room-view loader swallowed the error into pdfFailedRef, so the background just never appeared), and all-pages PDF export with a PDF page in it (caught and rethrown as "could not render the PDF background on Page N"). Image-only boards worked fine, which is why the user saw it only sometimes.

### Root cause

frontend/src/call/pdfRender.ts called pdfjsLib.getDocument(url) with a bare string URL. That call shape worked in pdf.js 4.x, but the installed pdfjs-dist 6.5.438 reads src.url / src.data / src.range off a params object — a string has no .url property, so all three are null and getDocument throws "getDocument - expected either data, range, or url parameter" before any fetch happens. Verified against the installed build (frontend/node_modules/pdfjs-dist/build/pdf.mjs, getDocument at line 16198): the else branch throws exactly that message when url, data and range are all empty. The URL itself was never the problem: the upload returns a proper gateway path (/api/media/board-files/<id>), element validation requires image/pdf urls to be board-file urls, and fileHref always returns a non-empty string.

### Fix

- pdfRender.ts gains an exported pdfDocumentParams(url) helper returning the object form { url }, and loadPdfDocument now calls getDocument(pdfDocumentParams(url)). The helper rejects an empty or whitespace-only URL with "no PDF file URL to load" instead of surfacing the raw pdf.js error.
- No change to the call sites (getPdfPageCount, renderPdfPageToCanvas) or to the document cache: they all flow through loadPdfDocument.

## Error 2 — Failed to execute toBlob on HTMLCanvasElement: Tainted canvases may not be exported

### What broke

Exporting a board containing an image failed: PNG export (canvasToPngBlob / toBlob) and both PDF exports (canvas.toDataURL) threw the tainted-canvas error. The image itself displayed fine on the board — only the export failed.

### Root cause

All three board-image loaders in frontend/src/components/Whiteboard/Whiteboard.tsx created new Image() and set .src to a cross-origin URL (frontend https://localhost:5173, files via the gateway https://localhost:3000) without setting crossOrigin. A no-cors image load displays fine but taints every canvas it is drawn to, and the same cached Image objects feed both the on-screen canvas and every export canvas (renderOffscreen and exportAllPagesPdf both draw through drawWhiteboardPage with the same asset caches). PDF backgrounds do not taint — canvas-to-canvas draws never taint — so the taint came purely from image elements.

### Fix, client

- All three loaders set img.crossOrigin = "anonymous" before img.src (after src it has no effect): the asset-cache loader in the page-asset useEffect, loadImageSize (never drawn, but kept in the same CORS mode so the sizing load and the board load share one cached response), and loadBoardImage (export-all path, drawn straight onto the export canvas).
- The asset-cache loader also gains an onerror handler that evicts the failed URL from the cache, so a failed load can retry on the next render instead of leaving a permanently broken tile.

### Fix, server — the anonymous load needs Access-Control-Allow-Origin

An anonymous cross-origin load only succeeds when the response carries Access-Control-Allow-Origin for the frontend origin, so the client fix alone would have turned working (but tainted) images into failed loads. Checked both layers before changing anything:

- The gateway already sends it: app.use(cors({ origin: CORS_ORIGIN, credentials: true })) runs before the /api/media proxy, CORS_ORIGIN is https://localhost:5173 in gateway/.env.example, and cross-origin upload fetches demonstrably read their responses (they could not without the header). The gateway cors middleware also answers OPTIONS preflights itself, which is what pdf.js Range requests need.
- express-http-proxy does not strip it: copyProxyResHeadersToUserRes copies upstream headers with res.set, which replaces a middleware-set value for the same name rather than duplicating it — so one Access-Control-Allow-Origin value reaches the browser either way.
- The media-service itself sent none: the Express app has CORS only on Socket.IO, and GET /board-files/:id and GET /chat-files/:id set only Content-Type and Content-Disposition.

So the routes now send it themselves too, via a new fileDownloadCorsHeaders(origin) helper in backend/services/media-service/src/signaling/validation.ts (returns { "Access-Control-Allow-Origin": origin }, or {} for an empty origin so no invalid header is sent). Both GET handlers set it first, before any early return, so even a 403/404 answer carries it — without it a CORS-mode fetch reports a network error instead of the real refusal. The value is config.corsOrigin, the same origin the socket.io CORS and the gateway use (media-service/.env.example documents https://localhost:5173). The roomId+socketId proof query still gates every download; the header opens nothing new. Chat image previews are plain img tags and do not need the header, but the chat download route sends it too so a chat image loads anonymous-clean if it is ever drawn to a canvas.

## Files changed

- frontend/src/call/pdfRender.ts — pdfDocumentParams helper; loadPdfDocument calls getDocument with the object form.
- frontend/src/components/Whiteboard/Whiteboard.tsx — crossOrigin = "anonymous" on the three image loaders; onerror cache eviction on the asset loader.
- backend/services/media-service/src/signaling/validation.ts — fileDownloadCorsHeaders helper.
- backend/services/media-service/src/signaling/boardFiles.ts — GET /board-files/:id sends the CORS header.
- backend/services/media-service/src/signaling/chatFiles.ts — GET /chat-files/:id sends the CORS header.
- backend/services/media-service/README.md — one sentence covering both download routes.
- frontend/tests/pdfRender.test.ts (new) — 4 tests.
- backend/services/media-service/tests/validation.test.ts — 2 new tests.

## Tests (written and unrun on the Mac)

- Media-service: 2 new, expected total 319 (317 + 2) — fileDownloadCorsHeaders echoes the configured origin; empty/blank/non-string origin sets no header.
- Frontend: 4 new in pdfRender.test.ts, expected total 409 (405 + 4) — pdfDocumentParams returns the object form and throws a clear error for an empty URL; getPdfPageCount calls getDocument with the params object (not a bare string) and returns numPages; a failed load rejects with the pdf.js reason. The real pdf.js build is mocked (vi.mock on pdfjs-dist); the worker import is only an asset URL. The crossOrigin change is DOM-only and has no test — the two-tab checks cover it.
- No new reducer, no new Room field, so no callSlice export-list risk and no bare-Room helper change.

## Deliberately left out

- No OPTIONS handler on the media-service itself: preflighted (Range) fetches go through the gateway, whose cors middleware answers OPTIONS. A direct :4001 fetch with a Range header would still fail preflight — the gateway path is the supported one (VITE_MEDIA_URL points at :3000).
- No change to the proof rule, the upload path, the chat previews, or the delete popup / drawing toggle / text-size control.
- pdf.js still fetches with Range enabled (default); files are at most 10 MB and Express sendFile answers Range requests, so no disableRange was needed.
