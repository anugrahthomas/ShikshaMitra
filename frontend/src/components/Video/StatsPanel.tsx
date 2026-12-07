import { Gauge, X } from "lucide-react";
import type { PeerQualitySample } from "../../call/protocol.ts";

/**
 * Quality analytics (Module 6): live per-peer stats panel. Everyone
 * sees the same table — own row first, then each peer — because
 * connection stats are not sensitive in a classroom. RTT is only
 * measured on the own send path (the send transport's candidate
 * pair), so peer rows show a dash for RTT; a peer with no sample
 * yet (first 5s tick, or cam/mic off) shows dashes throughout.
 */
export default function StatsPanel({
  ownName,
  ownSocketId,
  own,
  peers,
  stats,
  onClose,
}: {
  ownName: string;
  ownSocketId: string;
  own?: PeerQualitySample;
  peers: Array<{ socketId: string; name: string }>;
  stats: Record<string, PeerQualitySample>;
  onClose: () => void;
}) {
  const rows: Array<{ key: string; name: string; sample?: PeerQualitySample; you: boolean }> = [
    { key: ownSocketId, name: ownName, sample: own, you: true },
  ];
  for (const peer of peers) {
    rows.push({ key: peer.socketId, name: peer.name, sample: stats[peer.socketId], you: false });
  }

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col overflow-hidden rounded-3xl border border-white/10 bg-zinc-950/70 shadow-2xl backdrop-blur-xl">
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white">
          <Gauge className="h-4 w-4" /> Connection quality
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close connection quality"
          className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="slim-scroll flex-1 space-y-3 overflow-y-auto px-4 py-3">
        <p className="text-xs text-zinc-400">
          Sampled every 5 seconds from this device. Bitrate is the live send or receive rate;
          loss, jitter and round-trip time come from the same sample. RTT is measured on your
          own connection only.
        </p>
        {rows.map((row) => (
          <div key={row.key} className="space-y-1 rounded-2xl border border-white/10 bg-white/5 p-3">
            <p className="text-sm font-bold text-white">
              {row.name}
              {row.you && <span className="ml-2 text-xs font-semibold text-emerald-300">(you)</span>}
            </p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <span className="text-zinc-400">Bitrate</span>
              <span className="text-right font-semibold text-zinc-200">{formatKbps(row.sample?.bitrateKbps)}</span>
              <span className="text-zinc-400">Packet loss</span>
              <span className="text-right font-semibold text-zinc-200">{formatPct(row.sample?.packetLossPct)}</span>
              <span className="text-zinc-400">Jitter</span>
              <span className="text-right font-semibold text-zinc-200">{formatMs(row.sample?.jitterMs)}</span>
              <span className="text-zinc-400">Round-trip time</span>
              <span className="text-right font-semibold text-zinc-200">{formatMs(row.sample?.rttMs)}</span>
            </div>
            {!row.sample && (
              <p className="text-xs text-zinc-500">No sample yet — stats appear after the first 5 second tick.</p>
            )}
          </div>
        ))}
      </div>
    </aside>
  );
}

function formatKbps(value: number | undefined): string {
  if (value === undefined) return "—";
  if (value >= 1000) return (value / 1000).toFixed(2) + " Mbps";
  return Math.round(value) + " kbps";
}

function formatPct(value: number | undefined): string {
  if (value === undefined) return "—";
  return value.toFixed(1) + " %";
}

function formatMs(value: number | undefined): string {
  if (value === undefined) return "—";
  return Math.round(value) + " ms";
}
