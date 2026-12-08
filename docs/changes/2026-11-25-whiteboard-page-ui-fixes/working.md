# Whiteboard page UI fixes — working notes (25 Nov 2026)

## What changed

Five small fixes: a '+' quick-add page button in the toolbar (moderator-only); server-side page renumbering on delete so the sidebar always reads Page 1..N; the import/export bubble split into an Import bubble and an Export bubble; the selected brush size (thin/medium/thick) now gets the same solid sky-blue selected state as the tool buttons; the page-delete window.confirm replaced by an in-app modal popup.

## Runbook (user runs on the Mac)

1. In backend/services/media-service: npm test — expect 316 (313 + 3 new renumber tests). Then restart the media-service (room.ts changed; without it, deletes keep the old gappy numbering).
2. In frontend: npm test — expect 399 (unchanged — no new frontend tests; no pure frontend logic changed).
3. In frontend: npm run build — the merge check, proving the new JSX (modal, bubbles, quick-add button) compiles.

## Two-tab checks

- Quick-add: as a moderator, click '+' in the toolbar — a page appears in the sidebar without opening it; the room does not switch to it. As a student, no '+' button is shown.
- Numbering: add pages to reach Page 1..4, delete Page 2 — the sidebar reads Page 1, Page 2, Page 3 on both tabs (the old Page 3 is now Page 2). Add another page — it is Page 4, no duplicate. Delete the current page — both tabs land on the first remaining page with the numbers still sequential.
- Bubbles: import (Image, PDF) and export (PNG, PDF, All pages PDF) are two separate rounded groups; all five buttons still work with the same file names.
- Brush size: tap Thin, Medium, Thick in turn — the active one is solid sky-blue, the others are the pale default; the drawn stroke width is unchanged.
- Delete popup: click the trash on a page — an in-app panel appears naming the page (no browser alert box). Cancel keeps the page; clicking the dark area around the panel also cancels. Delete removes it on both tabs and renumbers the rest.

## Known limits

- The text-size control has the same conflicting-class pattern the brush size had and was left untouched.
- The delete popup has no Escape-key close and no focus trap.
- The quick-add button does not switch to the new page.
