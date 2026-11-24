import { useDispatch, useSelector } from "react-redux";
import { AnimatePresence, motion } from "motion/react";
import { reactionRemoved } from "../../store/callSlice.ts";
import type { AppDispatch, RootState } from "../../store/index.ts";

/**
 * Floating emoji reactions over the video grid.
 *
 * The strip is a fixed-height box anchored above the Controls bar
 * (bottom-32 clears the bar), and each reaction starts at the strip's
 * bottom edge (y: 0) and only ever rises — it never dips below its start
 * point, so it always stays on the black video area. The strip has no
 * overflow-hidden, so the rising emoji is never clipped. Each reaction
 * fades out near the top of its rise, then removes itself from Redux.
 */
export default function ReactionOverlay() {
  const dispatch = useDispatch<AppDispatch>();
  const reactions = useSelector((s: RootState) => s.call.reactions);
  if (reactions.length === 0) return null;
  return (
    <div className="pointer-events-none absolute bottom-32 right-4 z-20 flex h-56 flex-col items-end justify-end gap-2">
      <AnimatePresence>
        {reactions.map((r) => (
          <motion.div
            key={r.id}
            initial={{ opacity: 0, y: 0, scale: 0.6 }}
            animate={{ opacity: [0, 1, 1, 0], y: -160, scale: 1.15 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 2.5, ease: "easeOut", times: [0, 0.15, 0.7, 1] }}
            onAnimationComplete={() => dispatch(reactionRemoved({ id: r.id }))}
            className="flex flex-col items-center"
          >
            <span className="text-4xl drop-shadow-lg">{r.emoji}</span>
            <span className="mt-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">
              {r.mine ? "You" : r.name}
            </span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
