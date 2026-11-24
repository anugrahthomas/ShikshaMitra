import { useDispatch, useSelector } from "react-redux";
import { AnimatePresence, motion } from "motion/react";
import { SUBTITLE_PAIRS } from "../../call/protocol.ts";
import { subtitleRemoved } from "../../store/callSlice.ts";
import type { AppDispatch, RootState } from "../../store/index.ts";

/**
 * Live translated subtitles over the video grid (Milestone 2).
 *
 * Same self-removal pattern as ReactionOverlay: each subtitle fades out
 * after ~8s and then removes itself from Redux. Original above, translated
 * below, each with its language label, speaker name on top. Anchored above
 * the Controls bar (bottom-32) so it stays on the black video area.
 */
export default function SubtitleOverlay() {
  const dispatch = useDispatch<AppDispatch>();
  const subtitles = useSelector((s: RootState) => s.call.subtitles);
  const subtitlesOn = useSelector((s: RootState) => s.call.subtitlesOn);
  if (!subtitlesOn || subtitles.length === 0) return null;
  return (
    <div className="pointer-events-none absolute bottom-32 left-1/2 z-20 w-full max-w-2xl -translate-x-1/2 px-4">
      <div className="flex flex-col items-center gap-2">
        <AnimatePresence>
          {subtitles.map((s) => {
            const pair = SUBTITLE_PAIRS.find(
              (p) => p.source === s.source && p.target === s.target,
            );
            const sourceName = pair ? pair.sourceName : s.source;
            const targetName = pair ? pair.targetName : s.target;
            return (
              <motion.div
                key={s.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: [0, 1, 1, 0], y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 8, ease: "easeOut", times: [0, 0.05, 0.85, 1] }}
                onAnimationComplete={() => dispatch(subtitleRemoved({ id: s.id }))}
                className="w-fit max-w-full rounded-2xl bg-black/70 px-4 py-2 text-center backdrop-blur-xs"
              >
                <div className="text-[11px] font-semibold text-zinc-400">
                  {s.mine ? "You" : s.name}
                </div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                  {sourceName}
                </div>
                <div className="text-sm text-zinc-300">{s.original}</div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                  {targetName}
                </div>
                <div className="text-base font-semibold text-white">{s.translated}</div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
