# media-service

mediasoup SFU microservice for multi-party audio/video calls. One mediasoup
`Router` per room, socket.io signaling, per-peer send/recv transports,
active-speaker detection. Port **4001**.

```
browser ──socket.io──► media-service :4001 ──► mediasoup workers (C++)
   │                        │  ├── join-room / create-transport / produce / consume …
   │                        │  └── one Router per room (VP8/VP9/H264 + Opus)
   └─WebRTC media (UDP 40000–49999) ──► SFU forwards, never mixes
```

## Setup

mediasoup ships a native C++ worker that compiles on install. On macOS you need:

```bash
xcode-select --install   # C++ toolchain (once)
python3 --version        # Python 3 for the build (once)
```

```bash
cd backend/services/media-service
cp .env.example .env   # set JWT_SECRET — must match auth-service's value
npm install              # compiles the mediasoup worker (takes a few minutes)
npm run dev              # :4001 with hot reload (tsx watch)
```

Chat files go over HTTP (multipart upload). POST /chat-files takes fields file
+ roomId + socketId (+ optional text caption, + optional `Authorization:
Bearer <token>`) and answers 201 with the file record, then broadcasts a
chat-message to the room carrying the file. GET /chat-files/:id?roomId=&socketId=
downloads it with the original filename. At most 10 MB per file; images, PDF,
text, zip, audio, video and office docs (including legacy .xls / .ppt) only.
The file's magic bytes are sniffed against its declared MIME, so a renamed
executable cannot pass as an image or document. Files live under
CHAT_UPLOAD_DIR (default ./uploads/chat-files) with random-UUID names; the
registry is in-memory. A file message is stored in the room's chat history
like a text message (last 50, oldest first) and broadcast with the same
server-assigned id, so late joiners see it; deleting that message deletes
the file too. When the room closes (last peer leaves) every file
shared in it is deleted from disk and from the registry, and a restart
sweeps orphans left by a crash — only files older than the process start
and stored under a chat-file name, so a second instance sharing the dir
never loses live files.

Trust model: a logged-in uploader sends their auth-service JWT as a Bearer
token; the token is verified and the peer is found by the token's `sub`, so
the uploader identity cannot be spoofed by claiming another peer's socket
id. Guests send no token and fall back to the (roomId, socketId) peer check,
like the text chat. Downloads need the same (roomId, socketId) proof. Both download routes also send Access-Control-Allow-Origin for the configured frontend origin (CORS_ORIGIN, the same value as the socket.io CORS origin), so anonymous cross-origin image loads and pdf.js fetches succeed; the proof query still gates the file.

Board files go over HTTP too, on a parallel route that never touches the
chat: POST /board-files takes fields file + roomId + socketId (+ optional
Authorization: Bearer token) and answers 201 with the file record, with no
broadcast and no chat message — the client then places the file with a
whiteboard-element of type image, or a moderator imports the PDF with
whiteboard-add-pdf (one board page per PDF page, each with a pdf-background
element the client renders with pdf.js). GET /board-files/:id?roomId=&socketId=
downloads it with the original filename, under the same membership proof.
At most 10 MB per file; images and PDF only. The same magic-byte sniff and
Bearer/guest trust model as chat files apply. Files live under
BOARD_UPLOAD_DIR (default ./uploads/board-files) with random-UUID names; the
registry is in-memory. When the room closes, every board file shared in it
is deleted from disk and from the registry, and a restart sweeps orphans
left by a crash. Element image urls must be board-file urls
(/api/media/board-files/<id>); an arbitrary remote url is rejected, so a
client cannot smuggle in an image the server never vetted. The whiteboard
itself is pages + elements: each page holds at most 500 elements (oldest
dropped); the join ack carries whiteboardPages, whiteboardCurrentPageId,
whiteboardElements (current page only) and whiteboardDrawingEnabled, so a
late joiner needs no separate state event. The old whiteboard-stroke path
still works as a wrapper that creates a stroke element. The old flat
whiteboardStrokes field is gone from the join ack and the admitted event.

