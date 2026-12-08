# Whiteboard delete page + export all pages — how to run and check it (25 Nov 2026)

## Runbook (user runs these, in this order)

1. In backend/services/media-service: npm test — expect 313 tests to pass (306 before this change, 7 new in tests/whiteboardElements.test.ts).
2. Restart the media-service (socket.ts and room.ts changed). Without it, both new buttons fail with the ack error.
3. In frontend: npm test — expect 390 tests to pass (381 plus 9).
4. In frontend: npm run build — the merge check, where the new props, the Files icon import and the jsPDF calls are proven.

Note on the media-service typecheck: the whiteboard change added no new type errors in the earlier 25 Nov run, which showed 10 pre-existing errors elsewhere (for example WaitingReason unresolvable, BreakoutSessionView or null). If the count differs from that baseline, the difference is the thing to look at.

## Two-tab checks

1. Delete a middle page: as the teacher, add three pages with a different drawing on each. Delete the middle page — both tabs follow to the same page, and the other two pages keep their drawings.
2. Delete the current page: make Page 3 current and delete it — both tabs land on the same replacement page (the first remaining page) with its drawing intact. Then switch to Page 2 and delete it — both tabs land back on Page 1.
3. Try to delete the last page: with one page left the trash icon is gone. The server also refuses a last-page delete if one is ever attempted.
4. Cancel the confirm once and check nothing changes. Delete as a student: a student tab shows no trash icon on any tab.
5. Export all pages to PDF: draw different things on two or three pages, including a page with a PDF background and one with an image. Click All pages PDF. One file downloads named whiteboard-all-pages.pdf with one page per board page, in order, each matching what the room sees. Check the room did NOT switch pages during the export — the other tab stays on its page throughout.
6. Export failure: if an image or PDF background fails to load, the export must show an error naming the page and download nothing — no partial PDF.
7. Regression: PNG and PDF buttons still export the current page only, with the same names as before (whiteboard-page-1.png and whiteboard-page-1.pdf).

## If something fails

- Delete or export-all fails with an ack error or a timeout: the media-service is not running the server half — restart it with the server change in place.
- Build fails on the Files icon or a jsPDF call: report the exact error; the icon and the addPage/output calls are the new surface here.
- Export-all downloads a blank or single-page PDF: report it with how many board pages existed; the snapshot or the page loop is the suspect, not the current-page export.
