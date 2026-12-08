# Interactive Whiteboard — flow

## State held where

- Media-service Room: whiteboardPages (list of id and name, default Page 1), whiteboardCurrentPageId, whiteboardDrawingEnabled (default true), and per-page element arrays. Per-socket undo/redo stacks (capped 100 per socket) live on the Room, keyed by socket id, and are dropped when the peer leaves. Only the CURRENT page's elements are ever sent to clients; other pages live server-side only.
- Frontend Redux (callSlice): whiteboardElements (current page only), whiteboardPages, whiteboardCurrentPageId, whiteboardDrawingEnabled (default true), whiteboardOpen. joinStarted resets whiteboard state; the join ack repopulates it.
- All coordinates are normalised 0-1 against the 960x540 board, so every tab renders the same layout whatever its window size.

## Element lifecycle

  Peer draws (pen/marker/shape/line/arrow): pointer-down starts a draft,
  pointer-move updates the local draft only, pointer-up commits
    | text/sticky: overlay textarea, Enter or blur commits, Esc cancels
    | image: upload first, then a committed element; PDF: see below
    v
  Client validates the input (whiteboard.ts), then sends one
  whiteboard-element { pageId, element } and waits for the ack
    | server validates again (parseWhiteboardElementInput), checks the
    | drawing gate and the page, stamps id/by/at, appends to the page
    | (500 cap, oldest dropped), pushes the action onto the sender's
    | undo stack, broadcasts whiteboard-element to the room incl. sender
    v
  Every client appends it (dedup by id, ignores other-page elements)
  and the shared renderer (boardRender.ts) redraws the page in full:
  PDF background first, then elements in array order.

  Legacy stroke path: whiteboard-stroke is still accepted server-side
  (optional tool, drawing-gated) and broadcasts BOTH whiteboard-element
  and the legacy whiteboard-stroke. The frontend no longer listens for
  whiteboard-stroke — the element broadcast is the single render path.

## Erase

  Peer drags the eraser: pointer-up commits one whiteboard-erase
  { pageId, points } (the drag path)
    | server hit-tests every element on the page against the path
    | (WHITEBOARD_ERASE_THRESHOLD = 0.02, distancePointToSegment)
    | and applies the ownership rule: students erase only their own
    | elements, moderators any. A PDF background's bounding box is the
    | whole page, so any eraser point hits it — but the ownership rule
    | already protects it from student erases (its author is the
    | importing moderator).
    v
  Server removes the hit elements, broadcasts
  whiteboard-elements-removed { pageId, ids }, clients drop them.
  Erase is whole elements only, never partial strokes.

## Undo / redo

  Peer: whiteboard-undo (no payload)
    | server pops the sender's own undo stack only — never another
    | user's work — removes that element from its page, pushes the
    | action onto the sender's redo stack, broadcasts
    | whiteboard-elements-removed
    v
  Peer: whiteboard-redo restores the same element id at the same index
  and broadcasts whiteboard-element.
  Undo of a clear is out of scope (clear is not pushed onto the stack).
  Undo is impossible after leave/rejoin: the stacks are keyed by socket
  id and are dropped when the peer leaves.

## Clear

  Moderator: whiteboard-clear
    | server clears the CURRENT page only (other pages untouched)
    | and broadcasts whiteboard-cleared { pageId, by, at }
    v
  Clients clear that page only if it is their current page.

## Pages

  Moderator: whiteboard-add-page { name? }
    | server names the page when no name is given, appends it to
    | whiteboardPages, broadcasts whiteboard-page-added
    v
  Moderator: whiteboard-switch-page { pageId }
    | server sets whiteboardCurrentPageId and broadcasts
    | whiteboard-page-changed { pageId } with the new page's elements
    | -> every tab follows together; clients replace their element
    | list with the new page's elements. Students cannot switch (their
    | tabs are disabled); page delete does not exist in v1.
  New joiners get whiteboardPages, whiteboardCurrentPageId and the
  current page's elements in the join ack (and in admitted).

## Drawing switch

  Moderator: set-whiteboard-drawing { enabled }
    | server sets whiteboardDrawingEnabled, broadcasts
    | whiteboard-drawing-changed { enabled }
    v
  Students see Drawing is paused by the teacher and their tools are
  disabled; the server also rejects their element sends while off.
  Moderators are not gated by the switch.

## PDF flow

  Moderator picks a PDF in the whiteboard toolbar
    | client renders it LOCALLY with pdf.js (pdfRender.ts) to learn the
    | page count — nothing is sent to the server yet
    v
  Client uploads the file: POST /api/media/board-files
  (Bearer token when logged in; images and PDF only, 10 MB max)
    | server stores it under ./uploads/board-files, returns 201
    | { ok, file } — and sends NO chat broadcast (unlike chat files)
    v
  Client sends whiteboard-add-pdf { url, pageCount }
    | server validates (page count 1-50), creates one page per PDF
    | page, each with a pdf element { url, page } as its background,
    | broadcasts whiteboard-pages-set with the new page list
    v
  Every client switches to the new pages as the teacher drives them;
  each client renders the PDF page ITSELF from the shared board-file
  URL (GET /board-files/:id, membership proof) via pdfRender.ts,
  fit and centred on white, then draws annotations on top.
  Board files are cleaned up with the room: removeBoardFile and
  cleanupRoomBoardFiles run from all five cleanupRoomFiles call sites.

## Image flow

  Any peer uploads an image (POST /board-files, same route as PDF)
    | client fits it into the board (fitImageIntoBoard: centred,
    | aspect kept, max 80 percent of the board) and sends one
    | whiteboard-element { type: image, x, y, w, h, url }
    v
  Broadcast like any other element; the renderer draws it from the
  cached image. Images are place-only in v1 — no dragging afterwards.

## Export

  Peer: Export PNG or Export PDF (current page only)
    | the same shared renderer (boardRender.ts) draws the page to an
    | offscreen canvas at 2x for PNG; for PDF, jsPDF is dynamically
    | imported inside the handler and the canvas image is placed on
    | the page. Both match what the room sees.
    v
  Export is current-page-only by design: only the current page's
  elements exist in Redux, and switching pages to render the others
  would broadcast a page change to the whole room.
