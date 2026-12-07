# Screen & Application Sharing — flow (25 Nov 2026)

## Start a share (success)

1. The user clicks the screen button in Controls. Controls calls callActions.toggleScreenShare, which calls the engine toggleScreenShare.
2. The engine checks the send transport, an existing screen producer and the screenShareStarting flag; any of them stops the attempt silently.
3. The engine checks isScreenShareSupported. On a page without getDisplayMedia it dispatches screenShareErrorSet with the unsupported-browser message and stops.
4. The engine sets screenShareStarting, clears any old error, and calls navigator.mediaDevices.getDisplayMedia with video true and audio false. The browser shows its own picker: Entire Screen, a window, or a tab.
5. The chosen track is produced on the send transport with appData source screen, at up to 2.5 Mbps. The engine stores the producer, registers the stream as local-screen, dispatches screenShareChanged sharing true, and attaches track.onended to stopScreenShare.
6. The media-service broadcasts new-producer with source screen to the room. Remote engines consume it and dispatch peerScreenStarted, so the peer gains a screenProducerId.
7. CallPage rebuilds the tiles: the sharer gets a Screen-labelled tile, and the header presenter badge appears from presenterLabel. In list view the sharer row carries the Sharing chip.

## Start a share (failure)

- The user denies or cancels the picker, or the browser has no getDisplayMedia: getDisplayMedia rejects (or the guard trips first). The catch stops any captured tracks — a failed produce never leaves the browser sharing indicator on — and dispatches screenShareErrorSet with the mapped sentence from screenShareErrorMessage.
- CallPage renders the red banner under the header. The X button dispatches screenShareErrorSet with null. The next start attempt clears the error first.
- A second click while a start is in flight is ignored by the screenShareStarting flag, so no second picker opens.

## Stop a share (three paths, one cleanup)

- Button: toggleScreenShare sees the screen producer and calls stopScreenShare — the producer closes, the local-screen stream stops, the registry entry is removed, screenShareChanged sharing false is dispatched.
- Browser chrome: the user stops sharing from the browser own control. The track ended event fires track.onended, which calls the same stopScreenShare.
- Remote peer stops: the media-service emits producer-closed for the screen producer; the remote engine dropProducer removes the screen registry entry and dispatches peerScreenStopped, clearing the peer screenProducerId.
- In all three paths the tile and the presenter badge disappear everywhere. The media-service also removes the producer on transport close, peer leave and room close, so a disconnect cleans up the same way.

## Presenter badge

CallPage derives the label on every render from call.sharingScreen and the peers with a screenProducerId, in join order. Nobody sharing gives null and no badge. One sharer gives a single name; several give the first name plus a count; the local client sharing gives You are presenting, alone or combined with the peers.
