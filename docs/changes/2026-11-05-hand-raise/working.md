# Working — hand raise in calls

## How to use it

1. Join a call room.
2. In the bottom Controls bar, tap the hand button. It turns sky blue
and stays that way while your hand is up.
3. Everyone in the room sees an amber "✋ Hand raised" badge at the
top-left of your video tile (or your avatar tile, if your camera is
off).
4. Tap the hand button again to lower your hand: the button returns to
normal and the badge disappears from your tile on every screen.
5. If someone leaves the call, their tile — and their raised hand — go
with them.

## How it works (short version)

- Tapping the button calls `callActions.toggleHandRaise()`, which flips
the engine's local flag and emits `hand-raise { raised }` to the
media-service.
- The media-service checks `raised` is a boolean, then broadcasts
`hand-raise { socketId, name, raised, at }` to the whole room —
including the sender, so everyone (including you) updates from the
same event.
- The frontend engine puts it into Redux: your own socket id updates
`call.handRaised`, anyone else's updates that peer's `handRaised`.
- `CallPage` passes the flag into each tile; `VideoCard` renders the
badge when it is set. `Controls` reads `call.handRaised` for its
highlight.

## Limits

- A raised hand has no timeout: it stays up until lowered or the
participant leaves. There is no queue or ordering of raised hands.
- If the emit fails (e.g. the socket dropped), the engine reverts its
local flag, so the button does not lie about the state.
- A `hand-raise` from a socket the client has never seen adds that peer
to the list, the same way a new producer does.

## How to run / verify

```
# from the project root (npm run dev:all also works)
cd backend/services/media-service && npm run dev   # :4001
cd frontend && npm run dev                          # :5173
```

Join the same room in two browser tabs. Raise a hand in tab A and check
the badge shows on that person's tile in both tabs; lower it and check
it clears in both. Also check the button highlight follows the badge.

## If it does not work

- Badge shows only on your own tab: the broadcast path is broken —
check the media-service restarted after this change, and the gateway
Socket.IO proxy (`VITE_MEDIA_URL`), the same way chat is checked.
- Button highlights but no badge anywhere: the tile is not receiving
`handRaised` — check the browser console for a `hand-raise` event
arriving and the Redux `call` state for the peer entry.
