import { useEffect, useRef } from "react";

/**
 * Chat emoji set. Deliberately separate from REACTION_EMOJIS in
 * protocol.ts — that set is the server-allowlisted reaction tray, and
 * must not grow or change for chat. This is a plain composer picker.
 */
export const CHAT_EMOJIS: readonly string[] = [
 "😀", "😃", "😄", "😁", "😆", "😅", "😂", "🤣", "😊", "😍",
 "😘", "😜", "🤪", "😎", "🥳", "😢", "😭", "😡", "🤔", "🙄",
 "😴", "🤯", "🥰", "😇", "🤗", "🙌", "👍", "👎", "👏", "🙏",
 "💪", "🔥", "❤️", "💔", "✨", "🎉", "🎂", "🎁", "⚽", "🏀",
 "🚀", "🌈", "☀️", "🌙", "⭐", "💡", "📚", "☕",
];

/**
 * Insert an emoji at the cursor (or replace the current selection)
 * and return the new text. The caller restores the caret just after
 * the inserted emoji: newCursor = cursorStart + emoji.length.
 */
export function insertEmojiAtCursor(
  text: string,
  cursorStart: number,
  cursorEnd: number,
  emoji: string,
): string {
  const start = Math.max(0, Math.min(cursorStart, text.length));
  const end = Math.max(start, Math.min(cursorEnd, text.length));
  return text.slice(0, start) + emoji + text.slice(end);
}

export default function EmojiPicker({
  onPick,
  onClose,
}: {
  onPick: (emoji: string) => void;
  onClose: () => void;
}) {
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onPointerDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [onClose]);

  return (
    <div
      ref={popRef}
      role="dialog"
      aria-label="Choose an emoji"
      className="absolute bottom-full left-3 z-20 mb-2 w-64 max-w-[calc(100%-1.5rem)] rounded-2xl border border-line bg-surface p-2 shadow-2xl shadow-black/50"
    >
      <div className="grid grid-cols-8 gap-0.5">
        {CHAT_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            aria-label={"Insert " + emoji}
            onClick={() => onPick(emoji)}
            className="flex h-8 w-full items-center justify-center rounded-lg text-lg transition hover:bg-soft"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}
