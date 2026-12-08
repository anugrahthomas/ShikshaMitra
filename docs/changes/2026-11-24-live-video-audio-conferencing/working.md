# Working notes — Live Video and Audio Conferencing

Frontend-only change. No new dependency, no server change, no env change. The dev server picks frontend changes up with HMR; restart it if the new files do not appear.

## Runbook (in order)

1. In frontend: npm test — expect 217 tests to pass (devices 15, speakerView 23, reconnect 10, plus the rest of the suite). The layout menu and header fullscreen button have no unit tests; they are covered by the two-tab checks below.
2. In frontend: npm run build — this is the real merge check. The change touched engine.ts, callSlice.ts, Controls.tsx, CallPage.tsx, VideoGrid.tsx and VideoCard.tsx plus the new LayoutMenu.tsx; each edit was verified by read-back, but only the build proves the combined tree typechecks. If it fails, paste the error — it will be a small prop or type mismatch in a shared file, not a design problem.
3. Restart the frontend dev server if it was running before the change, then run the two-tab checks below.

## Two-tab checks

Device selection (two tabs in one call, second tab on a different device or with a headset if you have one):
- Click the chevron beside the mic button: the Microphone list and the Speaker list appear. Pick a different microphone: the other tab still hears you, the call does not drop, and the checkmark moves to the new mic. Pick a speaker: peer audio moves to it (on a browser with setSinkId; Safari hides the Speaker section entirely).
- Click the chevron beside the camera button: the Camera list appears. Pick another camera: your tile switches cameras without the call dropping, and the choice survives a page reload (stored in localStorage).
- Plug in a headset while the picker is open: the lists refresh with the new device.
- Mute your mic, then switch microphones: you stay muted (no pause/resume signalling, no unmute surprise).

Speaker view and layout menu (two tabs):
- In the call, tap the layout button in Controls (grid icon, after People): the Layout menu opens on the right. Pick Speaker view: one large tile plus a filmstrip below. Pick Side: the filmstrip moves to the right side. Pick Bottom: it goes back below. Pick Gallery view: back to the grid. Pick List view: one speaker large with the rest as name rows down the right side — the speaker's own row is not in the list.
- Speak in tab B: tab A's large tile follows the speaker. Click tab B's tile in tab A: it pins (amber ring), and speaking in tab A no longer moves the large tile. Click it again to unpin.
- Close tab B while it is pinned: tab A falls back to the active speaker with no stuck pin.
- In List view, speak in tab B: tab A shows a green dot on tab B's row. Mute tab B: its row shows a red mic-off icon. Raise a hand in tab B: its row shows an amber Hand badge.

Participant controls (two tabs):
- In tab A, hover tab B's tile and tap the mute button: tab B goes silent in tab A only (tab B still hears tab A). Tap again to unmute. The translated-voice ducking still mutes all peer audio while a clip plays.

Fullscreen:
- Tap the fullscreen button in the header, next to Connected: the whole call page fills the screen with the header and the Controls bar still visible. Press Escape: it exits and the button icon follows. The button is hidden on browsers without fullscreen support.

Reconnection:
- Two tabs in a call. Stop the media-service briefly (or turn Wi-Fi off and on on one machine): the affected tab shows Reconnecting in the header and an amber banner, then rejoins on its own when the service is back — same room, same name, no ghost peer in the other tab, and your layout, filmstrip position, pin and locally-muted peers are kept. Leave still works while the banner is up.
- If the rejoin itself fails, the tab falls to the existing Could not join the call screen.

## If something is off

- Device lists show Microphone 1 / Camera 1 with no real names: permission labels only appear after the browser has granted camera/mic — join the call first, then open the picker.
- A device switch fails: the picker stays open, the old device keeps working, and no toast appears (known limit). Pick another device or close the picker and retry.
- The call does not come back after a network drop: check the media-service is running, then leave and rejoin — the rejoin path covers transport drops, not a dead server or ICE failure.
