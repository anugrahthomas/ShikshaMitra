# Whiteboard delete page + export all pages — flow (25 Nov 2026)

## Delete a page (moderator, active tab)

1. Moderator clicks the trash icon on the active page tab. The trash sits beside the tab button, not inside it, and only on the active tab.
2. window.confirm asks Delete plus the page name plus for everyone. Cancel stops here; nothing is sent.
3. On confirm, Whiteboard calls onDeletePage(pageId), wired in CallPage to callActions.deleteWhiteboardPage, which calls engine.deleteWhiteboardPage.
4. The engine emits delete-whiteboard-page with pageId and waits for the ack. emitAck rejects when the ack is not ok, and the error shows in the board error line.
5. Server handler: roomOf(socket) — no room acks ok false, error not in a room. canModerate(ownRole) — a student acks ok false, error only a host, co-host or teacher can delete a whiteboard page. isValidWhiteboardPageId(pageId) — a blank or non-string id acks ok false, error page not found.
6. Room.deleteWhiteboardPage(pageId): unknown id returns ok false, error page not found; a single-page board returns ok false, error cannot delete the last page. Otherwise it drops the page and its elements, re-points the current page to the first remaining page when the deleted page was current, and purges that pageId from every socket's undo and redo stacks.
7. Handler broadcasts whiteboard-pages-set with pages (the remaining board, id, name, elements per page) and whiteboard-page-changed with pageId (the new current page) and elements (that page's elements), to the whole room including the sender.
8. Handler acks ok true with pageId (deleted) and currentPageId (new current page).
9. Client: the existing socket listeners dispatch whiteboardPagesSet and whiteboardCurrentPageChanged. whiteboardPagesSet replaces the page list; when the deleted page was current it falls back to the first remaining page and clears the stale elements. whiteboardCurrentPageChanged then sets the new current page id and its elements. Every peer ends on the same page with the same elements, in either broadcast order. No local dispatch happens on send, and no undo history is dropped (undo stacks live server-side).

## Board snapshot (any admitted peer)

1. Client emits get-whiteboard-board with no payload.
2. Handler: roomOf(socket) — no room acks ok false, error not in a room.
3. Handler acks ok true with pages from Room.getWhiteboardBoard(): every page in order, each with id, name, and its stored elements.
4. No broadcast, no state change.

## Export all pages as one PDF (any peer)

1. Anyone clicks All pages PDF. The button disables while exporting.
2. Whiteboard calls onGetBoard, wired in CallPage to callActions.getWhiteboardBoard, which calls engine.getWhiteboardBoard.
3. The engine emits get-whiteboard-board with an empty payload. emitAck rejects on a failed ack; on success the ack pages pass through validateWhiteboardBoardSnapshot, which throws on a non-list snapshot or a page missing an id, a name or an elements list.
4. An empty board throws there are no whiteboard pages to export.
5. Asset loading: for each page in order, each image element loads through boardFileHref into a local images map (deduped by URL), each pdf element renders through renderPdfPageToCanvas at 1920x1080 into a local pdfPages map (keyed by pdfPageCacheKey). A failed image load or PDF render throws an error naming the page. No page has rendered yet, so nothing can be partially downloaded.
6. jsPDF loads on demand. A landscape document at 960x540 px is created; for each board page in order, a fresh 1920x1080 canvas renders the page with drawWhiteboardPage against the local asset maps, a new PDF page is added for every page after the first, and the canvas image is added scaled to 960x540.
7. downloadBlob downloads doc.output(blob) as whiteboard-all-pages.pdf. Any throw anywhere above lands in the board error line and downloads nothing. The room's current page never changes: no switch is emitted at any point.

## What did not change

- The current-page PNG export (2x offscreen render, canvasToPngBlob, downloadBlob) and PDF export (1x offscreen render, jsPDF, doc.save) are untouched. PNG stays current-page-only.
- No new socket inbound event and no new reducer: delete reuses the page-switch broadcasts and reducers.
- No new dependencies: jsPDF and pdfjs-dist were already installed for the whiteboard.
