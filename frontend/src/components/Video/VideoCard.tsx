import { MicOff, MonitorUp, Pin, Volume2, VolumeX } from "lucide-react";
import { cn } from "../../lib/cn.ts";
import { useMediaStream } from "../../call/streams.ts";

export interface Tile {
  id: string;
  name: string;
  /** participant identity for pinning and per-peer mute: the peer's
   *  socketId, or "local" for this client's own tiles. Stable across
   *  camera on/off, unlike the tile id. */
  pinId: string;
  /** registry key for the MediaStream, or null for avatar/initials */
  streamKey: string | null;
  videoMuted: boolean;
  audioMuted: boolean;
  speaking: boolean;
  local: boolean;
  handRaised?: boolean;
  /** true when this participant is sharing their screen — the
   *  list-view row marker (the screen tile itself is a separate
   *  tile, so the flag lives on the camera tile the row comes from) */
  sharing?: boolean;
  label?: string;
  /** shown when the camera is off, if the participant set one */
  avatarUrl?: string | null;
}

/** First two initials of a name, for the avatar circle (also used
 *  by the list view rows in VideoGrid). */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export interface VideoCardProps {
  tile: Tile;
  /** true when this tile's participant is the pinned speaker */
  pinned?: boolean;
  /** pin / unpin this tile's participant; absent on screen tiles,
   *  which cannot be pinned (pinning a peer shows their camera tile) */
  onTogglePin?: () => void;
  /** true when this peer's audio is muted locally, for this client only */
  locallyMuted?: boolean;
  /** mute / unmute this peer locally; absent on local and screen tiles */
  onToggleLocalMute?: () => void;
}

export default function VideoCard({
  tile,
  pinned,
  onTogglePin,
  locallyMuted,
  onToggleLocalMute,
}: VideoCardProps) {
  const stream = useMediaStream(tile.streamKey);
  const showVideo = stream && !tile.videoMuted;

  return (
    <div
      onClick={onTogglePin}
      className={cn(
        "relative aspect-video max-h-full w-full overflow-hidden rounded-2xl bg-zinc-900 transition",
        tile.speaking
          ? "ring-4 ring-emerald-400 shadow-lg shadow-emerald-400/30"
          : pinned
            ? "ring-2 ring-amber-400"
            : "ring-1 ring-white/10",
        onTogglePin && "cursor-pointer",
      )}
    >
      {showVideo ? (
        <video
          ref={(el) => {
            // Callback ref (not an effect on the stream): the <video> element
            // unmounts while the camera is off, so the stream must be
            // re-attached on every mount — otherwise toggling the camera
            // back on leaves a black tile.
            if (el && stream) el.srcObject = stream;
          }}
          autoPlay
          playsInline
          muted={tile.local}
          className={cn("h-full w-full object-cover", tile.local && tile.label !== "Screen" && "-scale-x-100")}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-linear-to-br from-zinc-800 to-zinc-900">
          {tile.avatarUrl ? (
            <img
              src={tile.avatarUrl}
              alt={tile.name}
              className="h-16 w-16 rounded-full object-cover ring-2 ring-white/20"
            />
          ) : (
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-zinc-700 font-display text-2xl font-bold text-zinc-200">
              {initials(tile.name)}
            </span>
          )}
        </div>
      )}

      <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
        <span className="rounded-lg bg-black/60 px-2 py-1 text-xs font-semibold text-white backdrop-blur">
          {tile.name}
          {tile.local && " (you)"}
        </span>
        {tile.label && (
          <span className="flex items-center gap-1 rounded-lg bg-sky-600/90 px-2 py-1 text-xs font-semibold text-white">
            <MonitorUp className="h-3 w-3" /> {tile.label}
          </span>
        )}
      </div>

      {tile.audioMuted && (
        <span className="absolute right-2 top-2 rounded-full bg-red-500/90 p-1.5 text-white">
          <MicOff className="h-3.5 w-3.5" />
        </span>
      )}

      {tile.handRaised && (
        <span
          title={tile.name + " raised their hand"}
          className="absolute left-2 top-2 flex items-center gap-1 rounded-lg bg-amber-400 px-2 py-1 text-xs font-bold text-zinc-900"
        >
          ✋ Hand raised
        </span>
      )}

      {(onTogglePin || onToggleLocalMute) && (
        <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
          {onToggleLocalMute && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleLocalMute();
              }}
              title={
                locallyMuted
                  ? "Unmute " + tile.name + " for yourself"
                  : "Mute " + tile.name + " for yourself"
              }
              aria-label={
                locallyMuted
                  ? "Unmute " + tile.name + " for yourself"
                  : "Mute " + tile.name + " for yourself"
              }
              className={
                locallyMuted
                  ? "rounded-full bg-red-500/90 p-1.5 text-white"
                  : "rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
              }
            >
              {locallyMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
          )}
          {onTogglePin && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTogglePin();
              }}
              title={pinned ? "Unpin " + tile.name : "Pin " + tile.name + " as speaker view"}
              aria-label={pinned ? "Unpin " + tile.name : "Pin " + tile.name + " as speaker view"}
              className={
                pinned
                  ? "rounded-full bg-amber-400 p-1.5 text-zinc-900"
                  : "rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
              }
            >
              <Pin className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
