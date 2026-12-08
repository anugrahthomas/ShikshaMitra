/**
 * Speaker view: pure tile selection, no DOM and no store access, so
 * it is unit-testable on its own. Tiles are identified by pinId —
 * a peer socketId, or "local" for this client's own tiles — never by
 * tile id, because a tile id changes when a peer turns their camera
 * on or off (cam-<producerId> vs peer-<socketId>) while the
 * participant stays the same.
 */

export interface SpeakerTileRef {
  id: string;
  pinId: string;
  speaking: boolean;
}

/** The active speaker as a pinId: the speaking peer, else "local"
 *  when this client is speaking, else null when nobody is. */
export function activeSpeakerPinId(
  peers: { socketId: string; speaking: boolean }[],
  localSpeaking: boolean,
): string | null {
  const speaking = peers.find((p) => p.speaking);
  if (speaking) return speaking.socketId;
  if (localSpeaking) return "local";
  return null;
}

/** Resolve the tile shown large in speaker view. Priority: a shared
 *  screen when one is present — the share is the room's content, so
 *  it goes full-window automatically and the others fall to the
 *  filmstrip; then the pinned tile; then the active speaker's tile
 *  (their camera tile first — tiles are ordered cam before screen,
 *  so find returns the camera tile); otherwise the first tile. The
 *  pin is never cleared by a share, so it takes over again when the
 *  share ends; a stale pin (pinned peer gone) falls through to the
 *  speaker instead of showing nothing; the slice also clears the pin
 *  in peerLeft, so the stored pin cannot go stale in the first place. */
export function resolveLargeTileId(
  tiles: SpeakerTileRef[],
  pinnedPinId: string | null,
  speakerPinId: string | null,
  screenTileId: string | null = null,
): string | null {
  if (tiles.length === 0) return null;
  if (screenTileId !== null) {
    const screen = tiles.find((t) => t.id === screenTileId);
    if (screen) return screen.id;
  }
  if (pinnedPinId !== null) {
    const pinned = tiles.find((t) => t.pinId === pinnedPinId);
    if (pinned) return pinned.id;
  }
  if (speakerPinId !== null) {
    const speaker = tiles.find((t) => t.pinId === speakerPinId);
    if (speaker) return speaker.id;
  }
  return tiles[0].id;
}

/** One row in the list view: a participant, not a tile — the tile
 *  fields the row shows (name, speaking, mic, hand raise, avatar).
 *  Screen tiles carry no extra row fields, so a screen-sharing peer
 *  is described by their camera tile below. */
export interface ListRowRef {
  /** tile id, for finding the large tile */
  id: string;
  pinId: string;
  name: string;
  speaking: boolean;
  audioMuted: boolean;
  /** a tile may not carry a hand-raise flag (screen tiles) */
  handRaised?: boolean;
  /** true when this participant is sharing their screen, for the
   *  list-view row marker */
  sharing?: boolean;
  local: boolean;
  avatarUrl?: string | null;
}

/** One row per participant for the list view. Tiles are ordered cam
 *  before screen, so the first tile per pinId wins and a
 *  screen-sharing peer appears once, under their camera tile. */
export function listRows<T extends ListRowRef>(tiles: T[]): T[] {
  const seen = new Set<string>();
  const rows: T[] = [];
  for (const tile of tiles) {
    if (seen.has(tile.pinId)) continue;
    seen.add(tile.pinId);
    rows.push(tile);
  }
  return rows;
}

/** List view split: the large tile plus one name row per other
 *  participant. The large tile is the pinned / active speaker /
 *  first tile, the same resolution as speaker view (resolveLargeTileId);
 *  its participant never appears in the list, even when they share
 *  their screen. Empty when there are no tiles. Who the large tile
 *  shows is the speaker for now — the host choosing it is future
 *  host-management work, not this helper. */
export function listViewSplit<T extends ListRowRef>(
  tiles: T[],
  largeTileId: string | null,
): { large: T | undefined; rows: T[] } {
  const large = tiles.find((t) => t.id === largeTileId) ?? tiles[0];
  const rows = large ? listRows(tiles.filter((t) => t.pinId !== large.pinId)) : [];
  return { large, rows };
}
