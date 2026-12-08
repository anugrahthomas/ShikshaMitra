# Explain — Milestone 2: live translated subtitles (5 Nov 2026)

## Why chunks over Socket.IO instead of mediasoup audio piping

Milestone 3's full design imagines the mic's RTP stream being tapped
on the server (plain transport, ffmpeg, continuous audio). That is the
right shape for Milestone 6's continuous translated RTP, but it is a
lot of machinery for a first live version: a new transport type, an
ffmpeg pipeline, and audio plumbing that has to stay in sync with the
call. Socket.IO binary chunks reuse the signalling connection that is
already there, need no new dependencies, and degrade cleanly — if the
AI service is down, only audio-chunk acks fail and the call is
unaffected. The 4s chunking also matches how the M1 service was built:
file in, text out. The cost is latency (about 5-6s from speech to
subtitle) and no word-by-word streaming; both are acceptable for
subtitles and are exactly what M6 revisits.

## Why the browser never calls the AI service directly

The M2 design as first sketched had the React app POST chunks straight
to port 4004. Routing through the media-service instead gives three
things for free: the speaker is already identified there (socket id,
name, and the auth-service user id when they joined with a token), so
the subtitle carries a trustworthy speaker instead of a client-claimed
name; the one-speaker-at-a-time rule can be enforced per room in one
place; and the AI service stays a server-side dependency with no CORS
or exposure questions. The gateway needs no new proxy route.

## Why "busy" drops instead of queuing

A queue would let a fast speaker (or two speakers) build up minutes
of stale audio behind a slow CPU, and every queued chunk would surface
as a subtitle long after it was spoken. Dropping is the honest
behaviour for live subtitles: the next 4s chunk is only seconds away,
and the room lock guarantees the subtitle on screen always belongs to
the most recent completed chunk. The AI-side lock does the same across
rooms, so two rooms cannot thrash the CPU together.

## Why silence is gated in the browser

Whisper hallucinates on silence — it invents words for quiet audio.
Sending every 4s of room tone to the AI service would waste CPU and
sprinkle invented subtitles over the call. The AnalyserNode gate costs
nothing (it reads the mic stream that already exists) and drops quiet
windows before they leave the browser. The 0.02 RMS threshold is a
starting value, not a law: it is one constant in
frontend/src/call/subtitles.ts, documented as tunable.

## Why capture is speaker-gated

Capture runs only while the speaker has subtitles on and the mic is
live. The alternative — always-on capture for everyone — would send
every participant's audio to the AI service in every call, whether
anyone wants subtitles or not. Speaker-gating keeps the CPU cost tied
to an explicit choice. The trade-off is that a listener cannot get
subtitles from a speaker who has them off; fixing that is Milestone 5
("share translated streams between listeners"), which needs a room-
level subtitle subscription rather than a per-speaker toggle.

## Why subtitles are per-listener on display

The server broadcasts to the whole room, but each client only shows
subtitles if it has them on. A listener who finds them distracting
turns them off without affecting anyone else. This mirrors how chat
and reactions already work: the room event is shared, the display is
local.

## What this means for Milestone 3

M3 as written is now done in substance: mic captured separately (a
second consumer of the same track), audio frames sent to Node.js
(Socket.IO binary), associated with authenticated participants (peer
name + server-side user id), one speaker at a time (room lock + AI
lock). What M3 did not get is the RTP-level plumbing — that moves to
M6 with continuous translated RTP, where it belongs. So the next
milestone is M4 (Piper Hindi voice), and M3 can be marked folded into
M2 rather than built separately.

## Known limits (carried forward)

- About 5-6s latency; no streaming partial subtitles.
- English speech assumed; Whisper auto-detects but the pair is en->hi.
- One speaker at a time per room; overlapping speech loses the
  second speaker's chunk.
- Subtitles are not stored: late joiners see nothing past, and a
  refresh clears them.
- The overlay sits bottom-centre above Controls; on narrow screens it
  can sit near the reaction float (right edge) but they do not share
  the same space.
