import type { ReactNode } from "react";
import { Check, LayoutGrid, List, User, X } from "lucide-react";
import type { CallLayout, SpeakerStrip } from "../../store/callSlice.ts";
import { cn } from "../../lib/cn.ts";

export interface LayoutMenuProps {
  layout: CallLayout;
  speakerStrip: SpeakerStrip;
  /** pick a layout; the strip is only used for speaker view */
  onSelectLayout: (layout: CallLayout, strip?: SpeakerStrip) => void;
  onClose: () => void;
}

/** Layout menu sidebar (opened from the Layout button in Controls).
 *  Three views, all local to this client — everyone else keeps
 *  their own layout: gallery grid, speaker view (one large tile +
 *  filmstrip, down the right side or along the bottom), and the
 *  list view (one speaker large, the rest as names down the right). */
export default function LayoutMenu({
  layout,
  speakerStrip,
  onSelectLayout,
  onClose,
}: LayoutMenuProps) {
  return (
    <aside className="flex h-full w-80 shrink-0 flex-col overflow-hidden rounded-3xl border border-white/10 bg-zinc-950/70 shadow-2xl backdrop-blur-xl">
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white">
          <LayoutGrid className="h-4 w-4" /> Layout
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close layout menu"
          className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="slim-scroll flex-1 space-y-2 overflow-y-auto px-4 py-3">
        <p className="px-1 pb-1 text-xs text-zinc-400">
          How participants appear on your screen. Your choice is local — everyone else keeps their
          own layout.
        </p>
        <LayoutRow
          active={layout === "gallery"}
          title="Gallery view"
          desc="Everyone in a grid"
          onClick={() => onSelectLayout("gallery")}
        >
          <LayoutGrid className="h-5 w-5 text-zinc-300" />
        </LayoutRow>
        <div
          className={cn(
            "rounded-2xl border p-3",
            layout === "speaker" ? "border-sky-500/50 bg-sky-500/10" : "border-white/10 bg-white/5",
          )}
        >
          <button
            type="button"
            onClick={() => onSelectLayout("speaker", speakerStrip)}
            className="flex w-full items-center gap-3 text-left"
          >
            <User className="h-5 w-5 shrink-0 text-zinc-300" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-white">Speaker view</span>
              <span className="block text-xs text-zinc-400">One large speaker, rest in a strip</span>
            </span>
            {layout === "speaker" && <Check className="h-4 w-4 shrink-0 text-emerald-400" />}
          </button>
          <div className="mt-2 flex gap-1 rounded-full bg-black/30 p-1">
            <button
              type="button"
              onClick={() => onSelectLayout("speaker", "right")}
              aria-pressed={layout === "speaker" && speakerStrip === "right"}
              className={cn(
                "flex-1 rounded-full px-3 py-1.5 text-xs font-bold",
                layout === "speaker" && speakerStrip === "right"
                  ? "bg-sky-600 text-white"
                  : "text-zinc-400 hover:text-white",
              )}
            >
              Side
            </button>
            <button
              type="button"
              onClick={() => onSelectLayout("speaker", "bottom")}
              aria-pressed={layout === "speaker" && speakerStrip === "bottom"}
              className={cn(
                "flex-1 rounded-full px-3 py-1.5 text-xs font-bold",
                layout === "speaker" && speakerStrip === "bottom"
                  ? "bg-sky-600 text-white"
                  : "text-zinc-400 hover:text-white",
              )}
            >
              Bottom
            </button>
          </div>
        </div>
        <LayoutRow
          active={layout === "list"}
          title="List view"
          desc="One speaker on screen, the rest as names only"
          onClick={() => onSelectLayout("list")}
        >
          <List className="h-5 w-5 text-zinc-300" />
        </LayoutRow>
      </div>
    </aside>
  );
}

/** One selectable view row: icon, title, description, check when active. */
function LayoutRow({
  active,
  title,
  desc,
  onClick,
  children,
}: {
  active: boolean;
  title: string;
  desc: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-3 rounded-2xl border p-3 text-left",
        active ? "border-sky-500/50 bg-sky-500/10" : "border-white/10 bg-white/5 hover:bg-white/10",
      )}
    >
      <span className="shrink-0">{children}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-white">{title}</span>
        <span className="block text-xs text-zinc-400">{desc}</span>
      </span>
      {active && <Check className="h-4 w-4 shrink-0 text-emerald-400" />}
    </button>
  );
}
