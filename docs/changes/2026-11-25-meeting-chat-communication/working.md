# Meeting Chat and Communication — Working (Runbook)

Date: 25 November 2026
Change: docs/changes/2026-11-25-meeting-chat-communication/change.md

## What to run first

Run these on the Mac, in the last project. No new dependency was added and no database change was made, so there is no install or migration step for this change.

### Media-service

In backend/services/media-service, run npm test. Expect 206 total: 193 existing plus 13 new.

The 13 new tests are tests/chatHistory.test.ts (8) and tests/roomChatHistory.test.ts (5).

Note: roomChatHistory.test.ts builds a bare Object.create(Room.prototype) instance because importing Room pulls config.ts, which throws without JWT_SECRET of 32 or more chars. On the Mac the service .env supplies it, so this is a test-file workaround, not a runtime problem.

### Frontend

In frontend, run npm test. Expect 267 total: 241 existing plus 9 core plus 17 UI.

The 9 core tests are tests/chatCore.test.ts. The 17 UI tests are tests/chatUi.test.ts.

Then run npm run build in frontend. This is the merge check over engine, callSlice, CallPage, ChatPanel, DirectMessagePanel, Controls, ParticipantList, chatGroups, linkify, EmojiPicker, and MessageText. The combined tree was not compiled on the Mac before this change landed, and TSX in this change was verified by read-back only, not by tsc, so do not skip the build.

### Restart

Restart the media-service. It changed: socket.ts, room.ts, validation.ts, and chatFiles.ts. The frontend is served by its own build or dev server as usual; restart or rebuild it the way you normally do after a frontend change.

## Two-tab checks

Use two browser tabs in the same meeting, signed in as two different people where a role matters. A third tab is needed for the late-joiner check.

1. Public message and timestamp: send a message in one tab. It appears in the other tab with the sender name and a HH:MM time under the bubble.
2. Emoji picker: open the picker in the room composer and in a direct-message composer. Picking an emoji inserts it at the cursor, in the middle of existing text, not only at the end. Escape or clicking outside closes the picker.
3. Image share and lightbox: send an image in the room chat. It shows as a thumbnail in the chat, and clicking it opens a full-image lightbox with the filename and size. Closing the lightbox returns to the call.
4. Audio and video players: send an audio file and a video file in the room chat. Each plays inline in the chat, with its name, size, and download row underneath.
5. File share: send a non-image file, for example a spreadsheet or a presentation. It appears as a download row with the original name, and downloading it gives the same file.
6. Direct message and unread badge: send a direct message while the other person has the People panel closed. The People button shows an emerald unread badge. Opening People shows the per-thread badge, and opening the thread clears it.
7. Delete own message: delete a message you sent. It disappears in both tabs. A message sent after the delete is unaffected.
8. Moderator deletes another message: as host, co-host, or teacher, delete a message sent by someone else. It disappears in both tabs, and any file attached to it is also deleted. As a student, try to delete a message sent by someone else. The server refuses, so the message stays. There is no error shown for this; the delete simply does not happen.
9. Late joiner: open a third tab and join the same meeting. The chat panel shows the last messages, including file messages, oldest first, up to the server cap of 50.
10. Reconnect keeps history: kill and restart the media-service, then rejoin. History refills from the fresh join ack, but only for messages sent in the still-live room. Note the room dies when the last peer leaves, so history only survives while the room lives. Toggling Wi-Fi or restarting the media-service briefly is NOT the check for this; use the reconnect path described here, with a rejoin.
11. Unread badge counts while chat is closed: with the chat panel closed, have the other tab send several messages. The chat button badge counts them, capped at 100, and clears when you open the chat.
12. Scroll-up pill: scroll up in the chat panel, then have the other tab send a message. The panel does not jump. A N new messages pill appears, and tapping it jumps to the bottom. When you are already near the bottom (under 80px), new messages auto-scroll as before.
13. Send failure: send a message while the media-service is down, or otherwise unreachable. The room chat shows Message failed to send — try again, with a dismiss X, and your draft is kept. The line clears only on a successful send.
14. Links: send a message containing an http or https link. It renders as a link and opens in a new tab. Trailing punctuation is not part of the link.

## If the build or tests fail

### Frontend npm run build fails

Read the first error, not the last. This change touched the shared call files, so the usual suspects are:

- An action used in engine or CallPage but missing from the explicit export list in callSlice.ts. This exact mistake happened in an earlier change in this project: two reducers were added to the slice but never added to the export list, so the import failed. Check that chatHistorySet and chatMessageDeleted are both in the export list.
- A missing or misnamed import among the new files: EmojiPicker, chatGroups, linkify, MessageText, and the updated ChatPanel and DirectMessagePanel.
- A type mismatch on ChatMessageIn id or JoinAck chatHistory in protocol.ts.

Fix the named file, rebuild, and report the error and the fix. Do not edit a file you have not read.

### Media-service npm test fails

- If the failure is in roomChatHistory.test.ts and mentions JWT_SECRET or config, check the media-service .env supplies a JWT_SECRET of 32 or more chars. The test builds a bare Room instance precisely to avoid importing config, so a config error there means the workaround was disturbed.
- If a chatHistory test fails on the delete permission matrix, re-read canDeleteChatMessage in validation.ts: delete is allowed for the own message OR for a moderator host, co-host, or teacher via canModerate. It is deliberately NOT rank-ordered, so a teacher deleting a co-host message is allowed by design. Do not tighten it to rank order without a new decision.
- If an older suite fails, check whether it failed before this change. The expected total is 206; a failure in an unrelated suite is not evidence this change broke it.

### Frontend npm test fails

- If a chatCore test fails on dedup or the unread cap, re-read chatMessageReceived and chatHistorySet in callSlice.ts: dedup is by server id, the list caps at 100, unread caps at 100, and a history set clears unread to 0.
- If a chatUi test fails on grouping, re-read groupChatMessages in chatGroups.ts: same sender, within 5 minutes, same calendar day. A message from a different sender, or more than 5 minutes later, or on a different day, starts a new group.
- If a linkify test fails, re-read linkifySegments in linkify.ts: http and https only, trailing punctuation kept out of the URL.

### The two-tab checks fail

- Messages do not arrive: check the media-service is running and restarted after this change, and that both tabs are in the same room. Waiting users cannot send; admit them first.
- History is empty for a late joiner: check the joiner is joining the same still-live room, and that messages were sent after the media-service restart. History is in-memory and dies with the room; if the last peer left, the room and its history are gone.
- Delete does nothing: check the role. Only the message owner, or a host, co-host, or teacher, can delete. A student deleting another person message is refused by the server. Also check the message id exists; an unknown id acks the error message not found.
- The emoji picker does not appear, or the lightbox does not open: rebuild the frontend and hard-refresh the tabs. A stale frontend build is the first suspect after any UI change.
- The People button shows no direct-message badge: check the direct message was sent while People was closed, and that the other tab is the intended recipient. The badge on the People button is the sum of directThreads unread, passed as dmUnread to Controls.

## Known limits to keep in mind while testing

Host disable-chat is not built. Direct-message file sharing is not built. Closing a departed peer direct message still loses the thread. Typing indicators, read receipts, and aria-live announcements are not built. Panels are still in-flow flex siblings and still squeeze the video. Only delete was added per message; there is no copy, reply, react, edit, or report. Uploads have a spinner plus error only, no progress, cancel, or retry. The client still never sends a file caption. Breakout-broadcast messages still carry no server id, so they are not deduped. There is no local echo for sent messages. See change.md for the full list.
