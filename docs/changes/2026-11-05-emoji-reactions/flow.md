# Flow — emoji reaction, tap to floating display

## Sequence

1. User taps the smiley button in `Controls`.
   - Local state `reactions` flips true; the tray renders above the bar.
2. User taps an emoji button in the tray.
   - `Controls` calls `onSendReaction(emoji)` and closes the tray
(`setReactions(false)`).
   - `CallPage` wired `onSendReaction` to `callActions.sendReaction`.
3. `CallEngine.sendReaction(emoji)` emits `reaction { emoji }` on the
Socket.IO connection and waits for the ack (errors are swallowed, same
as `sendChat`). No local Redux dispatch happens here.
4. Media-service `socket.ts` `reaction` handler:
   - Rejects if the socket is not in a room (`not in a room`).
   - Rejects if the emoji is not in `REACTION_EMOJIS`
(`unknown reaction`).
   - Rejects if the same socket reacted less than 500ms ago (`too fast`);
otherwise stores `socket.data.lastReactionAt = now`.
   - Looks up the sender name from the room peer list (fallback
"Guest") and broadcasts `reaction { socketId, name, emoji, at }` to
the whole room with `io.to(room.id).emit`, then acks `{ ok: true }`.
5. Every client in the room (including the sender) receives `reaction`.
   - `CallEngine` (registered in `join()`) dispatches
`reactionReceived` with a client-side id
(`at + "-" + socketId + "-" + random`) and `mine` (socketId matches
own socket id).
   - `callSlice` appends it to `state.reactions`, capped at 20 entries.
6. `ReactionOverlay` (rendered inside the relative video container in
`CallPage`) maps `state.reactions` to motion elements inside a fixed
`h-56` strip anchored `bottom-32` (clear of the Controls bar), items
packed to the strip's bottom edge (`justify-end`), no `overflow-hidden`:
   - Animate from opacity 0 / y 0 / scale 0.6, rising to y -160 /
scale 1.15 over 2.5s with opacity keyframes (fade in, hold, fade out
near the top), showing the emoji and the sender name ("You" for own
reactions). The item never goes below its start point, so the whole
float stays on the black video area.
   - `onAnimationComplete` dispatches `reactionRemoved({ id })`;
`callSlice` filters that id out, so the list self-cleans.
   - The overlay is `pointer-events-none`, so it never blocks clicks
on tiles or Controls.

## Failure paths

- Socket not connected: `sendReaction` no-ops (no engine, no socket).
- Server rejects (not in room / unknown emoji / too fast): the ack
rejects, the client ignores it, nothing floats anywhere.
- A reaction arriving after the user left: `leave()` dispatches
`callEnded`, which resets the slice including `reactions`.
