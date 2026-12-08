# Whiteboard: page UI fixes — quick-add, numbering, split bubbles, brush-size colour, delete popup (25 Nov 2026)

Follow-up to the page-sidebar change. Five small fixes, one server touch (page numbering) and four frontend-only.

## Fix 1 — quick-add page button

- Whiteboard.tsx, second toolbar row: a '+' button (Plus icon) right after the Pages toggle, moderator-only, calling the same onAddPage prop as the sidebar's Add Page button. One click from the toolbar, no need to open the sidebar. The sidebar's Add Page button is unchanged. Students see no button.

## Fix 2 — page numbering

- The defect: page names are assigned at creation as 'Page ' + (count + 1) — the add-page default in validation.ts (defaultWhiteboardPageName) and the PDF import in Room.addWhiteboardPdfPages — but deleteWhiteboardPage spliced the page out without renumbering. Deleting Page 2 of [Page 1, Page 2, Page 3] left [Page 1, Page 3] (a gap), and the next add computed 'Page ' + (2 + 1) = 'Page 3' (a duplicate).
- The fix is server-side, in Room.deleteWhiteboardPage (room.ts): after the splice, every remaining page whose name matches 'Page <number>' is renamed to 'Page ' + (index + 1). The server is the single source of truth for names, and the delete handler already broadcasts whiteboard-pages-set with the full renamed list to every client, so all clients agree with no client change. Custom names (anything not 'Page <number>', e.g. 'Notes' from the optional name payload) are left alone, and PDF backgrounds are untouched — the pdf element's page field is the PDF's own 1-based page number, not the board name.
- Why not client-side display numbers: deriving the number from position in the sidebar would have left the delete popup, export filenames and error messages using the server name ('Page 3') while the sidebar showed '2' — three truths instead of one.
- Why renumber-on-delete is enough: with the invariant restored after every delete, add appends 'Page ' + (length + 1) and PDF import appends sequentially, so no new page can collide. Rooms are in-memory, so no room can carry a pre-fix gap across the restart that ships this change.
- README.md: the delete-whiteboard-page row now notes the renumbering.

## Fix 3 — separate Import and Export bubbles

- Whiteboard.tsx: the single 'Import and export' bubble is now two bubbles with the same styling — Import (Image, PDF import) and Export (PNG, PDF, All pages PDF). Same buttons, same handlers, same disabled rules; the hidden file inputs stay outside both bubbles.

## Fix 4 — colour on the selected brush size

- The defect: the thin/medium/thick buttons carried both bg-white/10 and bg-sky-600 in the class string when active ('... bg-white/10 ... ' + (active ? 'bg-sky-600' : '')). With two conflicting background classes Tailwind does not guarantee which wins, so the selected size was hard to tell apart.
- The fix uses the same mutually exclusive pattern as toolButtonClass: the active button gets bg-sky-600 and no bg-white/10; inactive buttons get bg-white/10. Sizes and what they draw are unchanged.
- The text-size control has the identical latent pattern and was left untouched (out of scope for this change).

## Fix 5 — delete-page popup

- Whiteboard.tsx: the sidebar trash button no longer calls window.confirm. It sets a local deleteTarget ({ id, name }), which renders an in-app modal: dark overlay (click it to cancel), a panel naming the page ('Delete Page 2 for everyone?'), the note that it removes the page and everything on it for everyone and cannot be undone, Cancel and red Delete buttons. Delete calls the same onDeletePage prop; Cancel or overlay click just closes. No window.confirm anywhere in the page-delete flow (verified: zero occurrences in Whiteboard.tsx). The chat-delete confirm is untouched.

## Files changed

- backend/services/media-service/src/mediasoup/room.ts — renumber loop + doc comment in deleteWhiteboardPage. No new field, so the bareRoom test helper needed no change.
- backend/services/media-service/README.md — one clause in the delete-whiteboard-page row.
- backend/services/media-service/tests/whiteboardElements.test.ts — 3 new tests (file now 55 tests).
- frontend/src/components/Whiteboard/Whiteboard.tsx (now 1121 lines) — quick-add button, two bubbles, width-button class, deleteTarget state + confirmDeletePage + modal, trash onClick.

## Tests

- Media-service: 3 new, expected total 316 (313 + 3). Delete renumbers the remaining pages; a page added after a delete never reuses a number (simulates the handler's default-name computation); delete leaves custom names alone and re-sequences the numbered ones.
- Frontend: no new tests. No pure logic changed on the frontend — the row builder, reducers and export helpers are untouched, and there is no component/DOM testing setup (no testing-library), so the buttons, bubbles, size highlight and popup are covered by the two-tab checks in working.md.

## Verification

- Read back every changed region on the Mac (room.ts delete method, Whiteboard.tsx toolbar/sidebar/modal, the new tests); grep confirmed zero window.confirm in Whiteboard.tsx, two aria-label bubbles (Import, Export), and the Plus icon used twice (sidebar Add Page + quick-add).
- Unrun on the Mac: media-service suite, frontend suite, frontend build — the user runs them (see working.md).

## Deliberately left out / limits

- No page reorder or rename; no undo of a page delete.
- The text-size control shares the width control's old conflicting-class pattern and was left as is.
- The modal has no Escape-key close (Cancel button + overlay click close it) and no focus trap.
- The quick-add button does not switch to the new page (same as the sidebar Add Page button — adding never switches).
