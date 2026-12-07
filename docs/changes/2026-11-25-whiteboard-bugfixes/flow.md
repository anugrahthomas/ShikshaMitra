# Whiteboard bugfixes — flow (25 Nov 2026)

## Bug 1 — add and select

- Teacher clicks '+' (toolbar) or Add Page (sidebar) -> Whiteboard 'onAddPage' -> 'callActions.addWhiteboardPage' -> engine 'addWhiteboardPage' -> socket 'whiteboard-add-page'.
- Server: moderator check, sanitise the name (default 'Page N'), 'room.addWhiteboardPage'.
- Server (new): 'room.switchWhiteboardPage(newPage.id)', then emit 'whiteboard-page-added' (already emitted first) and 'whiteboard-page-changed' with the new page id and its elements (empty).
- Every client: the 'whiteboard-page-changed' listener dispatches 'whiteboardCurrentPageChanged' -> current page id becomes the new page, elements become empty. The sidebar marks it current on all tabs.
- PDF import is a separate handler ('whiteboard-add-pdf') and already switches to the first new page; it is untouched.

## Bug 2 — PDF and image import

- Teacher clicks Image or PDF -> the hidden file input's '.click()' opens the picker -> 'onImageInputChange' / 'onPdfInputChange' -> 'handleImageFile' / 'handlePdfFile'.
- Upload: 'onUploadFile' -> engine 'uploadBoardFile' -> POST '{media}/api/media/board-files' (multipart file + roomId + socketId, Bearer token when logged in) -> media-service stores the file, answers 201 with '{ file }' (url '/api/media/board-files/<id>').
- Image (was failing here): 'loadImageSize(fileHref(url))' fetches the URL. 'fileHref' is 'callActions.boardFileHref', which appends '?roomId=<room>&socketId=<socket>' — the download route's proof. The gateway forwards the query string to the media-service, the peer check passes, the image loads, 'fitImageIntoBoard' centres it, 'onSendElement' sends a 'whiteboard-element' of type image, the server broadcasts it, both tabs render it.
- PDF (was failing at the same step): 'getPdfPageCount(fileHref(url))' asks pdf.js to fetch the proof-carrying URL; the document loads, the page count is checked (max 50), 'onAddPdf' -> socket 'whiteboard-add-pdf' -> one board page per PDF page, each with a pdf-background element, then the room switches to the first new page.
- Chat files take the same path through 'callActions.chatFileHref': image previews, audio/video playback, downloads and the lightbox all fetch proof-carrying URLs now.
- Without the proof the server answers 403 with a JSON error body, which is what 'new Image()' (onerror) and pdf.js (fetch rejection) turned into 'could not read that image' / a PDF load error before this fix.

## Bug 3 — text and sticky notes

- Teacher picks the Text or Sticky tool -> clicks the canvas -> 'handlePointerDown'.
- Text/sticky branch (new): 'e.preventDefault()' suppresses the compatibility mousedown, so the browser's default focus change never runs; the draft opens ('setTextDraft'), the textarea mounts with 'autoFocus' and keeps focus.
- The user types; Enter commits ('commitTextDraft' -> 'sendElement' -> 'whiteboard-element' broadcast), Esc cancels ('cancelTextDraft'), clicking away blurs and commits (after the 150 ms guard window).
- Guard (new): if a blur arrives within 150 ms of the draft opening — a browser that did not suppress the compatibility mousedown — the blur handler ignores it and re-focuses the textarea instead of committing an empty draft.
- Pen/marker/shapes/lines/arrows/eraser never enter the text/sticky branch: pointerdown starts a drag as before.
