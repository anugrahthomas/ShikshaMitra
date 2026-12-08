# Whiteboard delete page + export all pages — explained (25 Nov 2026)

## Why delete needs no new state handling

Deleting a page looks like a new feature, but the room already knows how to handle it: when the room switches page, the server sends the full page list and the new page with its elements, and the client already handles both messages. The delete contract reuses exactly those two messages, so the client treats a delete as a switch to the first remaining page. The only delete-specific client logic is the button, the confirm, and the emit. Reusing the path also means a delete that arrives from another moderator's tab works identically to one started locally.

## Why both broadcasts fire on every delete

The pages-set carries the removal, and the page-changed re-asserts the current page the room is already on, which is a harmless no-op for clients when the deleted page was not current. Firing both unconditionally keeps the handler simple and the client convergent in either order: pages-set first falls back then page-changed fills in the elements; page-changed first sets the new page, then pages-set sees the current page still present and leaves the elements alone.

## Why the page-changed payload was not extended

The brief allowed extending it if it did not carry the new page's elements, but the audit showed it already does: the switch-page handler emits pageId plus the full element list of the new page. Nothing on the frontend contract changed.

## Why the last page cannot be deleted

The board model always has a current page: every handler and the join ack assume at least one page exists, and ensureWhiteboardState rebuilds a single Page 1 if the list is ever empty. Deleting into zero pages would break that invariant, so the server refuses it rather than letting the client work around it. The trash button hides on a single page for the same reason: offering a button that can only fail would be noise.

## Why the trash is on the active tab only

A page tab is also the switch control, and the active tab is disabled (clicking it would switch to the page you are already on). Putting the trash beside the active tab keeps it visible exactly where the moderator is looking, and away from the tabs they might click to switch — a stray click deletes nothing without the confirm anyway.

## Why the undo and redo purge matters

Redo already skips entries whose page is gone, and undo already skips entries whose element is gone, so a stale entry would be skipped, not applied. The purge matters because it keeps the stacks honest: without it, a socket that undoes after a delete would silently burn through stale entries and land on an older action than the user expects. Filtering by pageId at delete time means the next undo is the user's most recent surviving action. A later undo can never resurrect a deleted-page element.

## Why export-all fetches a snapshot instead of switching pages

Only the current page's elements live in the client. The obvious way to render the other pages — switch to each one, render, switch back — would broadcast every switch to the whole room and yank everyone around the board. The get-whiteboard-board snapshot gives every page at once with no broadcast, so the export is invisible to the room. The snapshot is a read, not a sync event, on purpose: it returns the same stored element objects the join ack gives, per page, with no broadcast and no state change.

## Why a failed asset aborts everything

A PDF with a blank page where an image should be, or a missing PDF background, looks like a bug in the board itself — worse than no file at all, because the user might share it. So assets load before any PDF page is built, and the first failure stops the export with the page named. The download only happens after every page has rendered, so there is no point at which a partial file exists.

## Why board files are left in place on delete

A file can be referenced by elements on more than one page (the same image placed twice), so deleting the file when one page goes would break the other page. Room close is the single point where every file is known to be unreferenced, and the existing cleanup already handles it.

## Why 2x rendering

The PNG export already renders at twice the board size, and the PDF export scales the image back down to board size in the document. Rendering the all-pages PDF the same way keeps text and thin strokes sharp at print size for no extra complexity: the same shared renderer, the same canvas size, the same addImage call.
