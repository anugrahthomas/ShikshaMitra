# Flow — Live Video and Audio Conferencing

## Device selection

Join a call (media permission granted at join, so device labels exist). The mic and camera pills in the Controls bar each carry a small chevron beside the toggle button. Tapping a chevron opens a popover anchored above the bar: the mic popover lists Microphones, then Speakers; the camera popover lists Cameras. The active device carries a checkmark. Picking a device closes the popover and switches live: the engine captures from the new device, replaces the producer track, swaps the track in the local preview stream, stops the old track, and stores the choice (Redux + localStorage). A later join re-applies the stored choice; a stored device that is gone degrades to the default. The speaker choice is applied to every peer audio element with setSinkId; a browser without setSinkId never sees the Speaker section. devicechange (plugging in a headset) refreshes any open list.

## Speaker view

The Controls layout toggle flips the call between gallery (the count-based grid) and speaker (one large tile + filmstrip). In speaker view the large tile is the pinned participant if one is pinned, else the active speaker, else the first tile. Clicking any tile pins that participant (pinning from gallery also switches to speaker view); clicking the pinned tile again unpins. When the pinned participant leaves, the pin clears in the peerLeft reducer and the view falls back to the active speaker. Speaking state flows from the existing active-speaker broadcast; nothing new is sent to the server.

## Participant controls

Each camera/avatar tile carries a pin button and a local-mute button (bottom-right, on hover). Pin feeds speaker view as above. Local mute toggles that peer's entry in peerMutedLocally; the peer's audio element mutes for this client only — no server call, no producer change, no moderation. Translated-voice ducking still applies on top of per-peer mutes.

## Fullscreen

The Controls fullscreen button calls requestFullscreen on the video-area container (VideoGrid + overlays + Controls). The header and side panels leave the view; the Controls bar stays. fullscreenchange keeps the button icon in sync when the user exits with Escape or the browser chrome. Unsupported browsers hide the button.

## Reconnection

The socket drops (transport close, error, ping timeout). The engine's disconnect handler dispatches connectionLost: the header shows Reconnecting and an amber banner appears, while the grid keeps the last-known peers. socket.io reconnects the transport in the background (defaults unchanged). On connect after a qualifying disconnect, the engine snapshots layout, pin and local mutes, tears the call down (leave), and re-runs the join with the saved room/name/role/meetingId and a freshly-read token. joinStarted wipes the slice, then the snapshot is restored on top, so the user lands back in the same layout with the same pin and mutes. A deliberate disconnect never rejoins; a failed rejoin lands on the existing failed screen; Leave works throughout and prevents any later resurrection.
