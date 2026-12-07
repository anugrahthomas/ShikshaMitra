# Interactive Whiteboard — how to run and check it

## Steps (user runs these, in this order)

1. In frontend, install FIRST — this picks up pdfjs-dist and jspdf. Without it the build and the new tests fail on missing modules:
     cd frontend && npm install
   Expect: pdfjs-dist and jspdf install. Do this before anything else.
2. In the media-service, run the tests, then restart it (socket.ts, room.ts, validation.ts, boardFiles.ts, config.ts, index.ts changed):
     cd backend/services/media-service && npm test
   Expect: 306 tests pass.
   Then restart the media-service (for example via npm run dev:all, or restart that service alone).
   Note: tsc -p on the media-service shows 10 pre-existing errors, identical on the pre-change baseline — they are not caused by this change, so do not chase them here.
3. In frontend, run the tests, then the build (the merge check — this is where the ?url worker import and the pdf.js/jsPDF types are proven):
     cd frontend && npm test && npm run build
   Expect: 381 tests pass, then the build succeeds.

## Two-tab checks (one per feature)

1. Draw, shape, text, sticky, image: open the whiteboard from Controls (Pen) in both tabs. Draw a pen stroke on tab A and watch it appear on tab B. Draw a rect, an ellipse, a line and an arrow on tab A; each appears on tab B. Add a text note (Enter commits) and a sticky note on tab A; both appear on tab B. Upload an image on tab A; it appears centred on tab B.
2. Marker: draw with the marker tool and confirm it renders translucent on both tabs (the board behind it shows through), unlike the pen.
3. Undo/redo: draw two strokes on tab A, undo once — only your own last element disappears, on both tabs. Redo — the same element comes back in place. Draw on tab B, then undo on tab A — tab B's element stays (undo is own-actions-only).
4. Eraser: draw a stroke, drag the eraser across it, release — the whole stroke disappears on both tabs. As a student, try to erase the teacher's stroke — it stays. A teacher can erase any element.
5. Pages: as the teacher, switch to Page 2 from the page tabs — both tabs follow together. Draw on Page 2, switch back to Page 1 — Page 1 is unchanged. Add a page (moderator-only) — it appears on both tabs with the server-chosen name. Students see the tabs disabled.
6. Drawing switch: as the teacher, turn off student drawing. A student tab shows Drawing is paused by the teacher and its tools are disabled; a student stroke attempt is rejected. Turn drawing back on and the student can draw again.
7. PDF background: as the moderator, import a small PDF (a few pages). Each page renders as a background on both tabs, and annotations drawn on top appear on both tabs. Draw on a PDF page, switch pages, come back — the annotations are still there.
8. Export: with a page drawn on, export PNG and export PDF. Both downloads match the current page as seen on screen (PDF background first, then elements in order). Export is current-page-only by design.

## If something fails

- Frontend build or tests fail on missing modules: step 1 (npm install in frontend) was skipped or did not complete — run it first, then retry.
- New whiteboard events do nothing: the media-service was not restarted after step 2 — restart it.
- PDF page never renders: check the PDF uploaded through the board-files route (moderator-only upload) and that the tab can reach the board-file URL; each client renders the PDF page itself from that shared URL.
