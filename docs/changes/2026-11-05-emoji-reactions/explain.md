# Explain — why emoji reactions work this way

## The problem

The Controls bar already had a reaction tray with 10 emoji, but tapping
one did nothing: the emoji were plain spans with no click handler and no
server event behind them. Reactions were local decoration, so the feature
read as broken rather than missing.

## Why broadcast through the media-service (not local-only)

A reaction is only fun if the other people in the room see it. Doing it
locally would mean only the sender sees their own emoji. So reactions
follow the exact pattern chat already uses: client emits, server
validates, server broadcasts to the whole room including the sender.
That also keeps one source of truth — every client renders the same
`reaction` event, and the sender needs no special-case local echo.

## Why the server validates the emoji

The tray only offers 10 emoji, but any Socket.IO client could emit
anything. The allowlist in `socket.ts` (mirrored as `REACTION_EMOJIS` in
`frontend/src/call/protocol.ts`) means a malicious or buggy client
cannot inject arbitrary text or oversized payloads into everyone's call
UI. Keeping the two lists identical is a deliberate duplication: the
frontend list drives the tray, the server list is the enforcement.

## Why a 500ms throttle

Emoji buttons invite mashing. Without a throttle one participant could
flood the room and the Redux list. 500ms is slow enough to stop spam and
fast enough that deliberate repeated reactions (applause) still feel
responsive. The client does not retry a throttled reaction — a dropped
emoji is not worth a queue.

## Why Redux holds reactions, but only briefly

Reactions are UI state: they arrive on the socket, the overlay renders
them, and they expire. Redux (`call.reactions`) fits because the engine
already dispatches every other live event there, and the overlay is a
plain `useSelector` render. Nothing non-serialisable is stored — just
id, socketId, name, emoji, timestamp, mine. The 20-item cap and the
animation-driven removal keep the list from growing during a storm, and
`callEnded` clears it on leave.

## Why the tray closes after each tap

One tap, one reaction, tray gone — the call UI is back to full video.
Reopening is a single tap on the smiley button. Keeping the tray open
would invite accidental taps and cover the video grid.

## What was not done, and why

- No reaction counts / tallies and no persistence: reactions are
momentary by design, like in Meet; storing them would add a database
for no user value right now.
- No per-tile burst on the sender's video: the floating overlay already
names the sender, and anchoring to tiles adds layout complexity for
little gain.
- Hand raise, captions, ear and more-options were left alone: they are
separate features with their own (undecided) behaviour, not part of
making the existing emoji tray work.
