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

Chat files go over HTTP (multipart upload, same trust model as the text
chat — anyone in the room can send). POST /chat-files takes fields file
+ roomId + socketId (+ optional text caption) and answers 201 with the
file record, then broadcasts a chat-message to the room carrying the
file. GET /chat-files/:id downloads it with the original filename.
At most 10 MB per file; images, PDF, text, zip, audio, video and office
docs only. Files live under CHAT_UPLOAD_DIR (default ./uploads/chat-files)
with random-UUID names; the registry is in-memory. When the room
closes (last peer leaves) every file shared in it is deleted from disk
and from the registry, and a restart sweeps any orphans left by a crash.
```

`GET /health` → `{ ok, service, workers, rooms }`.

## Tests

```bash
npm test   # Vitest — validation + subtitle helpers, no server needed
```

**Auth:** `join-room` accepts an optional `token` (auth-service JWT access
token). Valid tokens attach the user id to the peer; invalid tokens reject
the join; guests join without one.

For LAN/mobile testing (a second device joining the call), set
`MEDIASOUP_ANNOUNCED_IP` to your Mac's LAN IP (e.g. `192.168.1.42`) and open
UDP `40000–49999` in the firewall — otherwise remote peers get ICE failures
while localhost works fine.

## Signaling protocol

All client→server events are acked with `{ ok: true, … }` or `{ ok: false, error }`.

| Event | Payload | Ack |
|---|---|---|
| `join-room` | `{ roomId, name?, avatarUrl?, token? }` | `{ routerRtpCapabilities, producers[], peers[] }` |
| `create-transport` | `{ direction: 'send' \| 'recv' }` | `{ id, iceParameters, iceCandidates, dtlsParameters }` |
| `connect-transport` | `{ transportId, dtlsParameters }` | `{ ok }` |
| `produce` | `{ transportId, kind, rtpParameters }` | `{ producerId }` |
| `consume` | `{ transportId, producerId, rtpCapabilities }` | `{ id, kind, rtpParameters }` |
| `resume-consumer` | `{ consumerId }` | `{ ok }` |
| `pause-producer` / `resume-producer` | `{ producerId }` | `{ ok }` (mute/unmute) |
| `chat-message` | `{ text }` | `{ ok }` (broadcast to room) |
| `reaction` | `{ emoji }` | `{ ok }` (broadcast to room; emoji must be one of 👍 👎 👏 😂 🥲 😭 🥳 🥰 😡 ☠️, max 1 per 500ms per peer) |
| `hand-raise` | `{ raised }` | `{ ok }` (broadcast to room; raised is a boolean) |
| `translated-voice` | `{ on }` | `{ ok }` (listener opts in to translated-audio clips; synthesis runs only when at least one peer in the room has it on) |
| `audio-chunk` | `{ audio, source, target }` | `{ ok }` (4s mic chunk forwarded to the AI service with the selected pair (en->hi or hi->en, both directions supported); one per room at a time, `{ ok: false, error: "busy" }` while one is in flight) |
| `leave-room` | — | — |

Server → client:

| Event | Payload |
|---|---|
| `peer-joined` | `{ socketId, name, avatarUrl? }` |
| `peer-left` | `{ socketId }` |
| `new-producer` | `{ producerId, socketId, kind, name, avatarUrl? }` — consume it |
| `producer-closed` | `{ producerId }` — remove the tile |
| `producer-paused` / `producer-resumed` | `{ producerId }` — mute indicator |
| `consumer-closed` | `{ consumerId, producerId }` |
| `active-speaker` | `{ producerId \| null }` — highlight the speaker |
| `chat-message` | `{ socketId, name, text, at }` |
| `reaction` | `{ socketId, name, emoji, at }` |
| `hand-raise` | `{ socketId, name, raised, at }` |
| `subtitle` | `{ id, socketId, name, original, translated, language, segments, source, target, at }` |
| `subtitle-audio` | `{ id, socketId, name, audio, at }` — one Piper clip per subtitle, spoken with the voice for the subtitle's target language (Hindi voice for hi, English voice for en), broadcast only when at least one peer in the room has translated voice on; `id` matches its subtitle |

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
- Auth on `join-room` (JWT), room persistence, recording, TURN server for
  restrictive NATs.
