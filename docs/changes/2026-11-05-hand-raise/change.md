# Change — hand raise in calls (5 Nov 2026)

## What changed

The hand button in the call Controls bar used to be local-only: it lit
up sky blue for the person who tapped it and nobody else could see it.
Now raising a hand is a real room-wide state — everyone sees a
"✋ Hand raised" badge on the raiser's video tile, and the button stays
highlighted for as long as the hand is up. Tapping again lowers it.

## Files changed

- `backend/services/media-service/src/signaling/socket.ts` — new
`hand-raise` handler: `raised` must be a boolean, otherwise the event
is rejected; broadcasts `hand-raise { socketId, name, raised, at }` to
the whole room. Protocol comment updated.
- `backend/services/media-service/README.md` — `hand-raise` rows added to
both signaling tables.
- `frontend/src/call/protocol.ts` — `HandRaiseIn` interface.
- `frontend/src/store/callSlice.ts` — `handRaised` on `PeerState` and on
the call state (own hand), `handRaiseReceived` reducer (own socket id
updates own state, others update the peer; unknown peer is added).
- `frontend/src/call/engine.ts` — listens for server `hand-raise`, new
`toggleHandRaise()` + `callActions.toggleHandRaise`; engine keeps its
own `handRaised` flag (reverted if the emit fails, cleared on leave).
- `frontend/src/components/Video/Controls.tsx` — the local `handRaised`
`useState` is gone; the button now reads the `handRaised` prop and
calls `onToggleHandRaise`. Same sky-600 highlight, same design.
- `frontend/src/components/Video/VideoCard.tsx` — `Tile.handRaised`, and
an amber "✋ Hand raised" badge at the tile's top-left when set.
- `frontend/src/pages/CallPage.tsx` — tiles carry `handRaised` (own tile
from `call.handRaised`, remote tiles from the peer), Controls gets
`handRaised` + `onToggleHandRaise`.

## What deliberately did not change

- No new dependencies.
- Captions, ear and more-options buttons: still local-only, unchanged.
- No hand-raise order/queue, no auto-lower timer, no sound: a raised
hand stays up until the person lowers it or leaves the call.
- No persistence: hand state is live-only and dies with the room.

## Verification status

- Files written and read back on the Mac; no build or runtime test was
run by the assistant (files-only access — the user runs the app).
- To verify: restart media-service + frontend, join a room in two tabs,
raise a hand in one tab, confirm the badge appears on that person's
tile in both tabs and the button stays highlighted; tap again to lower
it and confirm the badge disappears everywhere.
