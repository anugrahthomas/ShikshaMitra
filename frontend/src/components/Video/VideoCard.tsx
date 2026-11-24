import { MicOff, MonitorUp } from "lucide-react";
import { cn } from "../../lib/cn.ts";
import { useMediaStream } from "../../call/streams.ts";

export interface Tile {
  id: string;
  name: string;
  /** registry key for the MediaStream, or null for avatar/initials */
  streamKey: string | null;
  videoMuted: boolean;
  audioMuted: boolean;
  speaking: boolean;
  local: boolean;
  handRaised?: boolean;
  label?: string;
  /** shown when the camera is off, if the participant set one */
  avatarUrl?: string | null;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export default function VideoCard({ tile }: { tile: Tile }) {
  const stream = useMediaStream(tile.streamKey);
  const showVideo = stream && !tile.videoMuted;

  return (
    <div
      className={cn(
        "relative aspect-video max-h-full w-full overflow-hidden rounded-2xl bg-zinc-900 transition",
        tile.speaking
          ? "ring-4 ring-emerald-400 shadow-lg shadow-emerald-400/30"
          : "ring-1 ring-white/10",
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
    </div>
  );
}
