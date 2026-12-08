# Whiteboard page sidebar + import/export bubble — how to run and check it (25 Nov 2026)

Frontend only. No media-service change, so no restart is needed.

## Runbook (user runs these, in this order)

1. In frontend: npm test — expect 399 tests to pass (390 before this change, 9 new in tests/whiteboardPages.test.ts).
2. In frontend: npm run build — the merge check, where the new JSX and the whiteboardPages import are proven.

## Two-tab checks

1. Toolbar is shorter: open the whiteboard — the horizontal page-tab strip is gone. The second toolbar row now starts with a Pages button carrying a count badge (1 with a fresh board). The import/export buttons sit together inside one rounded bubble with its own border, separate from the drawing tools.
2. Open and close the sidebar: click Pages — a page list slides in on the left with the current page marked in blue and the page count in the header. Click Pages again, or the X in the sidebar header — it closes and the board takes the full width back.
3. Switch pages from the sidebar: as the teacher, add three pages with a different drawing on each. Open the sidebar on one tab, click Page 2 — both tabs move to Page 2 and the sidebar marks it current. Click Page 3 — both tabs follow.
4. Add a page: click the Page button at the bottom of the sidebar — a new page appears at the bottom of the list on both tabs.
5. Delete a page: with three pages, make Page 2 current and click the trash icon next to it in the sidebar — confirm — both tabs land on the same replacement page (the first remaining page). The trash icon shows only on the current page, and only for a moderator; a student tab sees no trash icon and its page buttons are disabled.
6. Try to delete the last page: with one page left the trash icon is gone (the server also refuses a last-page delete).
7. Bubble regression: import an image from inside the bubble, import a PDF (moderator), export PNG, export PDF, export All pages PDF — all five still work exactly as before, with the same file names.
8. Narrow window: shrink the browser window to phone width, open the sidebar — the list stays readable and scrolls if there are many pages, the board narrows but does not overflow, and closing the sidebar gives the board its width back. Add eight or nine pages and check the sidebar scrolls instead of growing past the screen.
9. Regression: drawing, undo/redo, clear, the drawing on/paused toggle and closing the whiteboard all still work as before.

## If something fails

- npm test fails in whiteboardPages.test.ts: the pure row rules are the suspect — report the failing test name; the sidebar renders directly from those rows, so a wrong row is a wrong sidebar.
- npm run build fails on the Whiteboard component or the whiteboardPages import: report the exact error; the new JSX and the new import are the only new surface here.
- The sidebar opens but shows no pages, or the current page is not marked: report it with how many pages existed; the rows come from buildPageListRows, and the current page id comes from the same Redux state as before.
- Switching from the sidebar does nothing on the other tab: the switch still goes through the same onSwitchPage path as the old tabs, so check the media-service is running — but nothing server-side changed in this change.
