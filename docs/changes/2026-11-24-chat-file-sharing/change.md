# Chat file sharing

## What changed

Room chat can now share files, not just text. A paperclip button in the
chat panel picks a file (max 10 MB); the file uploads, and a message
carrying it appears in the room for everyone. Images show as an inline
thumbnail (click to open full size); everything else shows as a download
row with the name and size.

## How it works

- Upload goes over HTTP, not the socket: the browser POSTs multipart
  data to the media-service through the gateway
  (POST /api/media/chat-files, fields file + roomId + socketId, optional
  text caption). The gateway strips the /api/media prefix, so the
  service registers the routes as /chat-files.
- The service stores the file under CHAT_UPLOAD_DIR (default
  ./uploads/chat-files) with a random-UUID name plus the extension from
  its MIME type — never the client-supplied filename. It answers 201
  with the file record, then broadcasts the usual chat-message event to
  the room with a file attachment { id, name, size, mime, url }.
- Download is GET /chat-files/:id, served with the original filename.
- Cleanup: when the last peer leaves and the room closes, the service
  deletes every file shared in that room — from disk and from the
  registry. A restart sweeps any orphans left by a crash, since a
  restart ends every call anyway.
- Allowed types (deny-by-default): images (jpeg/png/gif/webp), PDF,
  plain text, CSV, zip, audio (mp3/wav/ogg/webm), video (mp4/webm) and
  office docs (doc/docx/xlsx/pptx). Executables, scripts and HTML are
  rejected. The frontend pre-checks type and size before uploading; the
  server list is the authority.
- The upload checks that (roomId, socketId) is a peer of the room — the
  same trust model as the text chat (guests can send). A refused upload
  deletes the file multer already stored.

## Files changed

Media-service:
- src/signaling/chatFiles.ts (new): multer upload + download routes,
  in-memory file registry, room broadcast.
- src/signaling/validation.ts: mime allowlist, 10 MB limit, extension
  map, safe-id check, filename sanitizer, plus collectRoomFiles — the
  room filter the cleanup uses (all pure, tested).
- src/signaling/socket.ts: protocol comment updated, and leaveRoom
  calls cleanupRoomFiles(roomId) when the room closes.
- src/config.ts: CHAT_UPLOAD_DIR (default ./uploads/chat-files).
- src/index.ts: wires attachChatFiles(app, io, rooms).
- package.json: multer + @types/multer (same versions as auth-service).
- tests/chatFiles.test.ts (new): 12 tests as written (unrun).
- README.md: HTTP endpoints section.

Frontend:
- src/call/protocol.ts: ChatFileAttachment, file on ChatMessageIn.
- src/call/chatFiles.ts (new): upload URL, pre-upload check, file-size
  formatting, image preview test (pure, tested).
- src/store/callSlice.ts: ChatMessageState gains an optional file.
- src/call/engine.ts: sendChatFile (POSTs the form; the server echo
  delivers the message, same pattern as text) + callActions entry.
- src/components/Chat/ChatPanel.tsx: paperclip button, uploading state,
  error text, image thumbnail / download-row rendering.
- src/pages/CallPage.tsx: passes onSendFile to the panel.
- tests/chatFiles.test.ts (new): 7 tests as written (unrun).
- tests/callSlice.test.ts: one file-message test added (15 tests in the
  file as written, unrun).

## Limits (known, by design)

- Files live only as long as the call: once the room closes they are
  gone, so a file shared in an earlier call cannot be downloaded later.
- No per-file delete, no progress bar beyond the uploading state, no
  thumbnail generation (the full image is the thumbnail).
- A peer could claim another peer's socket id on upload (socket ids are
  visible in the room). Requiring the auth JWT in the form is the
  follow-up hardening; the text chat has the same trust level today.
