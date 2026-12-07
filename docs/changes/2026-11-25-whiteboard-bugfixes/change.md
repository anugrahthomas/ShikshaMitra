# Whiteboard bugfixes — add-and-select, board-file downloads, text/sticky drafts (25 Nov 2026)

Follow-up to the page-sidebar and page-UI-fixes changes. Three user-reported bugs, each diagnosed from the code before any fix. One server touch (add-and-select) and two frontend-only fixes. No new dependency, no protocol change (the add-page ack and broadcasts are unchanged in shape).

## Bug 1 — add page does not select it

### Root cause
The 'whiteboard-add-page' socket handler created the page and emitted only 'whiteboard-page-added'; it never switched the room. The handler comment even said so: 'Adding a page does not switch to it'. The client 'onAddPage' call just awaited the ack and ignored the returned page, so the room stayed on the old page after every add — from the toolbar '+' and from the sidebar alike, since both use the same handler.

### Fix (server-side, in the handler)
In 'backend/services/media-service/src/signaling/socket.ts', after creating the page the handler now calls 'room.switchWhiteboardPage(page.id)' and emits 'whiteboard-page-changed' with the new page's elements (empty), right after the 'whiteboard-page-added' emit. Every client follows through the existing 'whiteboard-page-changed' listener (engine line 822 into the 'whiteboardCurrentPageChanged' reducer), so no client change was needed and no client can disagree: one broadcast sequence carries the new page and the switch, in order.

Why server-side and not client-side (switch after the add ack): a client-side switch is a second round trip, and another moderator could switch pages in between — the creator's late switch would then yank the room. The server owns the current page, so it decides in the same handler.

PDF import is unchanged and already switched: 'whiteboard-add-pdf' creates its pages and switches the room to the first new page in its own handler, so an import still lands on the first PDF page. Add-page now matches that behaviour instead of contradicting it.

### Files
- 'backend/services/media-service/src/signaling/socket.ts' — handler comment, protocol comment, and the switch + broadcast after the page-added emit.
- 'backend/services/media-service/README.md' — the 'whiteboard-add-page' row now notes the switch.
- 'backend/services/media-service/tests/whiteboardElements.test.ts' — 1 new test (see Tests).

## Bug 2 — PDF and image cannot be added

### Root cause
The board-file download route requires room-membership proof, and the client never sent it. GET '/board-files/:id' (and GET '/chat-files/:id') answers 403 without '?roomId=' and '?socketId=' query params — that proof was added by the 24 Nov audit hardening, and the client was never wired to send it. Every board-file URL the browser fetches is built by 'boardFileHref' / 'chatFileHref', which returned the bare gateway path, and a grep of the frontend found no code anywhere that appends the query string.

