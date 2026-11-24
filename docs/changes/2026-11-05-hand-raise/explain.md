# Explain — why hand raise works this way

## The problem

The hand button already existed in the Controls bar and already looked
right — sky blue when "raised" — but the state lived in a local
`useState` inside `Controls`. Only the tapper saw it. A hand raise is
only useful if the room sees it, so the button had to become real
room state, like mute state already is.

## Why broadcast through the media-service (not local-only)

Same reasoning as emoji reactions and chat: the media-service is the
one place every participant is connected to, so it is the source of
truth. The client emits, the server validates, the server broadcasts to
the whole room including the sender. Every client then renders the same
`hand-raise` event, and the sender needs no special-case local update
— the echo updates their own button and tile too.

## Why the engine keeps its own flag

`toggleHandRaise` needs to know the current value to flip it, but the
engine only receives a `dispatch` — it does not read the Redux store.
Giving the engine a small private `handRaised` boolean keeps the toggle
self-contained, and it is the same shape as the mic/camera toggles,
which read the producer's paused state. The flag is reverted if the
emit fails and cleared on leave, so it cannot drift far from the
server-echoed Redux state.

## Why the badge lives on the tile, not in a list

A raised hand is about a person, and the person's tile is where every
participant is already looking. An amber "✋ Hand raised" badge at the
tile's top-left (the mic-off badge already owns the top-right) is
visible without adding a new panel or list, and it works when the camera
is off too, because the badge is part of `VideoCard`, not the video
element. The button highlight is kept as well, so the raiser gets
confirmation without hunting for their own tile.

## Why no throttle, queue, or timer

Hand raises are rare, deliberate toggles — unlike emoji, nobody mashes
them. A throttle would only add a failure mode. There is no queue or
ordering because the ask was a hand-raise indicator, not a speaker
queue; and no auto-lower timer because a hand that drops on its own
defeats the point (the host may take a while to notice it).

## Known limitation: late joiners

Raised-hand state is not stored on the server per peer and is not part
of the `join-room` ack (`peers[]` / `producers[]`). A participant who
joins after someone raised their hand will not see the badge until that
person lowers and re-raises. Fixing that means storing `handRaised` on
the room's `Peer` (like `avatarUrl`) and including it in the peer list
— a small follow-up if it matters.

## What was not done, and why

- No hand-raise sound or toast: the badge + button highlight already
signal it, and sounds need a mute policy of their own.
- No host controls (lower someone else's hand): there is no host role
in the call yet, so there is nobody to grant that power to.
- Captions, ear and more-options were left alone: separate features
with their own undecided behaviour.
