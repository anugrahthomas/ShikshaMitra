# Whiteboard: import/export bubble + collapsible page sidebar (25 Nov 2026)

Follow-up to the 25 Nov whiteboard build and the delete/export-all change. Frontend only — no media-service work, no protocol change, no new dependency. Two UI fixes: the import/export controls are grouped in one visibly separated bubble, and the horizontal page-tab strip is replaced by a collapsible page-list sidebar, because the strip took too much toolbar room and turned into a mess as pages were added.

## What changed (frontend/)

- src/components/Whiteboard/Whiteboard.tsx (now 1063 lines):
  - The page-tab strip (role tablist, horizontal, overflow-x-auto) is removed from the second toolbar row entirely.
  - A Pages toggle button takes its place at the start of that row. It reads Pages with a sky-blue count badge showing the number of pages, carries aria-expanded and aria-controls pointing at the sidebar, and flips the sidebar open or closed. It starts closed, so the board keeps its full width until the teacher opens the list.
  - The five import/export buttons (Image, PDF import, PNG, PDF, All pages PDF) now sit inside one bubble: a rounded-full container with a white/25 border and a white/5 background, role group, aria-label Import and export. The buttons themselves are untouched — same handlers, same disabled rules, same order, same smallButtonClass. The hidden file inputs stay outside the bubble, right after it.
  - The main area is now a flex row: the sidebar (when open) plus the canvas container. The canvas container changed from relative min-h-0 w-full flex-1 to relative min-h-0 min-w-0 flex-1 so it can shrink beside the sidebar without overflowing. The canvas and the text-draft overlay inside it are untouched.
  - The sidebar is an aside with id whiteboard-page-list, fixed width w-48 (192px), its own scroll (overflow-y-auto) for long page lists, a header with Pages plus the count and a close X, the page rows, and the moderator-only Add Page button at the bottom. Each row is the page name as a full-width button plus, on the current page only, the moderator-only trash button. Switching, deleting and adding call the exact same props as before (onSwitchPage, onDeletePage with the same window.confirm, onAddPage).
  - The sidebar open state is local useState (pagesOpen, default false). No Redux, no new reducer, so there is no callSlice export-list risk. Which page is current stays server state, as before.
  - deletePage now takes a page id and a page name instead of a page object, since the sidebar rows carry id and name. The confirm text is unchanged.
  - The footer note now says to open Pages in the toolbar to see the page list.
- src/call/whiteboardPages.ts (new, 42 lines): pure buildPageListRows(pages, currentPageId, isModerator) returns one WhiteboardPageRow per page with id, name, isCurrent, canSwitch, switchTitle and canDelete. The rules are the exact ones the old tab strip used: a moderator may switch to any page except the current one; a student gets canSwitch false everywhere with the title Only a host, co-host or teacher can switch pages; delete is allowed only for a moderator, only on the current page, and only when more than one page exists. The component renders what this function decides and holds no page logic of its own.
- src/pages/CallPage.tsx: untouched — it only wires the Whiteboard props, and no prop changed.

## Layout choice: alongside, not overlay

The sidebar sits beside the board as a flex sibling instead of floating over it, so it never covers any drawing while open. When hidden it is not rendered at all, so it takes zero board space — that is the point of the change. The trade-off is that on a narrow screen the open sidebar narrows the canvas (192px of it) while it is open; the canvas keeps min-w-0 so it shrinks instead of overflowing, and one tap on Pages or the sidebar X closes it again. An overlay would have kept the canvas full-width but covered the board whenever the list was open, which is worse for a list a teacher opens while drawing.

## Tests

- tests/whiteboardPages.test.ts (new): 9 tests for buildPageListRows — moderator can switch a non-current page; the current page is marked and cannot be switched; a student cannot switch any page and sees the moderator-only title; a moderator can delete the current page with more than one page; cannot delete the only page; a student cannot delete; a non-current page is never deletable; no pages gives no rows; an unknown current page marks nothing current and allows no delete. Frontend total as written: 399 (390 plus 9).
- No component/DOM tests: there is still no testing-library setup, so the sidebar open/close toggle, the bubble markup and the row rendering are untestable here and are covered only by the two-tab checks in working.md. The toggle is plain local useState, and the sidebar renders directly from the tested rows.

## Verification done on the assistant VM (not the Mac)

- Every changed file was read back end to end after the edits: the toolbar rows, the bubble, the sidebar markup, the flex wrapper close, the footer, the import, the pagesOpen state, the pageRows const and the deletePage signature. All brackets and JSX fragments close; no import was added that is not used and none was removed that still is (Plus, X and Trash2 are all still used; WhiteboardPage is still the pages prop type).
- Written and unrun: the user runs npm test and npm run build on the Mac. The Mac build is what proves the new JSX and the whiteboardPages import.

## Deliberately left out / limits

- The sidebar starts closed every time the whiteboard is opened; the open state is not persisted (local useState, reset on unmount).
- The canvas element and text-draft overlay kept their previous indentation inside the new flex wrapper (they sit one level deeper than their indent suggests). Cosmetic only; JSX does not care.
- No page reordering, no page rename, no drag-to-reorder — the sidebar only lists, switches, adds and deletes, exactly what the tab strip did.
- The Drawing on/paused toggle stays in the toolbar next to Pages; it is a moderation control, not a page control, so it did not move into the sidebar.
