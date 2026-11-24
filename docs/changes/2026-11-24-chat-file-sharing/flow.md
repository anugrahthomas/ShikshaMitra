# Chat file sharing — flow

## Sending a file

  Chat panel paperclip -> file picker -> ChatPanel.handleFile
    | onSendFile = engine.sendChatFile(file)
    | checkChatFile: size 1 byte..10 MB, MIME on the allowlist
    | (fails fast here with a plain reason, nothing leaves the browser)
    v
  POST {MEDIA_URL}/api/media/chat-files (multipart: file, roomId, socketId)
    | gateway: /api/media prefix stripped, rate-limited, proxied
    v
  media-service POST /chat-files (multer, disk storage)
    | fileFilter: MIME allowlist (else req.file is undefined -> 400)
    | limits: 10 MB (else multer LIMIT_FILE_SIZE -> 400)
    | stored as <random uuid>.<ext from MIME> under CHAT_UPLOAD_DIR
    | room + peer check: (roomId, socketId) must be a peer (else 403,
    |   and the just-stored file is deleted)
    | record registered in the in-memory map
    v
  io.to(roomId).emit("chat-message", { socketId, name, text, at, file })
    | file = { id, name, size, mime, url: /api/media/chat-files/<id> }
    v
  Every client in the room (sender included, same echo as text)
    | engine socket.on("chat-message") spreads the message into Redux
    | chatMessageReceived -> chat list (capped at 100), unread +1 if
    |   the panel is closed and the message is not mine
    v
  ChatPanel renders the message: caption text if any, then the file —
  an image thumbnail for image/*, a download row otherwise.

## Downloading a file

  Click the thumbnail / download row
    | GET {MEDIA_URL}/api/media/chat-files/<id>
    | gateway strips /api/media -> media-service GET /chat-files/:id
    v
  id must match the uuid.ext pattern and exist in the registry
    | else 404 (a file on disk with no registry entry is unreachable)
    v
  Content-Type = stored MIME, Content-Disposition attachment with the
  original filename -> browser downloads (or opens the image in a new
  tab for the thumbnail link).

## When the call ends

  Last peer leaves (or disconnects) -> leaveRoom
    | room has no peers left: room.close(), rooms.delete(roomId)
    v
  cleanupRoomFiles(roomId)
    | collectRoomFiles picks the room's records out of the registry
    | each record: dropped from the registry, file unlinked from disk
    v
  The room's files are gone: the download route answers 404 for them,
  and nothing of the call is left on disk.

  On startup the service sweeps the whole upload dir the same way — a
  restart ends every call (rooms are in-memory), so nothing in the dir
  can belong to a live room.

## What does not happen

- No socket event carries file bytes: the socket only ever carries the
  small file record, so the 1 MB socket.io buffer limit is never hit.
- No database: the registry is a Map in the media-service process, the
  same lifetime as the rooms. A restart forgets the records; files stay
  on disk until someone deletes them by hand.
- No per-file delete while the call is live, no progress bar beyond
  the "Uploading ..." line in the panel.
