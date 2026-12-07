# Whiteboard page sidebar + import/export bubble — explained (25 Nov 2026)

## The problem

The whiteboard had two layout problems. First, the import and export buttons (image import, PDF import, PNG, PDF, All pages PDF) sat in the toolbar mixed in with the drawing tools, so they read as five more tools rather than one file group. Second, the pages were a horizontal strip of tabs across the toolbar: every new page made the strip longer, it wrapped and scrolled, and it ate a whole toolbar row before anyone had drawn anything.

## Fix 1: the bubble

The five import/export buttons now sit inside one rounded container — a pill with its own border and a slightly different background from the toolbar — so the eye reads them as one group, separate from the pens, shapes and undo buttons. Nothing inside the bubble changed: same buttons, same order, same behaviour, same file names on export. It is purely a grouping change, which is why no server or export code was touched.

## Fix 2: the page sidebar

The tab strip is gone. In its place is a Pages button in the toolbar with a badge showing how many pages exist, which opens and closes a separate list on the left of the board. The list is vertical, so ten pages take ten short rows instead of a wrapping strip, and it scrolls if the list gets long. It holds everything the strip did — switch pages, add a page, delete the current page — in the same place, with the same rules: only a host, co-host or teacher can switch, add or delete, and deleting still asks for confirmation first. Students see the list but cannot use it, exactly as before.

The sidebar sits beside the board rather than floating over it, so it never covers anyone's drawing while it is open. When it is closed it is not rendered at all, so it takes no space — the board gets its full width back. That is the whole point: the pages only take room when someone is actually looking at them. The trade-off is that on a narrow screen the open sidebar narrows the board while it is open; closing it with one tap gives the width back.

## Why a new helper file

The rules for what each page row can do (who may switch, who may delete) used to live inside the tab markup. They now live in a small pure function, buildPageListRows, in src/call/whiteboardPages.ts, and the sidebar only renders what that function returns. The reason is testing: there is no component-testing setup in this project, so the only way to test the sidebar's rules is to pull them out into a function that can be tested without a browser. The nine new tests cover exactly those rules — moderator versus student, current versus other page, one page versus many.

## What did not change

The server did not change at all. Page switching, adding and deleting still go through the same calls as before, so every tab still follows the teacher. The exports did not change. The drawing tools, undo/redo, clear and the drawing on/paused toggle did not move or change behaviour — the toggle stays in the toolbar because it is a moderation control, not a page control.
