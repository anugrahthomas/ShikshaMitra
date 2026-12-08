# Whiteboard bugfixes — runbook (25 Nov 2026)

Three fixes in one change (see change.md for the root causes): add-page now selects the new page for the whole room; board/chat file downloads now carry the room-membership proof the server requires, so images and PDFs import again; the text/sticky overlay no longer dismisses itself the moment it opens.

## Runbook

1. In 'backend/services/media-service': 'npm test' — expect 317, then restart the media-service ('socket.ts' changed; without the restart, adding a page still leaves the room on the old page).
2. In 'frontend': 'npm test' — expect 405, then 'npm run build'.

## Two-tab checks

Bug 1 — add and select:
- From the toolbar '+' button, add a page: both tabs land on the new blank page at once, and the sidebar marks it current.
- From the sidebar Add Page button, same result.
- Switch to an older page, then add another: both tabs move to the newest page.

Bug 2 — PDF and image import:
- Import an image (Image button, pick a jpg/png): it appears centred on the current page on both tabs, with no red error line.
- Import a multi-page PDF (PDF button, pick a PDF): one new board page per PDF page appears, and both tabs land on the first new page with the PDF rendered as the background.
- In the chat, share an image: the inline preview renders (it was broken by the same missing proof) and the download link works; share a PDF or audio file and check its row plays/downloads.
- Export all pages to PDF with an image page and a PDF-background page in the board: the export completes with both rendered (it loads the same proof-carrying URLs).

Bug 3 — text and sticky notes:
- Select the Text tool, click the board: the typing box stays open and focused — type a sentence, press Enter, and the text appears on both tabs.
- Click the board with the Text tool and then click elsewhere on the board without typing: nothing is placed (blur with empty text commits nothing).
- Select the Sticky tool, click, type a note, press Enter: the sticky appears on both tabs in the chosen colour.
- Press Esc while typing: the draft is discarded, nothing is placed.
- Pen, shapes and the eraser still work as before (the pointerdown change touches the text/sticky branch only).

## If something still fails

- Adding a page selects it on one tab but not the other: the media-service was not restarted after the change (the old handler is still running).
- Image/PDF import still shows an error: read the red error line under the toolbar — 'could not read that image' or a PDF load error after the fix means the download is still refused; check the media-service is the restarted one and the gateway is up (the proof travels as '?roomId=' + '&socketId=' on the file URL).
- Text box still vanishes on click: the browser did not suppress the compatibility mousedown — note which browser it is; the 150 ms blur guard is the fallback, and a browser that defeats both needs the guard window revisited.