Live Classroom roles: the role comes from the verified JWT — a guest is a
student, a signed-in peer is whatever their token says (a client-supplied
role is ignored unless it matches the token). The first peer in a room is
the host. Host changes roles (set-role) and ends the meeting (end-meeting);
host, co-host and teacher mute all (mute-all) and lock the meeting (set-lock, new joiners wait in the waiting room). Removing a participant (remove-participant) is rank-ordered: the remover must outrank the target, so a teacher cannot remove a co-host and nobody can remove the host.
If the host leaves, the first co-host, else the first teacher, else the
longest-standing peer is promoted to host. Roles are per-room and in-memory.

Raised hands are stored on the peer, so the join ack peer list carries a
handRaised flag for late joiners. A moderator lowers one participant's hand
(lower-hand, no rank check), mutes one participant (mute-participant), or
disables one participant's camera (disable-participant-video, camera only —
never screen share). The mute and the video disable are one-shot pauses with
no sticky muted state: the target re-enables themself with the normal mic /
camera toggles, exactly like after mute-all.

Scheduled meetings: joining with a `meetingId` (which must equal the roomId —
the meeting code IS the room id) asks the meetings-service (:4005,
MEETINGS_SERVICE_URL) for the meeting. A cancelled meeting refuses the join,
a scheduled one requires sign-in, a scheduled meeting that has not started
yet refuses the join, and the meeting owner is host even if a student joined
first (the current host is demoted to their account role and told via
`role-changed`). A password meeting refuses the join without a valid joinToken
(a JWT issued by POST /:code/verify-password on a correct password, purpose
"meeting-join", 10-minute expiry). When the meeting requires the host first
(requireHostFirst, default true for scheduled meetings), non-owners wait with
reason "host" until the owner joins, then are auto-admitted. When
preventDuplicates is on (default true for scheduled meetings), a signed-in
account already in the room cannot join again from another tab or device
("already in this meeting from another device"); guests cannot be deduped.
Joining with no meetingId but a roomId that looks like a meeting code (10
chars, meeting alphabet) runs the same lookup, so a direct /room/<code> URL
cannot bypass the link page. An unknown code falls back to first-joiner-is-host; when the
meetings-service itself is unreachable the join is refused with
"meetings-service unavailable" instead of falling back.

Waiting room: on by default for scheduled meetings, off for ad-hoc rooms
unless the room is locked (locked rooms send joiners to waiting instead of
rejecting them). The first peer and the meeting owner never wait for admission — except when the meeting requires the host first, in which case non-owners wait with reason "host" and are auto-admitted when the owner joins; other waiters carry reason "admission", and the join ack reports it as waitingReason. A waiting
socket can call no other handler until admitted; admit completes the join
server-side, deny disconnects with a notice. Hosts and co-hosts can admit everyone at once (admit-all-waiting).

Recording: host-only start/stop; one PlainTransport + consumer per live
producer piped through ffmpeg into a single mixed mp4 under RECORDINGS_DIR
(default ./recordings). Without ffmpeg installed, start-recording fails
honestly ("recording unavailable: ffmpeg is not installed"). Recordings are
listed per room and downloadable by anyone who was in the room (Bearer token
whose sub is in the participant snapshot, or roomId + socketId while live).
Cloud upload is a separate step after finalize: RECORDING_CLOUD_PROVIDER=local
(default) or s3 (S3_ENDPOINT/BUCKET/REGION/ACCESS_KEY/SECRET_KEY); unconfigured
or failed uploads leave the local file untouched.

Attendance: join/leave timestamps per peer are tracked on the Room; when the
room closes the report is POSTed to the meetings-service (:4005,
POST /api/meetings/:code/attendance, shared INTERNAL_API_KEY header) and kept
as a 15-minute snapshot (GET /api/media/attendance/:roomId) for ad-hoc rooms.
The report carries an optional qualitySummary (client-sampled per-peer
averages, merged at close). A failed persist never blocks the room closing.

`GET /health` → `{ ok, service, workers, rooms }`.

## Tests

```bash
npm test   # Vitest — validation + subtitle helpers, no server needed
```

**Auth:** `join-room` accepts an optional `token` (auth-service JWT access
token). Valid tokens attach the user id and the token's role claim (teacher /
student) to the peer; invalid tokens reject the join; guests join without
one, as students. The same token sent as a Bearer header on POST /chat-files
identifies the uploader.

