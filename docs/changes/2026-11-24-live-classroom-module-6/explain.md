# Live Classroom Module 6 — explained

## Why the waiting room is on for scheduled meetings and off for ad-hoc ones

A scheduled meeting has an owner, an expected guest list, and a start time — the host should control entry. An ad-hoc room is a spontaneous call between peers who already have the link; making them wait for an admission that nobody asked for would break the existing JoinPage flow. The lock is the bridge: locking an ad-hoc room is the host saying "I want control now", so locked rooms send joiners to waiting instead of rejecting them. The first-peer and owner bypasses exist because admission needs someone inside to do the admitting — without them, the first joiner to a scheduled meeting would wait forever.

## Why private chat echoes through the server

The sender could render its own message locally, but then the send path and the receive path would be two different code paths with two different message shapes — the exact split that caused the chat-file echo bugs in earlier features. Echoing through the server means one event, one shape, one reducer, and the ack error is the single source of truth for delivery failure. It costs one extra emit per message and buys the guarantee that what you see is what the room saw.

## Why polls live on the Room, not in a separate registry

Polls belong to a room the way the lock flag and the peer list do: they are created by people in the room, read by people in the room, and meaningless once the room closes. A separate map in socket.ts would need its own lifecycle (create on first poll, delete on room close) and its own lookup on every handler — the Room already has exactly that lifecycle. The same reasoning put whiteboard strokes and the breakout session on the Room.

## Why breakout moves are leave + re-join, not a server-side transfer

Moving a peer between mediasoup Routers means tearing down transports, producers, and consumers on one Router and building them on another. The client engine already knows how to do exactly that — it does it on every join. A server-side transfer would have to remote-control the client's PeerConnection through new signaling anyway, and would duplicate the join logic in a second place. Leave + re-join reuses the tested path; the costs are honest and visible (a brief camera/mic blackout on the move, no single-peer return to main in v1).

## Why recording is one mixed mp4, not per-track files

A recording exists to be watched and downloaded. One file per session is downloadable, playable, and shippable; N per-track files would need a muxing step at download time or a player that syncs them. The tradeoff is real: only the first video stream is kept (no grid compositing) and only producers live at start time are recorded. Both are recorded as v1 limits, not hidden. ffmpeg is the standard tool for this in the mediasoup world; the honest-unavailable behavior (a clear ack error instead of a fake recording) matters more than the codec choice.

## Why cloud upload is a separate step after finalize

Recording and uploading fail for different reasons and at different times. If the upload were inline with the finalize, an S3 outage would look like a recording failure and could lose the local file. Separating them means the local file is always the source of truth, the upload is retryable, and S3 can be wired later (or swapped for another provider) without touching the recording path. The provider interface mirrors the SMS provider pattern for the same reason: one interface, one factory, local default, real provider behind env vars.

## Why attendance persists to the meetings-service

Attendance is a property of a meeting, not of a media room. The meetings-service already owns meeting records, teacher-only access, and durable storage; the media-service owns only in-memory call state. Posting the finished report at room close keeps each service owning what it already owns. The internal shared secret exists because the media-service has no user token at room close — a teacher's token would be fragile (which teacher? what if they left first?). The snapshot is the honest fallback for ad-hoc rooms, which have no meeting record to persist to.

## Why quality sampling is client-side only

The client already holds both directions of every stream: its own outbound producer stats and every inbound consumer's stats. A server-side pipeline would sample the same numbers from the other end and then need a merge step to reconcile them. One pipeline, on the side that already has the data, with a single summary event at the end, is less code and fewer moving parts. The merge rule (own outbound wins over observers' inbound) exists because a peer's own view of its uplink is the most direct measurement of it; observers fill the gaps for peers that never report.

## Why RTT is own-row only

Round-trip time comes from the ICE candidate pair of the send transport — a property of the peer's own uplink. Consumers carry no RTT, so showing a number for other peers would mean inventing one (for example, copying the sender's RTT onto the receiver's row). A dash is honest; a copied number would look precise and be wrong.

## Known limits (v1, all deliberate)

- Waiting room: per-room, in-memory; a waiting peer cannot be removed via remove-participant (moderators use Deny); if all moderators leave while people wait, the room closes and waiters get waiting-closed.
- Private chat: no persistence, no file sharing, no typing indicator or read receipts, no group DMs; no total-DM badge on Controls (per-thread badges live in the People panel).
- Polls: no deletion, no edit, no vote changing, no cap on polls per room; a peer who leaves and rejoins can vote again (new socket id); voter names for departed peers disappear from non-anonymous views (their count stays).
- Breakout rooms: no time limit; no single-peer move back to the main room (Recall all only); a move briefly blacks out camera/mic; a peer assigned to a breakout who disconnects before moving lingers as a ghost in the roster until recall; a peer joining a breakout room id directly is not in the session roster.
- Whiteboard: no undo/redo, no eraser (moderator clear-all only), no per-stroke delete; a tap with no movement draws nothing; no rate limiting on strokes (the 500 cap bounds storage, not frequency).
- Recording: only producers live at start time are recorded; only the first video stream is kept; the registry is in-memory (a restart forgets records, orphaned mp4s stay on disk); a process kill leaves a partial file unregistered; guests can download only while still in the room.
- Attendance: one report row per meeting code (a later run of a recurring meeting overwrites the earlier run's); breakout attendance is not merged into the main meeting's report and is not persisted; no live in-progress view; SIGTERM shutdown closes rooms without building reports; the snapshot has no auth and expires after 15 minutes.
- Quality: a peer whose tab crashes sends no report (they appear only from observers, if sampled for at least 2 ticks); end-meeting reports are best-effort (the server disconnects peers 100 ms after meeting-ended); no persistence except the attendance summary.
