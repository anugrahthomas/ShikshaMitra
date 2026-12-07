# Whiteboard page UI fixes — flow (25 Nov 2026)

## 1. Quick-add a page

Moderator clicks '+' in the toolbar (next to Pages) -> Whiteboard calls the onAddPage prop -> engine emits whiteboard-add-page with no name -> the handler names it 'Page ' + (page count + 1) and broadcasts whiteboard-page-added -> every client appends the page to its list. The room stays on the current page; the sidebar does not need to be open.

## 2. Delete a page, renumbered

Moderator clicks the trash on the current page row in the sidebar -> Whiteboard sets deleteTarget -> the modal opens. Cancel (or overlay click) clears deleteTarget and nothing happens. Delete calls onDeletePage -> engine emits delete-whiteboard-page -> Room.deleteWhiteboardPage splices the page, renames the remaining 'Page N' pages to their new positions, purges undo/redo entries for the deleted page, and returns the new current page id -> the handler broadcasts whiteboard-pages-set (renamed list) and whiteboard-page-changed (new current page + its elements) -> every client shows Page 1..N with no gaps.

## 3. Import / export bubbles

No flow change: the Image and PDF buttons sit in the Import bubble; PNG, PDF and All pages PDF sit in the Export bubble. Same handlers, same disabled rules, same filenames.

## 4. Brush size

Moderator or student taps Thin, Medium or Thick -> Whiteboard setWidth updates the width state (and widthRef for the pointer handlers) -> the tapped button renders with bg-sky-600, the other two with bg-white/10. Strokes, shapes and lines draw at the chosen width as before.

## 5. Delete popup

Trash click -> deleteTarget set -> modal renders (overlay + panel). Confirm -> confirmDeletePage clears deleteTarget first, then calls onDeletePage (flow 2). Cancel / overlay click -> deleteTarget cleared, no server call. Only one popup can exist at a time because deleteTarget holds a single page.
