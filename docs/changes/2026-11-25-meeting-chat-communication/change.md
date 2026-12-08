# Meeting Chat and Communication — Change

Date: 25 November 2026
Scope: meeting chat in the last project — public group chat, private 1:1 chat, file and image sharing, emoji, timestamps, notifications, moderation by delete, and chat history. No change to waiting-room, polls, whiteboard, breakout rooms, recording, attendance, or subtitles except where a shared file is named below.

## What changed and why

Chat already existed in pieces, but it had gaps that showed up in normal use: a sent message could fail without telling the sender, a late joiner saw an empty panel, a reconnect wiped the chat, there was no way to remove a message, and there was no emoji picker. This change closes those gaps and tidies the chat panels, without adding a host chat switch, a chat permission, or a message store that survives a room closing.

## Audit findings, per item

1. Public group chat — existed. Media-service relay; any admitted peer including guests can send; waiting users are blocked by the socket choke. Gaps found: no local echo, and text-send failures were silently swallowed.
2. Private 1:1 chat — existed (Module 6). Acked private-message relay restricted to two peers in the same room, sender echo, per-thread unread badges, departed-peer threads stay read-only. Text only, no file sharing in direct messages.
3. File attachments — existed. HTTP upload via the gateway, 10 MB limit, MIME allowlist, magic-byte sniff, random-UUID names, images preview inline, downloads keep the original name, files are deleted when the room closes. Gaps found: the client allowlist lacked two legacy Office MIMEs the server allows, xls and ppt; the client never sent the caption the server accepts.
4. Image sharing — existed. Inline preview for jpeg, png, gif and webp, max-h-48 thumbnail, click opened a new tab.
5. Emoji support — was missing. Typing a unicode emoji worked, but there was no picker in any composer. The 10-emoji reaction tray on video tiles is a separate feature, not chat emoji.
6. Message timestamps — existed. Server-stamped epoch-ms field at, shown as HH:MM under every bubble.
7. Message notifications — existed. Unread badge, plus 1 per non-own message while the panel is closed, clears on open, 99+ cap; per-thread direct-message unread. Gaps found: unread grew unbounded while the message list caps at 100; the direct-message badge was uncapped and only visible inside the People panel, so a direct message arriving while People is closed had no visible signal.
8. Chat permissions — only room membership plus the waiting choke existed. No chat-specific permission, no per-user chat mute, guests direct-message like students.
9. Host ability to disable chat — explicitly DEFERRED to the future host-management build. Not built. See Known limits.
10. Message moderation — none existed. No delete, report, or edit anywhere.
11. Chat history — none existed. The join ack carried no chat, there was no server-side message store (polls and whiteboard do have one; chat did not), late joiners saw an empty panel, and reconnect wiped chat because joinStarted resets to initialState.

## What was built

### Media-service — backend/services/media-service/

- validation.ts: ChatMessage type with id, socketId, name, text, at, and optional file; CHAT_HISTORY_MAX_MESSAGES = 50; pure appendChatMessage, mirroring appendWhiteboardStroke; isValidChatMessageId; canDeleteChatMessage — own message OR moderator host, co-host, or teacher via canModerate, deliberately NOT rank-ordered.
- room.ts (mediasoup): in-memory chatHistory, with addChatMessage, getChatHistory (oldest-first copy), and removeChatMessage, capped at 50, dies with the room, mirroring the whiteboardStrokes pattern. No persistence, no database.
- socket.ts: chat-message now builds the entry with a server-assigned randomUUID id, stores it in room history, and broadcasts the entry. Validation is unchanged: trim, 1000-character slice, empty rejected, room membership required. The join ack and the admitOneWaiting admitted event both gain chatHistory from room.getChatHistory(). New acked delete-chat-message handler, placed after whiteboard-clear in the moderation area: validates the id, an unknown id acks the error message not found, permission comes from canDeleteChatMessage on the caller CURRENT role from the room, removes the entry from history, deletes the attached file (record plus disk) when the entry had one, and broadcasts chat-message-deleted with the id to the room. No extra waiting check — the choke already blocks waiting sockets.
- chatFiles.ts: new exported removeChatFile(id), registry plus disk, reusing deleteStoredFile; cleanupRoomFiles was refactored to use it, same behaviour. The upload broadcast now builds a ChatMessage with a fresh randomUUID id, stores it in history, and broadcasts it. The POST response is unchanged: 201 ok file.
- README.md: protocol tables updated. The join ack lists chatHistory, chat-message rows show the server-assigned id, new delete-chat-message and chat-message-deleted rows carry the permission rule, and file messages live in history with deleting the message deleting the file.

### Frontend core — frontend/

- protocol.ts: ChatMessageIn gains required id, the server-assigned uuid. JoinAck gains chatHistory, ChatMessageIn, oldest first, capped at 50. New ChatMessageDeletedIn with id.
- callSlice.ts: chatMessageReceived uses the server id when present, falling back to the old synthesized at-socketId-random only if absent; dedups by id; unread caps at 100. New chatHistorySet replaces chat, deduped by id, capped at 100, unread 0. New chatMessageDeleted removes by id, no-op for an unknown id. Both new actions are in the explicit export list.
- engine.ts: the join ack dispatches chatHistorySet with ack.chatHistory; the admit ack flows through the same code, so both paths are covered. Listens for chat-message-deleted. sendChat now returns Promise boolean — true only on ack ok, false on ack error, timeout, no socket, or empty; previously it swallowed failures and returned void. New deleteChatMessage(id) returning Promise boolean, exposed in callActions; callActions.sendChat returns the promise.
- ChatPanel.tsx: minimal type-only edit — onSend is now a function from text to Promise boolean.

### Frontend UI — frontend/

