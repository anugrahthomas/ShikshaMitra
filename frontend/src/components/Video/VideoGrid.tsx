import { Hand, MicOff, MonitorUp } from "lucide-react";
import { cn } from "../../lib/cn.ts";
import VideoCard, { initials, type Tile } from "./VideoCard.tsx";
import { listViewSplit } from "../../call/speakerView.ts";
import type { CallLayout, SpeakerStrip } from "../../store/callSlice.ts";

/** Responsive grid: 1→full, 2→halves, 3-4→2×2, 5-6→3×2, 7-9→3×3, else 4 cols. */
function gridClass(count: number): string {
  if (count <= 1) return "grid-cols-1";
  if (count === 2) return "grid-cols-1 sm:grid-cols-2";
  if (count <= 4) return "grid-cols-2";
  if (count <= 6) return "grid-cols-2 lg:grid-cols-3";
  if (count <= 9) return "grid-cols-3";
  return "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4";
}

export interface VideoGridProps {
  tiles: Tile[];
  layout: CallLayout;
  /** filmstrip placement in speaker view */
  speakerStrip: SpeakerStrip;
  /** id of the tile shown large in speaker view (resolved by the caller) */
  largeTileId: string | null;
  /** pinId of the pinned participant, or null */
  pinnedPinId: string | null;
  /** socketIds muted locally, for this client only */
  locallyMuted: Record<string, boolean>;
  onTogglePin: (pinId: string) => void;
  onToggleLocalMute: (socketId: string) => void;
}

/** Per-tile controls: screen tiles cannot be pinned or muted (they
 *  carry no audio and pinning a peer shows their camera tile), and
 *  the local tile cannot be muted (it has no remote audio element). */
function cardProps(
  tile: Tile,
  pinnedPinId: string | null,
  locallyMuted: Record<string, boolean>,
  onTogglePin: (pinId: string) => void,
  onToggleLocalMute: (socketId: string) => void,
) {
  const pinnable = tile.label === undefined;
  const muteable = !tile.local && tile.label === undefined;
  return {
    pinned: pinnable && tile.pinId === pinnedPinId,
    onTogglePin: pinnable ? () => onTogglePin(tile.pinId) : undefined,
    locallyMuted: muteable ? !!locallyMuted[tile.pinId] : undefined,
    onToggleLocalMute: muteable ? () => onToggleLocalMute(tile.pinId) : undefined,
  };
}

export default function VideoGrid({
  tiles,
  layout,
  speakerStrip,
  largeTileId,
  pinnedPinId,
  locallyMuted,
  onTogglePin,
  onToggleLocalMute,
}: VideoGridProps) {
  if (layout === "list") {
    // One speaker large, everyone else as name rows down the right
    // side — no video for the rest. The large tile is the pinned /
    // active speaker / first tile, same as speaker view; its
    // participant never appears in the list, even when screen-sharing.
    const { large, rows } = listViewSplit(tiles, largeTileId);
    return (
      <div className="flex min-h-0 flex-1 gap-3">
        <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center">
          {large ? (
            <VideoCard
              tile={large}
              {...cardProps(large, pinnedPinId, locallyMuted, onTogglePin, onToggleLocalMute)}
            />
          ) : null}
        </div>
        {rows.length > 0 && (
          <div className="flex w-56 shrink-0 flex-col gap-1.5 overflow-y-auto sm:w-64">
            {rows.map((row) => (
              <div
                key={row.pinId}
                className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-3 py-2"
              >
                {row.avatarUrl ? (
                  <img
                    src={row.avatarUrl}
                    alt={row.name}
                    className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-white/20"
                  />
                ) : (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-xs font-bold text-zinc-200">
                    {initials(row.name)}
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
                  {row.name}
                  {row.local && " (you)"}
                </span>
                {row.sharing && (
                  <span
                    title={row.name + " is sharing their screen"}
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-sky-600/90 px-2 py-0.5 text-xs font-bold text-white"
                  >
                    <MonitorUp className="h-3 w-3" /> Sharing
                  </span>
                )}
                {row.speaking && (
                  <span
                    title={row.name + " is speaking"}
                    className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400"
                  />
                )}
                {row.handRaised && (
                  <span
                    title={row.name + " raised their hand"}
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-amber-400 px-2 py-0.5 text-xs font-bold text-zinc-900"
                  >
                    <Hand className="h-3 w-3" /> Hand
                  </span>
                )}
                {row.audioMuted && (
                  <span title="Muted" className="shrink-0 rounded-full bg-red-500/90 p-1 text-white">
                    <MicOff className="h-3.5 w-3.5" />
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (layout === "speaker") {
    const large = tiles.find((t) => t.id === largeTileId) ?? tiles[0];
    const rest = large ? tiles.filter((t) => t.id !== large.id) : [];
    const strip =
      rest.length > 0 ? (
        <div
          className={
            speakerStrip === "right"
              ? "flex w-36 shrink-0 flex-col gap-3 overflow-y-auto sm:w-44"
              : "flex shrink-0 gap-3 overflow-x-auto pb-1"
          }
        >
          {rest.map((tile) => (
            <div
              key={tile.id}
              className={speakerStrip === "right" ? "shrink-0" : "w-36 shrink-0 sm:w-44"}
            >
              <VideoCard
                tile={tile}
                {...cardProps(tile, pinnedPinId, locallyMuted, onTogglePin, onToggleLocalMute)}
              />
            </div>
          ))}
        </div>
      ) : null;
    if (speakerStrip === "right") {
      return (
        <div className="flex min-h-0 flex-1 gap-3">
          <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center">
            {large ? (
              <VideoCard
                tile={large}
                {...cardProps(large, pinnedPinId, locallyMuted, onTogglePin, onToggleLocalMute)}
              />
            ) : null}
          </div>
          {strip}
        </div>
      );
    }
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex min-h-0 flex-1 items-center justify-center">
          {large ? (
            <VideoCard
              tile={large}
              {...cardProps(large, pinnedPinId, locallyMuted, onTogglePin, onToggleLocalMute)}
            />
          ) : null}
        </div>
        {strip}
      </div>
    );
  }

  return (
    <div className={cn("grid min-h-0 flex-1 content-center gap-3", gridClass(tiles.length))}>
      {tiles.map((tile) => (
        <VideoCard
          key={tile.id}
          tile={tile}
          {...cardProps(tile, pinnedPinId, locallyMuted, onTogglePin, onToggleLocalMute)}
        />
      ))}
    </div>
  );
}