So both imports failed at the same step, after the upload: 'handleImageFile' uploads the file (POST works), then 'loadImageSize(boardFileHref(url))' fetches the bare URL, gets a 403 JSON response instead of an image, and throws 'could not read that image' — the image element is never sent. 'handlePdfFile' uploads, then 'getPdfPageCount(boardFileHref(url))' asks pdf.js to fetch the same bare URL, gets the same 403, and the PDF is never imported. The same break also hit every board-image display (the asset effect's 'new Image()'), every PDF background render, the all-pages export loads, and chat image previews, audio/video playback and downloads, which use the same bare 'chatFileHref'.

The upload POST itself was checked and is sound: room + peer check (Bearer token matched to a peer by user id, guests by socket id), the 10 MB limit, and the magic-byte sniff (correct signatures for jpeg/png/gif/webp/pdf). The gateway was also checked: 'mediaProxy' forwards 'req.originalUrl' with the '/api/media' prefix stripped, and 'originalUrl' includes the query string, so the proof survives the gateway.

### Fix (client sends the proof)
- 'frontend/src/call/chatFiles.ts': new 'FileUrlProof' type ('{ roomId, socketId }'); 'chatFileHref(url, proof?)' appends '?roomId=' + encoded room + '&socketId=' + encoded socket when a proof is given, and returns the bare URL without one (so old call sites keep compiling and the server keeps refusing them).
- 'frontend/src/call/boardFiles.ts': 'boardFileHref' takes the same optional proof (the type is imported from chatFiles, the direction the existing import already goes).
- 'frontend/src/call/engine.ts': new 'boardFileHref(url)' and 'chatFileHref(url)' methods that append the live room id ('this.opts.roomId') and socket id ('socket.id'), read fresh on every call so a reconnected socket id is always current; without a socket they return the bare URL. Both are exposed through 'callActions' with the bare helper as the no-engine fallback.
- 'frontend/src/components/Whiteboard/Whiteboard.tsx': new 'fileHref' prop; all six 'boardFileHref' call sites (asset effect image load, asset effect PDF render, 'loadImageSize', 'getPdfPageCount', export-all image load, export-all PDF render) now call 'fileHref'.
- 'frontend/src/pages/CallPage.tsx': passes 'fileHref={(url) => callActions.boardFileHref(url)}' to the Whiteboard.
- 'frontend/src/components/Chat/ChatPanel.tsx': 'FileRow', 'FileAttachment' and the image lightbox now use 'callActions.chatFileHref' (the panel already calls 'callActions.deleteChatMessage' directly, so this matches its existing pattern); the 'chatFileHref' import is removed. No CallPage change for chat.

The server download routes are untouched: the audit's membership-proof rule stands, and the client now satisfies it instead of the server being relaxed.

### Files
- 'frontend/src/call/chatFiles.ts', 'frontend/src/call/boardFiles.ts', 'frontend/src/call/engine.ts', 'frontend/src/components/Whiteboard/Whiteboard.tsx', 'frontend/src/pages/CallPage.tsx', 'frontend/src/components/Chat/ChatPanel.tsx'.
- 'frontend/tests/boardFiles.test.ts', 'frontend/tests/chatFiles.test.ts' — 3 new tests each (see Tests).

## Bug 3 — text and sticky notes not working

### Root cause
The text/sticky overlay dismissed itself the instant it opened. Clicking the canvas with the text or sticky tool runs 'handlePointerDown', which opens the draft; the textarea mounts with 'autoFocus' and focuses during React's synchronous flush of the pointerdown event. The browser then dispatches the compatibility 'mousedown' for the same click, and its default action blurs the just-focused textarea (the canvas is not focusable, so focus has nowhere to go but the body). The textarea's 'onBlur={commitTextDraft}' fires with empty text, commits nothing, and closes the draft — mount and unmount happen inside one click, before a paint, so the user sees nothing and typing goes nowhere. Pen, shapes, lines and arrows never touch the overlay, which is why only text and sticky were broken.

The sidebar change was checked first and is not the cause: its change.md records that the canvas and the text-draft overlay were untouched (only wrapped in the new flex row), and the overlay code is identical to the original whiteboard build. This is an original defect, first hit now that text/sticky were actually tried.

### Fix (two layers, both in Whiteboard.tsx)
1. 'e.preventDefault()' in the text/sticky branch of 'handlePointerDown', before opening the draft. Cancelling pointerdown suppresses the compatibility mousedown and its focus change, so the textarea keeps the focus 'autoFocus' gave it. Pointer events (pointerup/move) still fire, so drawing tools are unaffected — the call sits inside the text/sticky branch only.
2. A narrow blur guard as defence in depth, for a browser that does not suppress the compatibility mousedown: the textarea's 'onBlur' now ignores a blur within 150 ms of the draft opening ('draftOpenedAtRef', stamped when the draft opens) and hands focus back to the textarea ('draftTextareaRef') instead of committing. After 150 ms a blur commits as before, so clicking away to place the text still works; Enter still commits directly and Esc still cancels (they call 'commitTextDraft' / 'cancelTextDraft', not the blur wrapper).

No server change: the text/sticky send path ('buildTextInput' / 'buildStickyInput', client validation, 'whiteboard-element' handler) was read end to end and is correct — the draft simply never stayed open long enough to use it.

### Files
- 'frontend/src/components/Whiteboard/Whiteboard.tsx' only (refs, the 'preventDefault' + timestamp in 'handlePointerDown', the textarea 'ref' + guarded 'onBlur').

## Tests

- Media-service: 1 new in 'tests/whiteboardElements.test.ts' (file now 56 tests), expected total 317 (316 + 1). The test pins the exact sequence the add-page handler performs at Room level: add a page, switch to it, the new page is current and starts empty. The handler itself has no socket harness anywhere in the project, so the handler sequence is covered by this Room-level test plus the two-tab check. No new Room field, so the 'bareRoom' helper needed no change.
- Frontend: 3 new in 'tests/boardFiles.test.ts' (file now 9 tests) and 3 new in 'tests/chatFiles.test.ts' (file now 10 tests), expected total 405 (399 + 6). Each set checks the proof query string is appended with the right names, the bare URL has no query string, and proof values are URL-encoded. Assertions use 'endsWith' on the path + query so the 'VITE_MEDIA_URL' env value cannot leak into them.
- No new frontend tests for Bug 1 (no logic changed on the frontend) or Bug 3 (canvas clicks, overlays and focus are not testable without a DOM setup, which this project does not have) — both are covered by the two-tab checks in working.md.

## Verification done on the assistant VM (not the Mac)

- Every changed region was read back after the edits: the socket handler + protocol comment, both href helpers, the engine methods + 'callActions' entries, all six Whiteboard 'fileHref' call sites, the pointerdown branch and the textarea with its blur guard, the three ChatPanel 'callActions.chatFileHref' sites, the CallPage prop, the README row, and all new tests. Brackets and JSX fragments close; no import was added that is not used and none was removed that still is (no 'boardFileHref' call remains in Whiteboard.tsx; no bare 'chatFileHref' call remains in ChatPanel.tsx).
- Written and unrun: the user runs the media-service suite, the frontend suite and the frontend build on the Mac (see working.md). The Mac build is what proves the new JSX, the engine methods and the CallPage/ChatPanel wiring.

## Deliberately left out / limits

- No change to the download routes' proof rule (deliberate: the audit added it; the client now satisfies it).
- No change to the file inputs (still 'hidden' + programmatic '.click()'): the chat panel uses the identical pattern and its picker opens, so the inputs were not the break; the failure was the download fetch, not the picker.
- The delete popup, the drawing toggle and the text-size control were not touched.
- The text overlay still has no focus trap and no Escape-key handling beyond the existing Esc-to-cancel.
