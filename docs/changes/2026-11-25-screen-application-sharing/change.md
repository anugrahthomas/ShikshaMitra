# Screen & Application Sharing (25 Nov 2026)

Audit-then-build, frontend-only. No server change, no new dependency, no new env var. The media-service needs no restart; only the frontend changes.

## Audit findings, per item in the brief

1. Full-screen sharing — already present. The engine calls getDisplayMedia with video true and audio false and no displaySurface restriction, so the browser picker offers Entire Screen, Window and Tab. Verified in engine.ts, unchanged.
2. Entire desktop sharing — already present, same call.
3. Application/window sharing — already present, same call.
4. Browser tab sharing — already present, same call.
5. Screen sharing permissions — was missing as user feedback. Deny, cancel, an unsupported browser and a failed produce all landed in one console.warn; the button silently stayed on Share screen and nothing told the user why or to retry. Now built (see below).
6. Stop sharing — was present on all three paths (Controls button toggle, the browser chrome Stop sharing via track.onended, and remote stop via producer-closed to peerScreenStopped), with two real bugs: two rapid clicks could open two pickers and two producers, because the only guard checked the already-created producer; and a produce failure after a successful capture never stopped the captured track, so the browser kept showing its sharing indicator with no tile and no state. Both fixed (see below).
7. Screen-sharing indicators — was missing beyond the tile itself. The only you-are-sharing signal was the Controls button turning sky blue, and list-view rows showed no mark at all for a sharer. Now built: a header badge naming the presenter, and a Sharing chip on list-view rows.
8. Presenter identification — was partial. The screen tile already showed the sharer name plus a Screen badge, but no presenter label existed anywhere. Now built: the header badge names the presenter (You are presenting, Ana is presenting, and the multi-sharer forms).
9. Multiple sharing permissions controlled by host — explicitly deferred to the future host-management build, not built here. The server allows any admitted peer to share and places no limit on simultaneous sharers; that stays as it is until host management decides the policy.

## What was built

- Error reporting for a failed start. New pure helpers in src/call/screenShare.ts: screenShareErrorMessage maps the failure to one plain sentence (NotAllowedError and SecurityError share the blocked-or-cancelled message, NotFoundError asks for a screen, window or tab, AbortError says cancelled, anything else falls back to a plain retry message); isScreenShareSupported reports whether getDisplayMedia exists on the page. The engine dispatches screenShareErrorSet on failure, including the unsupported-browser case and the no-track case, and clears the error on the next start attempt. CallPage renders the error as a red banner under the header, next to the mute-all notice, with a dismiss button.
- In-flight start guard. The engine gains a screenShareStarting flag: a second toggle while a start is in flight (picker open or produce resolving) is ignored, so two rapid clicks can no longer open two pickers or leak a second producer.
- No leaked capture on failure. startScreenShare now keeps the captured stream in a local variable and stops its tracks in the catch path, so a failed produce leaves no live capture behind.
- Presenter header badge. CallPage computes a presenter label from call.sharingScreen plus the peers with a screenProducerId, using the pure presenterLabel helper, and renders it as a sky badge next to Connected, REC and the role badges: You are presenting, Ana is presenting, Ana and 1 more are presenting, You and Ana are presenting, You and 2 others are presenting. It appears and disappears with the shares, including when a remote peer starts or stops.
- List-view sharing chip. Tile and ListRowRef gain an optional sharing flag, set in CallPage from call.sharingScreen (own camera tile) and each peer screenProducerId (peer camera tile, so the row the list dedupes to carries it). VideoGrid list rows render a sky Sharing chip with a MonitorUp icon when the flag is set. The sharer own row never shows a duplicate: the row comes from the camera tile, the screen tile is separate.

## Files changed

- frontend/src/call/screenShare.ts (new) — screenShareErrorMessage, isScreenShareSupported, presenterLabel.
- frontend/src/call/engine.ts — screenShareStarting flag, unsupported-browser and failure reporting, track cleanup on failure, imports.
- frontend/src/store/callSlice.ts — screenShareError state, screenShareErrorSet reducer, exported alongside the other actions.
- frontend/src/pages/CallPage.tsx — presenter badge in the header, error banner with dismiss, sharing flag on camera tiles.
- frontend/src/components/Video/VideoCard.tsx — Tile gains the optional sharing flag.
- frontend/src/call/speakerView.ts — ListRowRef gains the optional sharing flag.
- frontend/src/components/Video/VideoGrid.tsx — Sharing chip on list-view rows, MonitorUp import.

## Tests

17 new, all frontend. tests/screenShare.test.ts (new, 15): error messages for NotAllowedError, SecurityError, NotFoundError, AbortError, a generic error and a non-object failure; isScreenShareSupported false with no navigator, true with a stubbed getDisplayMedia, false without it; presenterLabel for nobody, self only, one peer, two peers, self plus one, self plus two. tests/callSlice.test.ts (+1): screenShareErrorSet stores and clears. tests/speakerView.test.ts (+1): listRows keeps the sharing flag on the row tile. Expected suite total: 234.

## Known limits (unchanged from before this change)

- No system audio in shares: getDisplayMedia is called with audio false, so a shared video plays silently for viewers.
- A share is dropped on reconnect and on a breakout-room move (leave closes the screen producer); the user re-shares by hand. Nothing resumes it.
- A screen tile can still not be pinned (the pin button is absent on screen tiles). The large tile resolves to a shared screen first, so pinning a participant mid-share only takes effect when the share ends — see the follow-up below.
- Several people can share at once; each share adds a tile. No limit is enforced — that policy belongs to the future host-management build (item 9).
- The server trusts the client-declared source field on produce: any string is accepted and there is no role check on producing. Unchanged; the host-management build is the place to revisit it.

## Follow-up (25 Nov 2026): shared screen goes full-window automatically

At the user's request: when someone shares, the screen goes large and everyone else falls to the filmstrip on the side or bottom, without anyone touching the layout menu. Frontend-only, no server change.

- Large-tile resolution changed in speakerView.ts: resolveLargeTileId gains a fourth argument, the screen tile id, and the priority is now screen, then pinned, then active speaker, then first tile. The pin is never cleared by a share, so a pinned participant takes over again when the share ends; a share that starts while already in speaker view just swaps the large tile. With several sharers, the first screen tile (join order) goes large and the other screens sit in the filmstrip.
- Auto-switch in the slice: callSlice gains layoutBeforeShare (null when no auto-switch is in effect) plus layoutAutoSwitchedForShare (saves the replaced layout, sets speaker view) and layoutRestoredAfterShare (returns to the saved layout, no-op otherwise). CallPage runs an effect on the screen tile: share starts outside speaker view and no auto-switch is in effect, it dispatches the auto-switch; the last share ends and a layout was saved, it dispatches the restore. Joining a room where someone already shares auto-switches the same way.
- A layout the user picks mid-share is respected: layoutChanged and pinChanged rewrite the saved layout when one is in effect, so the share-end restore returns to the user's pick instead of yanking them back, and the effect never re-fires over their choice. joinStarted resets the saved layout (it comes from initialState), so a reconnect during a share re-applies the auto-switch on rejoin instead of restoring stale state.
- Tests: 7 new in tests/speakerView.test.ts (shared screen beats the speaker, beats a pin, falls back when the screen is gone; auto-switch saves and restores, mid-share layout pick rewrites the restore target, restore is a no-op with no auto-switch, pinning mid-share makes speaker view the restore target). Expected suite total: 241. The effect itself and the filmstrip placement have no unit tests (DOM); the manual checks are in working.md.
