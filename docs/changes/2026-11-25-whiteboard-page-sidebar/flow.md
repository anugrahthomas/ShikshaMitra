# Whiteboard page sidebar + import/export bubble — flow (25 Nov 2026)

## Opening the board

1. The teacher opens the whiteboard from the call controls, as before.
2. The toolbar shows the drawing tools in the first row and, in the second row, the Pages button with a count badge, the drawing on/paused toggle, and the import/export bubble. There is no page-tab strip any more, so the toolbar is one row shorter than it was.
3. The sidebar starts closed. The board fills the full width.

## Using the page list

1. The teacher clicks Pages. The sidebar opens on the left of the board, listing every page vertically with the current page marked in blue. The header shows the page count.
2. The teacher clicks a page name. The same switch-page call the old tabs used runs: the server moves the whole room, and every tab — including the teacher's own — lands on that page with its elements. The sidebar marks the new page current.
3. The teacher clicks the Page button at the bottom of the sidebar. A blank page is added and appears at the bottom of the list on every tab.
4. The teacher clicks the trash icon next to the current page. A confirm asks to delete that page for everyone. On confirm, the server deletes it and moves the room to the first remaining page; every tab follows. On cancel, nothing changes.
5. The teacher clicks Pages again, or the X in the sidebar header. The sidebar closes and the board takes the full width back. It stays open until closed — switching pages does not close it.

## Students

1. A student sees the same sidebar and the same page list, with the current page marked.
2. The student's page buttons are disabled, with the title saying only a host, co-host or teacher can switch pages. No trash icon appears for a student, and no Add Page button.
3. When the teacher switches pages, the student's board follows and the student's sidebar (if open) marks the new page current.

## Import and export

1. The bubble in the second toolbar row holds Image, PDF import (moderator only), PNG, PDF and All pages PDF, in that order.
2. Each button works exactly as before the change: image import places the image on the current page, PDF import adds one board page per PDF page (and the new pages appear in the sidebar list), PNG and PDF export the current page, All pages PDF exports the whole board as one PDF.
3. Nothing about the exports changed — only where the buttons sit.

## Narrow screens

1. On a narrow window the sidebar still opens beside the board, 192px wide, and the board narrows to fit. The canvas shrinks instead of overflowing.
2. With many pages the sidebar scrolls internally; it never grows past the board height.
3. Closing the sidebar returns the full width to the board.
