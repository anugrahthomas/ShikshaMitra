# Change — emoji reactions in calls (5 Nov 2026)

## What changed

The emoji tray in the call Controls bar used to be dead: 10 emoji sat in a
popup with no click handler, so reactions were local decoration only. Now
tapping an emoji sends it to everyone in the room, and every participant
sees it float up over the video grid with the sender's name.

Emoji set (unchanged from the tray that already existed):
👍 👎 👏 😂 🥲 😭 🥳 🥰 😡 ☠️

## Files changed

- `backend/services/media-service/src/signaling/socket.ts` — new `reaction`
handler: allowlist check, 1-per-500ms throttle per socket, broadcast to
the room. Protocol comment updated.
- `backend/services/media-service/README.md` — `reaction` rows added to
both signaling tables.
- `frontend/src/call/protocol.ts` — `REACTION_EMOJIS` (the shared 10-emoji
list), `ReactionEmoji` type, `ReactionIn` interface.
- `frontend/src/store/callSlice.ts` — `ReactionState`, `reactions` list,
`reactionReceived` / `reactionRemoved` reducers.
- `frontend/src/call/engine.ts` — listens for server `reaction` events,
new `sendReaction()` + `callActions.sendReaction`.
- `frontend/src/components/Video/Controls.tsx` — the 10 hardcoded spans
became buttons mapped over `REACTION_EMOJIS`; tapping one sends it and
closes the tray. New `onSendReaction` prop. Visual design untouched.
- `frontend/src/components/Video/ReactionOverlay.tsx` — NEW: floating
reactions over the video grid (rise + fade over ~2.5s, sender name below).
- `frontend/src/pages/CallPage.tsx` — renders `ReactionOverlay` and passes
`onSendReaction` to Controls.

## What deliberately did not change

- No new dependencies (motion was already installed).
- Hand raise, captions, ear and more-options buttons: still local-only,
unchanged.
- Chat behaviour unchanged; reactions reuse its broadcast pattern.
- No persistence: reactions are live-only, never stored.
- No change to the Nexa ERP docs trio rule — this quartet
(`change.md`, `working.md`, `flow.md`, `explain.md`) is the `last`
project rule only.

## Verification status

- Files written and read back on the Mac; no build or runtime test was run
by the assistant (files-only access — the user runs the app).
- To verify: restart media-service + frontend, join a room in two tabs,
tap an emoji in one tab, confirm it floats in both tabs.

## Fix — reactions went below the video area (5 Nov 2026, same day)

- Cause: the overlay strip sat at `bottom-24`, right at the top edge of
the Controls bar, and each floating item started at `y: 24` — 24px below
its slot — so its first frames rendered underneath the video grid,
behind/below the Controls bar. The strip's `overflow-hidden` could also
clip the rising emoji.
- Fix (`ReactionOverlay.tsx` only): strip moved to `bottom-32` with a
fixed height (`h-56`) and `justify-end`, `overflow-hidden` removed;
items now start at `y: 0` and rise to `y: -160`, fading out near the top
(opacity keyframes), so the whole float stays on the black video area
above the Controls bar.
