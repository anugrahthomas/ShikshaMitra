# Flow — hand raise, tap to badge

## Sequence

1. User taps the hand button in `Controls`.
   - `Controls` no longer keeps its own `handRaised` state; it calls
`onToggleHandRaise`.
   - `CallPage` wired `onToggleHandRaise` to
`callActions.toggleHandRaise`.
2. `CallEngine.toggleHandRaise()` flips its private `handRaised` flag
and emits `hand-raise { raised }` on the Socket.IO connection, waiting
for the ack.
   - If the emit fails, the flag flips back, so the next tap sends the
correct value.
3. Media-service `socket.ts` `hand-raise` handler:
   - Rejects if the socket is not in a room (`not in a room`).
   - Rejects if `raised` is not a boolean
(`raised must be a boolean`).
   - Looks up the sender name from the room peer list (fallback
"Guest") and broadcasts `hand-raise { socketId, name, raised, at }`
to the whole room with `io.to(room.id).emit`, then acks `{ ok: true }`.
4. Every client in the room (including the sender) receives
`hand-raise`.
   - `CallEngine` (registered in `join()`) dispatches
`handRaiseReceived { socketId, name, raised }`.
   - `callSlice`: if `socketId` equals the client's own socket id,
`state.handRaised` is set; otherwise the matching peer's
`handRaised` is set (an unknown peer is added to the list, like a
new producer).
5. Rendering:
   - `CallPage` builds tiles from `call.peers` and `call.handRaised`,
so each tile carries the current `handRaised` flag; the tiles memo
depends on `call.handRaised` as well as `call.peers`.
   - `VideoCard` renders the amber "✋ Hand raised" badge at the
tile's top-left when `tile.handRaised` is set.
   - `Controls` reads `call.handRaised` for the sky-600 button
highlight.
6. Lowering: the same flow runs again with `raised: false` — badge and
highlight clear everywhere.

## Failure / edge paths

- Socket not connected: `toggleHandRaise` no-ops (no engine, no socket).
- Server rejects (not in room / raised not a boolean): the ack rejects,
the engine reverts its flag, nothing changes anywhere.
- Participant leaves: `peer-left` removes the peer from Redux, so a
stale raised hand disappears with the tile. Own leave dispatches
`callEnded`, which resets `handRaised` to false.
- Late joiner: a raised hand is not part of the join ack, so a
participant who joins after someone raised their hand will not see
the badge until that person lowers and re-raises. (Known limitation —
see explain.md.)
