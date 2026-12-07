# Meeting Chat and Communication — Flow

Date: 25 November 2026
This file traces a message, a delete, and a history refill end to end. File names are given without code formatting so they can be searched as written.

## Sending a public message

1. The user types in the room composer in ChatPanel.tsx. The textarea auto-grows from one row up to 160px. Enter sends; Shift+Enter inserts a newline. A character counter appears above 800 chars; the room limit is 1000.
2. The user can open the emoji picker, EmojiPicker.tsx, from the composer. Picking an emoji inserts it at the cursor via the pure helper insertEmojiAtCursor. The picker closes on pick, Escape, or an outside click. The same picker is wired into the direct-message composer.
3. On send, engine.ts sendChat emits chat-message and waits for the server ack. It now returns Promise boolean: true only on ack ok, false on ack error, timeout, no socket, or empty text. Before this change it returned void and swallowed failures.
4. If sendChat resolves false, ChatPanel shows Message failed to send — try again, with a dismiss X. The draft is kept, and the line clears only on a successful send. There is no local echo: the message does not appear in the sender own panel until the server broadcast comes back.
5. In the media-service, socket.ts receives chat-message. Validation is unchanged: the text is trimmed, sliced to 1000 chars, empty text is rejected, and the sender must be a member of the room. Waiting users are already blocked by the socket choke, so no extra waiting check is needed here.
6. The server builds the entry in validation.ts shape: ChatMessage with id, socketId, name, text, at, and optional file. The id is server-assigned with randomUUID. The timestamp at is server-stamped epoch-ms.
7. The entry is stored in the room history in room.ts via addChatMessage, then broadcast to the room as chat-message. History is in-memory, capped at 50 by CHAT_HISTORY_MAX_MESSAGES, oldest messages drop off first. It mirrors the whiteboardStrokes pattern and dies with the room. There is no persistence and no database.
8. In the frontend, engine.ts receives the broadcast and callSlice.ts chatMessageReceived stores it. It uses the server id when present, falling back to the old synthesized at-socketId-random only if absent. It dedups by id, so a message already stored is not stored twice and unread bumps only once. The list caps at 100 and unread caps at 100.
9. ChatPanel renders the message. Messages are grouped by chatGroups.ts groupChatMessages: same sender, within 5 minutes, same calendar day. Name and timestamp appear once per group. Date separator rows come from chatDayKey and formatChatDay, showing Today, Yesterday, or the date. Links are rendered by MessageText.tsx using linkify.ts linkifySegments: http and https only, trailing punctuation kept out of the URL, opening in a new tab.
10. Unread: a non-own message arriving while the panel is closed adds 1 to unread, capped at 100. Opening the chat clears unread. If the panel is scrolled up, more than 80px from the bottom, the panel does not auto-scroll; a N new messages pill appears and tapping it jumps to the bottom. Near the bottom, new messages auto-scroll.

## Sending a file message

1. The user picks a file in the room chat. The file input accept list comes from the client allowlist in chatFiles.ts, which now includes application/vnd.ms-excel and application/vnd.ms-powerpoint, the two legacy Office MIMEs the server already allowed.
2. The file is uploaded by HTTP via the gateway. The server checks the 10 MB limit, the MIME allowlist, and the magic bytes, and stores it under a random-UUID name. The POST response is unchanged: 201 ok file.
3. The upload broadcast in chatFiles.ts now builds a ChatMessage with a fresh randomUUID id, stores it in room history, and broadcasts it, exactly like a text message. Before this change, file messages were broadcast but not stored, so a late joiner never saw them.
4. Rendering: images (jpeg, png, gif, webp) show a max-h-48 thumbnail; clicking one opens a lightbox fixed overlay with the full image plus filename and size. Audio files render an inline audio-controls player; video files render an inline video-controls player at max-h-48. Both keep a name, size, and download row underneath. Other files render a download row with the original name.
5. File messages count toward the same history cap of 50 on the server and 100 on the client, and are deleted with the room when it closes, via cleanupRoomFiles and removeChatFile.

## Sending a direct message

1. The user opens a direct message from the People panel in ParticipantList.tsx, which also closes the People panel. DirectMessagePanel.tsx is the composer and thread view. It is text only; there is no file sharing in direct messages.
2. The direct-message limit is PRIVATE_MESSAGE_MAX_CHARS, with the same character counter above 800 chars and the same emoji picker as the room composer.
3. The private-message relay from Module 6 is unchanged: acked, restricted to the two peers in the same room, with sender echo and per-thread unread badges. Departed-peer threads stay read-only.
4. Unread: the per-thread badge in ParticipantList is now capped at 99+. CallPage sums directThreads unread into dmUnread and passes it to Controls, which shows an emerald 99+-capped badge on the People button. That badge is the visible signal when a direct message arrives while People is closed; before this change the badge existed only inside the People panel.

## Deleting a message

1. In the room chat or a direct-message thread, a delete button appears on hover or focus, shown as Trash2. It appears on a user own messages, and on any message when canModerateRole(myRole) is true, meaning the user is host, co-host, or teacher.
2. Clicking it asks for confirmation with window.confirm. Confirming calls callActions.deleteChatMessage with the message id. That function in engine.ts returns Promise boolean.
3. In the media-service, socket.ts handles delete-chat-message, placed after whiteboard-clear in the moderation area. It validates the id; an unknown id acks the error message not found. Permission is checked by canDeleteChatMessage in validation.ts, using the caller CURRENT role from the room: the caller may delete their own message, or any message if they are a moderator host, co-host, or teacher via canModerate. The check is deliberately NOT rank-ordered, so a teacher may delete a co-host message. A student trying to delete another person message is refused by the server, and the message stays.
4. On success the server removes the entry from history with removeChatMessage in room.ts. If the entry had an attached file, the file is deleted too, record plus disk, via the new exported removeChatFile(id) in chatFiles.ts.
5. The server broadcasts chat-message-deleted with the id to the room.
6. In the frontend, engine.ts listens for chat-message-deleted and callSlice.ts chatMessageDeleted removes the entry by id. An unknown id is a no-op. The message disappears in every tab, including the sender own tab.
7. There is no delete in the other direction: no edit, no report, no copy, reply, or react was added. Delete is the only moderation action.

## History refill on join, admit, and reconnect

1. On join, the server join ack now carries chatHistory from room.getChatHistory(): the stored messages, oldest first, capped at 50. The admitOneWaiting admitted event carries the same chatHistory.
2. In the frontend, engine.ts dispatches chatHistorySet with ack.chatHistory on the join ack. The admit ack flows through the same code, so both paths are covered.
3. callSlice.ts chatHistorySet replaces the chat list with the history, deduped by id, capped at 100, and sets unread to 0. A late joiner therefore sees the last messages, including file messages, instead of an empty panel.
4. On reconnect, the same join path runs again: the fresh join ack refills history from the still-live room. Before this change, reconnect wiped chat because joinStarted resets to initialState and there was no history to refill from.
5. The limit is the room lifetime. History is in-memory only. If the last peer leaves, the room closes, its files are deleted, and its history is gone. A room that is recreated later starts with an empty panel.

## What does not flow anywhere

- Host disable-chat: no event, no state, no control. Deferred to the future host-management build.
- File captions: the server accepts a caption, but the client never sends one, so no caption flows.
- Breakout-broadcast messages: BreakoutBroadcastIn is unchanged and carries no server id, so those messages are not deduped by the chat dedup path.
- Typing indicators and read receipts: no events exist for them.
