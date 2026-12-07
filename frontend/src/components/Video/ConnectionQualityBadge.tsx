import type { PeerQualitySample } from "../../call/protocol.ts";
import { qualityLevel, type QualityLevel } from "../../call/quality.ts";

/**
 * Connection quality badge for the call header, next to "Connected".
 * A compact live grade (signal bars + one word) from the own latest
 * sample; tapping it opens the full StatsPanel. Before the first
 * 5-second sample it reads "Checking…" in grey.
 */

const LABELS: Record<QualityLevel, string> = {
  excellent: "Excellent",
  good: "Good",
  fair: "Fair",
  poor: "Poor",
};

const BAR_COLORS: Record<QualityLevel, string> = {
  excellent: "bg-emerald-400",
  good: "bg-emerald-400",
  fair: "bg-amber-400",
  poor: "bg-red-400",
};

const TEXT_COLORS: Record<QualityLevel, string> = {
  excellent: "text-emerald-400",
  good: "text-emerald-400",
  fair: "text-amber-400",
  poor: "text-red-400",
};

const FILLED_BARS: Record<QualityLevel, number> = {
  excellent: 4,
  good: 3,
  fair: 2,
  poor: 1,
};

const BAR_HEIGHTS = ["h-1.5", "h-2.5", "h-3.5", "h-4"];

export default function ConnectionQualityBadge({
  sample,
  open,
  onToggle,
}: {
  sample?: PeerQualitySample;
  open: boolean;
  onToggle: () => void;
}) {
  const level = qualityLevel(sample);
  const filled = level ? FILLED_BARS[level] : 0;
  const barColor = level ? BAR_COLORS[level] : "bg-zinc-600";
  const textColor = level ? TEXT_COLORS[level] : "text-zinc-400";
  const label = level ? LABELS[level] : "Checking…";
  return (
    <button
      type="button"
      onClick={onToggle}
      title="Connection quality — tap for details"
      aria-label="Connection quality details"
      className={
        "flex items-center gap-1.5 rounded-full border border-white/10 bg-white/10 px-3 py-1.5 backdrop-blur-xl transition hover:bg-white/20 " +
        (open ? "ring-2 ring-sky-500/60" : "")
      }
    >
      <span className="flex items-end gap-0.5" aria-hidden="true">
        {BAR_HEIGHTS.map((h, i) => (
          <span
            key={h}
            className={"w-1 rounded-full " + h + " " + (i < filled ? barColor : "bg-zinc-600")}
          />
        ))}
      </span>
      <span className={"text-sm font-semibold " + textColor}>{label}</span>
    </button>
  );
}
