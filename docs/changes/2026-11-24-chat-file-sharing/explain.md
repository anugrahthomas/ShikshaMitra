# Chat file sharing — explained

## Why HTTP upload, not the socket

The socket already carries binary (mic chunks for subtitles), but its
maxHttpBufferSize is 1 MB by default — a 10 MB file would be rejected
before any of our code ran. Raising the buffer would let one peer's
upload stall the signaling connection for everyone in the room. HTTP
keeps the big bytes off the signaling path: the socket only ever
carries the small file record, and the upload is a normal multipart
POST that the gateway already knows how to proxy and rate-limit.

## Why the message is a chat-message, not a new event

The room already has a complete pipeline for chat-message: broadcast,
Redux storage, the 100-message cap, unread counting, and the panel
rendering. A file is a message with an attachment, so it rides that
pipeline with one optional field instead of a second parallel one.
The engine's listener spreads the incoming message into Redux, so the
file arrives with no extra wiring — and the sender sees their own file
through the same echo as their own text.

## Why multer, and why the same versions as auth-service

The auth-service already uploads avatars with multer 1.4.5-lts.1, so
the pattern (disk storage, fileFilter, limits, MulterError -> 400) is
proven in this codebase and the dependency is already in the lockfile
family. Nothing new to learn, nothing new to audit.

## Why the stored name is a UUID, not the original

Two reasons. First, the client filename is untrusted input: it can
contain path traversal, control characters, or a misleading double
extension. Second, the download route resolves the file by id, so the
id has to be unguessable and safe to put in a path — a UUID plus an
extension derived from the validated MIME type satisfies both. The
original name is kept in the registry and returned in
Content-Disposition, so the user still downloads "photo.png".

## Why the registry is in-memory

Rooms are in-memory in this service, so files that only make sense
inside a live room follow the same lifetime. A database would add a
dependency for records that are useless once the room closes. The cost
is explicit: a restart orphans files on disk, and there is no cleanup
job yet. That is the next step if sharing gets heavy, along with the
JWT hardening on upload (today a peer could claim another peer's
socket id, because socket ids are visible in the room — the same trust
level the text chat already has).

## Why files die with the call

A shared file is part of a conversation, not a drive. Nobody asked
for storage, and keeping the files would silently turn the
media-service into one — with retention questions (who can download
an old file, how long is it kept) that no one has answered. Deleting
at room close makes the lifetime obvious: while the call is live the
file is there, after it the file is gone, and the download link in an
old chat history stops working. The room close is the natural trigger
because the service already tears the room down there (last peer out),
and the same code path runs whether peers leave cleanly or just close
their tabs. The startup sweep covers the only gap — a crash between
sharing and room close — because a restart ends every call anyway, so
nothing in the upload dir can belong to a live room.