- New EmojiPicker.tsx: dependency-free popover grid, curated 48-emoji chat set, separate from the reaction set, which is untouched; closes on pick, Escape, or outside click; inserts at the cursor via pure insertEmojiAtCursor. Wired into both composers, room and direct message.
- New chatGroups.ts: pure groupChatMessages (same sender, within 5 minutes, same calendar day), chatDayKey, formatChatDay (Today, Yesterday, or date).
- New linkify.ts: pure linkifySegments (http and https only, trailing punctuation kept out of the URL), plus MessageText.tsx rendering URL segments as links in a new tab.
- ChatPanel.tsx rewritten, 453 lines, and DirectMessagePanel.tsx rewritten: grouping (name and timestamp once per group in room chat, timestamp once per group in direct messages), date separator rows, linkify, auto-growing textarea rows=1 capped at 160px (Enter sends, Shift+Enter newline), character counter above 800 chars (room 1000, direct message PRIVATE_MESSAGE_MAX_CHARS), delete buttons (hover or focus Trash2 on own messages, or any message when canModerateRole(myRole); window.confirm, then callActions.deleteChatMessage), room send-failure line (Message failed to send — try again, dismiss X, draft kept, clears only on success), attachments (file input accept from the client allowlist, text-plus-file spacing, image click opens a lightbox fixed overlay with full image plus filename and size, audio inline audio-controls player, video inline video-controls player max-h-48, both keep name, size, and download row underneath, upload error dismiss X), ChatPanel scroll only auto-scrolls when pinned near bottom (under 80px), otherwise a N new messages pill jumps to bottom, panels max-w-[85vw], MessageCircle empty-state icon.
- chatFiles.ts: added application/vnd.ms-excel and application/vnd.ms-powerpoint to the client allowlist; tests/chatFiles.test.ts gained assertions that both pass.
- Controls.tsx: chat button shows X, not MessageCircleOff, when open; new optional dmUnread prop, default 0, with an emerald 99+-capped badge on the People button.
- ParticipantList.tsx: direct-message badge capped at 99+.
- CallPage.tsx: dmUnread memo (sum of directThreads unread) passed to Controls; myRole passed to ChatPanel; opening a direct message from People now also closes the People panel.
- index.css: real .slim-scroll styling (thin 6px, subtle thumb, scrollbar-width thin) — it was a dead class before.

## Files changed

Media-service: validation.ts, room.ts, socket.ts, chatFiles.ts, README.md, tests/chatHistory.test.ts (new), tests/roomChatHistory.test.ts (new).

Frontend: protocol.ts, callSlice.ts, engine.ts, ChatPanel.tsx, DirectMessagePanel.tsx, EmojiPicker.tsx (new), chatGroups.ts (new), linkify.ts (new), MessageText.tsx (new), chatFiles.ts, Controls.tsx, ParticipantList.tsx, CallPage.tsx, index.css, tests/chatCore.test.ts (new), tests/chatUi.test.ts (new), tests/chatFiles.test.ts (assertions added).

## Tests

- Media-service, 13 new: tests/chatHistory.test.ts, 8 — canDeleteChatMessage matrix 4, isValidChatMessageId 1, appendChatMessage 3; tests/roomChatHistory.test.ts, 5 — Room add, get, and remove, cap 50, remove true and false including double-remove, file-message round-trip. No socket.io handler tests; no harness exists for them.
- Frontend core, 9, reducer-level: tests/chatCore.test.ts — history set replaces and clears unread, dedup keeps first, cap 100, duplicate ignored (unread bumps once), unread caps at 100, server id stored verbatim, delete removes only the named message, delete unknown id no-op, chatOpenChanged still clears unread.
- Frontend UI, 17: tests/chatUi.test.ts — insertEmojiAtCursor 5, emoji set 1 (48 unique), linkifySegments 6, groupChatMessages 5.
- The UI worker verified the pure helpers on its own VM (13 linkify and grouping checks plus 6 picker checks passed) but TSX was verified by read-back only, not by tsc.
- Expected totals on the Mac: media-service npm test 206 total (193 existing plus 13 new); frontend npm test 267 total (241 existing plus 9 core plus 17 UI).
- Note: roomChatHistory.test.ts builds a bare Object.create(Room.prototype) instance because importing Room pulls config.ts, which throws without JWT_SECRET of 32 or more chars; on the Mac the service .env supplies it.

## Known limits — deliberately left out

- Host disable-chat control: future host-management work, not built.
- Direct-message file sharing: not built; direct messages stay text only.
- Direct-message thread list and switching: not built. Closing a departed peer direct message still loses the thread — there is no UI entry point back.
- Typing indicators, read receipts, aria-live announcements: not built.
- Overlay or floating panels: not built. Panels are still in-flow flex siblings and still squeeze the video; several panels can still be open at once.
- Per-message copy, reply, or react: not built. Only delete was added.
- Upload progress, cancel, or retry: not built. Spinner plus error only.
- File caption is accepted server-side but the client still never sends one.
- Host breakout-broadcast messages still carry no server id (BreakoutBroadcastIn unchanged) so they are not deduped.
- No local echo for sent messages.
- No message edit or report — delete only.
- Chat history is in-memory only, capped at 50 on the server and 100 on the client, and dies with the room. See flow.md.

## Follow-up (25 Nov 2026): composer stops growing so far

At the user's report that the message box grew very annoyingly: the auto-grow cap was 160px, about seven lines, and in a 320px-wide panel ordinary messages wrap to several lines, so the box grew on nearly every message and pushed the message list up while typing. The cap is now 100px, about four lines, in both ChatPanel and DirectMessagePanel; past that the box scrolls inside itself. The grow logic itself was correct (it resets to auto before measuring, so it never runs away) — only the cap was too generous. No test change: the growth is DOM-measured, no testing-library in this project; check by typing in the panel.
