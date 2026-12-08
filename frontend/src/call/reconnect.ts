/**
 * Reconnection decision core: pure, no DOM and no socket, so it is
 * unit-testable on its own. The engine (src/call/engine.ts) owns the
 * socket handlers; this file only answers the two questions the
 * handlers need: should this disconnect trigger a rejoin, and what
 * view state must survive the teardown-and-rejoin.
 *
 * What reconnection covers: a dropped signaling transport while the
 * call is connected. socket.io-client keeps its default reconnection
 * (on, infinite attempts, exponential backoff) — when the transport
 * comes back the socket reconnects, the engine tears the stale call
 * down with leave() and re-runs the join flow with startCall, the
 * same pattern switchRoom uses for breakout moves. The server drops
 * the peer on disconnect, so rejoining creates the room fresh when
 * it emptied — that is the expected path, not an error.
 *
 * What it does NOT cover: ICE-level renegotiation. A failed or closed
 * mediasoup transport only logs a warning (see wireTransport in
 * engine.ts) and is left as-is; only the signaling socket drives a
 * rejoin. It also does not cover a drop before the first successful
 * join (the initial join's own connect_error / timeout path reports
 * that as a join failure) or a disconnect while parked in the waiting
 * room.
 */

import type { CallLayout, SpeakerStrip } from "../store/callSlice.ts";

/** Layout, filmstrip, pin and per-peer local mutes, snapshotted before the
 *  teardown so the rejoin can restore them. Device ids are NOT
 *  snapshotted: the engine re-populates them during join from
 *  localStorage. Mutes are stored as socketIds (a plain list, not
 *  the slice's map) so the snapshot is a copy, not an alias. */
export interface ViewStateSnapshot {
  layout: CallLayout;
  speakerStrip: SpeakerStrip;
  pinnedSocketId: string | null;
  mutedSocketIds: string[];
}

export function snapshotViewState(state: {
  layout: CallLayout;
  speakerStrip: SpeakerStrip;
  pinnedSocketId: string | null;
  peerMutedLocally: Record<string, boolean>;
}): ViewStateSnapshot {
  return {
    layout: state.layout,
    speakerStrip: state.speakerStrip,
    pinnedSocketId: state.pinnedSocketId,
    mutedSocketIds: Object.keys(state.peerMutedLocally).filter(
      (socketId) => state.peerMutedLocally[socketId],
    ),
  };
}

/** Whether a socket.io disconnect should trigger a rejoin. The two
 *  deliberate disconnects never rejoin: "io server disconnect" (the
 *  server kicked the socket — a removal or meeting end goes through
 *  leave() first anyway) and "io client disconnect" (this client
 *  called disconnect, i.e. leave()). Every other reason — transport
 *  close, ping timeout, transport error — is a dropped transport
 *  and rejoining is the right response. */
export function shouldReconnectOnDisconnect(reason: string): boolean {
  return reason !== "io server disconnect" && reason !== "io client disconnect";
}
