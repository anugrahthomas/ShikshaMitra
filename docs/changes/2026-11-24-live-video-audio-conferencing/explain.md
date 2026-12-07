# Explain — Live Video and Audio Conferencing

## Why frontend-only

Every missing item turned out to be client state or client media handling. The server already provides the SFU, active-speaker events, and the join flow that reconnection reuses. No protocol change was needed: device switching is producer.replaceTrack, speaker view and local mute are pure client rendering, fullscreen is a DOM API, and reconnection re-runs the existing join.

## Placement decisions

- The device pickers live on the mic and camera buttons, in the free space the user left: a chevron as a second child inside each pill. The popovers anchor to the Controls relative wrapper above the bar, like the emoji panel — the scrolling button row would clip them. The speaker picker sits inside the mic popover because audio output belongs with audio input.
- Device ids are stored in localStorage (last:device:mic, cam, speaker) and re-applied at join with deviceId ideal, not exact: exact would fail the whole join if the device is unplugged; ideal degrades to the default. The actually-acquired ids are recorded after join, so the UI never claims a device that is not live.
- Speaker view state (layout, pin) lives in Redux, not local state, because CallPage, VideoGrid and Controls all read it, and because the reconnection rejoin needs to snapshot and restore it. Fullscreen state is the opposite: only CallPage and its Controls button need it, so it is CallPage local state synced by fullscreenchange.
- Pin identity is by participant (socketId, or local), not tile id: a tile id changes when a peer toggles their camera, which would silently drop the pin. The pin clears in peerLeft because that reducer is the one place that cannot go stale; the selector's fallback is defense-in-depth only.
- Local mute is a separate record (peerMutedLocally) rather than reusing the remote audioMuted flag, which means the peer muted themselves. Mixing the two would show the wrong badge and could leak into moderation paths.
- Reconnection reuses the switchRoom teardown-and-rejoin pattern instead of inventing one, and the rejoin is triggered by the socket connect event plus a reconnectPending flag rather than the manager reconnect event, because that needs no manager access and cannot fire before the first connect. The token is re-read live because the join-time token may have rotated since. Socket.io reconnection defaults were left alone: the rejoin is driven by the reconnected socket, not custom timers, and there was no concrete reason to tune backoff.

## What was deliberately not done

- No codec or simulcast change: the 900 kbps simulcast cap may limit delivered 720p, but the brief said not to redesign the codec stack, and capture is already 1280 by 720 ideal.
- No per-peer volume slider: the tile overlay is crowded, a slider would fight tile-click-to-pin, and mute covers the need. The wiring point is documented in change.md.
- No ICE-level renegotiation in reconnection: a failed mediasoup transport still only logs a warning. Covering it would mean renegotiating transports mid-call, which is a separate change.
- No server-side per-participant mute: that is moderation, not a local control, and belongs with the moderation work if wanted.
- No toast on a failed device switch: the picker stays open and the old device keeps working, which is the safe failure mode; a toast system does not exist in this UI.

## Limits to know

- Device labels are empty until camera/mic permission is granted; the fallbacks (Microphone 1, etc.) exist for exactly that window.
- Safari has no setSinkId, so there is no speaker picker there at all — the section is hidden, not disabled.
- A stale pin can survive a rejoin if the pinned peer never returns; the large-tile resolver falls through to the speaker or first tile, so it renders fine, and peerLeft clears it if that peer later leaves.
- While reconnecting, the grid shows the last-known peers with possibly frozen streams until the rejoin lands; the rejoin briefly passes through joining, so the loader flashes between the banner and the restored grid.
- The engine socket handlers are covered only via the pure decision core in reconnect.ts, the same as the admit/deny handlers were — there is no socket.io test harness in this project.