For LAN/mobile testing (a second device joining the call), set
`MEDIASOUP_ANNOUNCED_IP` to your Mac's LAN IP (e.g. `192.168.1.42`) and open
UDP `40000–49999` in the firewall — otherwise remote peers get ICE failures
while localhost works fine.

## Signaling protocol

All client→server events are acked with `{ ok: true, … }` or `{ ok: false, error }`.

| Event | Payload | Ack |
|---|---|---|
| `join-room` | `{ roomId, name?, avatarUrl?, token?, role?, meetingId?, joinToken? }` | `{ routerRtpCapabilities, producers[], peers[], role, polls[], participation, chatHistory[], waiting?, waitingReason? }` (password meetings need a valid joinToken; see above; chatHistory is the last 50 public chat messages, oldest first — empty when there is none, same for an admitted peer; `polls` are the room's current polls, open and closed; `participation` is `{ reactionsEnabled, pollVotingEnabled }`) |
| `create-transport` | `{ direction: 'send' \| 'recv' }` | `{ id, iceParameters, iceCandidates, dtlsParameters }` |
| `connect-transport` | `{ transportId, dtlsParameters }` | `{ ok }` |
| `produce` | `{ transportId, kind, rtpParameters }` | `{ producerId }` |
| `consume` | `{ transportId, producerId, rtpCapabilities }` | `{ id, kind, rtpParameters }` |
| `resume-consumer` | `{ consumerId }` | `{ ok }` |
| `pause-producer` / `resume-producer` | `{ producerId }` | `{ ok }` (mute/unmute) |
| `chat-message` | `{ text }` | `{ ok }` (broadcast to room with a server-assigned `id`; stored in the room history, last 50) |
| `delete-chat-message` | `{ id }` | `{ ok }` (the sender or a host/co-host/teacher only; unknown id acks an error; broadcasts `chat-message-deleted` to the room, and deletes the shared file when the message had one) |
| `reaction` | `{ emoji }` | `{ ok }` (broadcast to room; emoji must be one of 👍 👎 👏 😂 🥲 😭 🥳 🥰 😡 ☠️, max 1 per 500ms per peer; when reactions are disabled by `set-participation`, a student gets `{ ok: false, error: "reactions are disabled" }` — moderators are never blocked) |
| `hand-raise` | `{ raised }` | `{ ok }` (broadcast to room; raised is a boolean) |
| `translated-voice` | `{ on }` | `{ ok }` (listener opts in to translated-audio clips; synthesis runs only when at least one peer in the room has it on) |
| `audio-chunk` | `{ audio, source, target }` | `{ ok }` (4s mic chunk forwarded to the AI service with the selected pair (en->hi or hi->en, both directions supported); one per room at a time, `{ ok: false, error: "busy" }` while one is in flight) |
| `leave-room` | — | — |
| `admit-waiting` / `deny-waiting` | `{ socketId }` | `{ ok }` (host/co-host/teacher only; admit completes the join, deny disconnects the waiter) |
| `admit-all-waiting` | — | `{ ok, admitted }` (host/co-host only; admits every waiting peer; an empty waiting room acks admitted 0) |
| `private-message` | `{ toSocketId, text }` | `{ ok }` (relayed only if both are peers of the same room; echoed to the sender) |
| `create-poll` | `{ question, options[2-5], anonymous?, allowMultiple?, durationSeconds?, isQuiz?, correctOptionIndex? }` | `{ ok, poll }` (host/co-host/teacher only; `allowMultiple` defaults false; `durationSeconds` is an optional integer 10-3600 — the server auto-closes the poll on expiry and the view carries `endsAt`; `isQuiz` defaults false and needs `correctOptionIndex` (a valid option index), and a quiz cannot combine with `allowMultiple`) |
| `vote-poll` | `{ pollId, optionIndex }` for single-choice polls, `{ pollId, optionIndices }` for multi-choice polls | `{ ok, poll }` (single-choice: one vote per peer, a second vote errors; multi-choice: `optionIndices` is a non-empty array of distinct in-range indexes, and a re-vote while open replaces the previous selection; when poll voting is disabled by `set-participation`, a student gets `{ ok: false, error: "poll voting is disabled" }` — moderators are never blocked, and existing votes stand) |
| `close-poll` | `{ pollId }` | `{ ok, poll }` (creator or host/co-host/teacher; the closed view of a quiz poll reveals `correctOptionIndex`) |
| `set-participation` | `{ reactionsEnabled?, pollVotingEnabled? }` | `{ ok, participation }` (host/co-host/teacher only; at least one flag present; absent flags keep their value; broadcasts `participation-changed` to the room; the flags gate students only) |
| `create-breakouts` | `{ count 1-8, assignments?, durationMinutes? }` | `{ ok, session }` (host only; no assignments = auto-split evenly, host stays in main; durationMinutes is an optional 1-180 minute limit, absent = no limit — the session view carries `endsAt`, and the server recalls everyone with reason "time-up" on expiry) |
| `move-to-breakout` | `{ socketId, breakoutIndex }` | `{ ok, session }` (host only) |
| `move-to-main` | `{ socketId }` | `{ ok, session }` (host only; moves one peer from a breakout room back to the main room; the visiting host calls this for themself to return from a visit) |
| `rename-breakout` | `{ breakoutIndex, name }` | `{ ok, session }` (host only; name is 1-40 chars) |
| `set-breakout-duration` | `{ minutes }` | `{ ok, session }` (host only; minutes 1-180 re-arms the timer, 0 clears the limit) |
| `close-breakouts` | — | `{ ok }` (host only; recalls everyone like recall-breakouts and immediately closes the breakout rooms) |
| `visit-breakout` | `{ breakoutIndex }` | `{ ok, session }` (host only; the host drops into one breakout room temporarily and returns with their own move-to-main; a second visit while one is in progress is rejected) |
| `broadcast-breakouts` | `{ text }` | `{ ok }` (host only; arrives as a chat message in every breakout) |
| `recall-breakouts` | — | `{ ok }` (host only; everyone returns to the main room; breakout rooms close naturally as they empty) |
| `whiteboard-element` | `{ pageId, element }` (element without id/by/at) | `{ ok, id }` (any admitted peer while drawing is on for students; broadcasts `whiteboard-element` to the room) |
| `whiteboard-stroke` | `{ points, color, width, tool? }` | `{ ok, id }` (old stroke path, kept as a wrapper creating a stroke element — tool pen unless marker is passed; broadcasts `whiteboard-element` and the legacy `whiteboard-stroke`) |
| `whiteboard-erase` | `{ pageId, points }` (1-500 eraser points) | `{ ok, removedIds }` (any admitted peer while drawing is on for students; a student erases only their own elements, a moderator anyone's; broadcasts `whiteboard-elements-removed`) |
| `whiteboard-undo` / `whiteboard-redo` | — | `{ ok, elementId }` (own actions only; `{ ok: false, error: "nothing to undo" }` / `"nothing to redo"` when the stack is empty; undo broadcasts the removal, redo broadcasts `whiteboard-element`) |
| `whiteboard-clear` | — | `{ ok }` (host/co-host/teacher only; clears the current page only) |
| `whiteboard-add-page` | `{ name? }` | `{ ok, page }` (host/co-host/teacher only; name trimmed 1-40 chars, default Page N; broadcasts `whiteboard-page-added`, then switches the room to the new page via `whiteboard-page-changed`) |
| `whiteboard-switch-page` | `{ pageId }` | `{ ok, pageId }` (host/co-host/teacher only; everyone follows; broadcasts `whiteboard-page-changed` with the full element list) |
| `delete-whiteboard-page` | `{ pageId }` | `{ ok, pageId, currentPageId }` (host/co-host/teacher only; the last page cannot be deleted; deleting the current page moves everyone to the first remaining page; the remaining default-named pages are renumbered so the list stays Page 1..N; broadcasts `whiteboard-pages-set` with the remaining pages and `whiteboard-page-changed` with the new current page) |
| `get-whiteboard-board` | — | `{ ok, pages }` (any admitted peer; read-only full-board snapshot, pages in order with their elements, for all-pages export; no broadcast) |
| `whiteboard-add-pdf` | `{ url, pageCount }` | `{ ok, pageIds }` (host/co-host/teacher only; url must be a board-file url, pageCount 1-50; creates one page per PDF page and broadcasts `whiteboard-pages-set`, then switches to the first new page) |
| `set-whiteboard-drawing` | `{ enabled }` | `{ ok, enabled }` (host/co-host/teacher only; when off, students are rejected with "drawing is disabled" on element, stroke, erase and image creation; broadcasts `whiteboard-drawing-changed`) |
| `set-role` | `{ socketId, role }` | `{ ok }` (host only; role is co-host, teacher or student — host is never assigned, it is inherited when the host leaves; broadcasts `role-changed`) |
| `mute-all` | — | `{ ok }` (host/co-host/teacher only; pauses every other audio producer; broadcasts `mute-all` with the count) |
| `lower-hand` | `{ socketId }` | `{ ok }` (host/co-host/teacher only; no rank check — a teacher may lower a co-host's hand; broadcasts `hand-raise` with `raised: false` for the target; lowering your own hand is rejected, use `hand-raise` instead) |
| `mute-participant` | `{ socketId }` | `{ ok, count }` (host/co-host/teacher only; no rank check; pauses the target's unpaused audio producers, one-shot — the target unmutes with `resume-producer`; broadcasts `participant-muted` when anything was paused, nothing when count is 0) |
| `disable-participant-video` | `{ socketId }` | `{ ok, count }` (host/co-host/teacher only; no rank check; pauses the target's unpaused camera video producers only, never screen share, one-shot — the target re-enables their camera by toggling; broadcasts `participant-video-disabled` when anything was paused, nothing when count is 0) |
| `remove-participant` | `{ socketId }` | `{ ok }` (host/co-host/teacher only, rank-ordered — the remover must outrank the target; the target hears `removed`, then is disconnected) |
| `set-lock` | `{ locked }` | `{ ok }` (host/co-host/teacher only; locked rooms send new joiners to the waiting room; broadcasts `meeting-locked`) |
| `end-meeting` | — | `{ ok }` (host only; everyone hears `meeting-ended`, then is disconnected) |
| `start-recording` / `stop-recording` | — | `{ ok }` (host only; start fails honestly when ffmpeg is missing) |
| `quality-report` | `{ peers[] }` | `{ ok }` (client's per-peer averages, sent on leave) |

Server → client:

| Event | Payload |
|---|---|
| `peer-joined` | `{ socketId, name, avatarUrl?, role }` |
| `peer-left` | `{ socketId, name }` |
| `new-producer` | `{ producerId, socketId, kind, name, avatarUrl? }` — consume it |
| `producer-closed` | `{ producerId }` — remove the tile |
| `producer-paused` / `producer-resumed` | `{ producerId }` — mute indicator |
| `consumer-closed` | `{ consumerId, producerId }` |
| `active-speaker` | `{ producerId \| null }` — highlight the speaker |
| `chat-message` | `{ id, socketId, name, text, at, file? }` — `id` is server-assigned; file messages carry the same shape |
| `chat-message-deleted` | `{ id }` — remove that message from the chat |
| `reaction` | `{ socketId, name, emoji, at }` |
| `hand-raise` | `{ socketId, name, raised, at }` |
| `subtitle` | `{ id, socketId, name, original, translated, language, segments, source, target, at }` |
| `subtitle-audio` | `{ id, socketId, name, audio, at }` — one Piper clip per subtitle, spoken with the voice for the subtitle's target language (Hindi voice for hi, English voice for en), broadcast only when at least one peer in the room has translated voice on; `id` matches its subtitle |
| `waiting-updated` | `{ waiting: [{ socketId, name, avatarUrl?, userId?, requestedAt, reason }] }` — moderators only; reason is "host" or "admission" |
| `admitted` | full join ack for the admitted peer |
| `not-admitted` / `waiting-closed` | `{ reason }` — denied, or the meeting ended while waiting |
| `private-message` | `{ socketId, name, text, at, toSocketId, toName }` — recipient + sender echo |
| `poll-created` / `poll-updated` / `poll-closed` | `{ poll }` — live tallies; anonymous polls carry counts only; a PollView is `{ id, question, options, createdBy, anonymous, allowMultiple, status, counts, totalVotes, voters?, endsAt?, correctOptionIndex?, createdAt }` — `totalVotes` counts voters, not options picked; `endsAt` is present only on timed polls; `correctOptionIndex` appears only on a closed quiz poll (the reveal — no scoring or leaderboard) |
| `participation-changed` | `{ reactionsEnabled, pollVotingEnabled }` — a moderator changed the participation toggles; the join ack and the admitted event also carry the current `participation` so late joiners and admitted waiters see it |
| `breakout-created` / `breakout-updated` | `{ session }` — rooms + member lists, plus `endsAt` (epoch ms, null when the session has no time limit) |
| `breakout-moved` | `{ roomId, breakoutIndex, breakoutName?, session, visit? }` — move now (leave + re-join the room id through the normal join path); `breakoutIndex` is null for a return to the main room (no `breakoutName` then), and `visit: true` marks a host visit — the client shows a return control |
| `breakout-recalled` | `{ mainRoomId, reason }` — return to the main room; `reason` is "host" for a manual recall / close, "time-up" when the session duration expired |
| `breakout-broadcast` | `{ socketId, name, text, at }` — rendered as a chat message in every breakout room |
| `whiteboard-element` | `{ element }` — a new element: `{ id, pageId, type, by, at }` plus the type payload (stroke, shape, line, arrow, text, sticky, image, pdf) |
| `whiteboard-stroke` | `{ id, points, color, width, by, at }` — legacy shape, sent alongside `whiteboard-element` for the old stroke path only |
| `whiteboard-elements-removed` | `{ pageId, ids }` — erase / undo removed whole elements |
| `whiteboard-cleared` | `{ pageId, by, at }` — the current page was cleared |
| `whiteboard-page-added` | `{ page }` — `{ id, name }` of the new page |
| `whiteboard-page-changed` | `{ pageId, elements }` — everyone follows the new current page |
| `whiteboard-pages-set` | `{ pages }` — full page list `[{ id, name, elements }]` after a PDF import or a page delete |
| `whiteboard-drawing-changed` | `{ enabled }` — drawing was switched on or off |
| `recording-started` / `recording-stopped` | `{ by, at }` — REC badge on every tab |
| `meeting-ended` | `{ by }` — host ended the meeting |
| `meeting-locked` | `{ locked }` — lock state changed |
| `role-changed` | `{ socketId, name, role }` — a peer's role changed |
| `mute-all` | `{ by, count }` — server paused everyone's audio |
| `participant-muted` | `{ by, socketId, name, count }` — a moderator muted one participant (one-shot; the mutes themselves arrive as `producer-paused`) |
| `participant-video-disabled` | `{ by, socketId, name, count }` — a moderator disabled one participant's camera (one-shot; screen share untouched; the pauses themselves arrive as `producer-paused`) |
| `removed` | `{ by }` — you were removed, disconnect follows |

Typical client flow: `join-room` → `device.load({ routerRtpCapabilities })` →
`create-transport('send')` → `connect-transport` → `transport.produce(track)` →
for each existing + `new-producer`: `create-transport('recv')` → `consume` →
`resume-consumer` → attach track to `<video>`.

## Design notes

- **Rooms** are in-memory (`Map<roomId, Room>`); the last peer leaving closes
  the router and deletes the room. No database yet.
- **Workers** scale with CPU count (round-robin per room); a dead worker is
  logged — rooms pinned to it are lost (acceptable for step 1).
- **Consumers start paused**; the client resumes after attaching the track —
  avoids black frames.
- **Transports** that fail DTLS are closed with everything riding on them;
  `producer-closed` keeps client tile state consistent.
- **Codecs**: Opus audio; VP8/VP9/H264 video (client picks via `device.canProduce`).
- **Screen share** is just another video `produce` on the send transport.

## What's next

- Frontend call UI (`mediasoup-client` + `socket.io-client`): video grid,
  controls (mic/cam/screen/leave), chat — the `components/Video` and
  `components/Chat` stubs are waiting.
- Auth on `join-room` (JWT), room persistence, TURN server for
  restrictive NATs.
