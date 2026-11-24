# Working — emoji reactions in calls

## How to use it

1. Join a call room.
2. In the bottom Controls bar, tap the smiley button — the emoji tray
opens above the bar (same 10 emoji as before).
3. Tap an emoji. The tray closes and the emoji floats up over the video
grid on every participant's screen, with your name under it ("You" on
your own screen). It fades out after about 2.5 seconds.
4. Tap the smiley again to send another one.

## How it works (short version)

- The tray sends the emoji through the existing Socket.IO connection to
the media-service (`reaction` event, acked like `chat-message`).
- The media-service checks the emoji is one of the 10 allowed, checks the
sender has not sent one in the last 500ms, then broadcasts a `reaction`
event to the whole room — including the sender, so everyone sees the
same thing.
- The frontend engine puts the reaction into Redux (`call.reactions`).
- `ReactionOverlay` renders each reaction as a floating motion element
and removes it from Redux when its animation finishes.

## Limits

- One reaction per 500ms per participant (server-side). Faster taps get
an ack error and are dropped — the client does not retry.
- At most 20 floating reactions are kept in Redux; older ones are dropped
if a storm arrives.
- Reactions are not saved anywhere and do not appear in chat history.
- An invalid emoji (anything outside the 10) is rejected by the server
with an `unknown reaction` error.

## How to run / verify

```
# from the project root (npm run dev:all also works)
cd backend/services/media-service && npm run dev   # :4001
cd frontend && npm run dev                          # :5173
```

Then join the same room in two browser tabs, send an emoji from one tab,
and check it floats in both. Also check: a second emoji sent immediately
after the first is dropped (500ms throttle), and the tray closes after
each tap.

## If it does not work

- No floating emoji anywhere: check the media-service restarted after
this change (the `reaction` handler is server-side) and the browser
console for a `reaction timed out` warning.
- Emoji floats only on the sender's tab: the broadcast path is broken —
check the gateway Socket.IO proxy (`VITE_MEDIA_URL`) the same way chat
is checked, since reactions travel the same socket.
