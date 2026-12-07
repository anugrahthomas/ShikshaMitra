import { useEffect, useRef, useState } from "react";
import { MessageCircle, Send, Smile, X } from "lucide-react";
import { PRIVATE_MESSAGE_MAX_CHARS } from "../../call/protocol.ts";
import type { DirectMessageState } from "../../store/callSlice.ts";
import { groupChatMessages } from "../../call/chatGroups.ts";
import EmojiPicker, { insertEmojiAtCursor } from "./EmojiPicker.tsx";
import MessageText from "./MessageText.tsx";
import { cn } from "../../lib/cn.ts";

/** Composer growth cap, about four lines: past that the box scrolls
 *  inside itself instead of eating the message list. The old 160px
 *  cap grew on nearly every message in this narrow panel. */
const COMPOSER_MAX_HEIGHT = 100;

function timeFmt(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/**
 * One 1:1 DM thread. Separate from the room chat: no file sharing,
 * messages only between the two peers. When the peer has left the
 * room the thread stays visible with a note and the composer is
 * disabled (the server would reject a send anyway).
 */
export default function DirectMessagePanel({
  peerName,
  messages,
  mySocketId,
  peerLeft,
  onSend,
  onClose,
}: {
  peerName: string;
  messages: DirectMessageState[];
  mySocketId: string;
  peerLeft: boolean;
  onSend: (text: string) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const groups = groupChatMessages(messages);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  // Auto-grow the composer, capped at about four lines: past that it
  // scrolls inside itself instead of eating the message list. The old
  // 160px cap grew on nearly every message in this narrow panel.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, COMPOSER_MAX_HEIGHT) + "px";
  }, [draft]);

  const send = async () => {
    const text = draft.trim();
    if (!text || peerLeft || sending) return;
    setSendError(null);
    setSending(true);
    try {
      await onSend(text);
      setDraft("");
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "message failed to send");
    } finally {
      setSending(false);
    }
  };

  const pickEmoji = (emoji: string) => {
    const el = textareaRef.current;
    const start = el ? (el.selectionStart ?? draft.length) : draft.length;
    const end = el ? (el.selectionEnd ?? draft.length) : draft.length;
    setDraft(insertEmojiAtCursor(draft, start, end, emoji));
    setPickerOpen(false);
    const cursor = start + emoji.length;
    setTimeout(() => {
      const input = textareaRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(cursor, cursor);
    }, 0);
  };

  return (
    <aside className="flex h-full w-80 max-w-[85vw] shrink-0 flex-col overflow-hidden rounded-panel border border-line bg-surface shadow-2xl backdrop-blur-xl">
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="min-w-0 flex-1 truncate font-display text-lg font-bold text-ink">
          {peerName}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close direct message"
          className="rounded-full p-1.5 text-muted transition hover:bg-soft hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {peerLeft && (
        <p className="border-b border-line bg-amber-500/10 px-4 py-2 text-center text-xs font-semibold text-warning">
          {peerName} left the meeting.
        </p>
      )}

      <div className="slim-scroll flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {messages.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <MessageCircle className="h-8 w-8 text-muted" />
            <p className="text-sm text-muted">No messages yet — say hello to {peerName}.</p>
          </div>
        )}
        {groups.map((group, gi) => (
          <div key={group.messages[0].id + "-" + gi} className="space-y-3">
            {(gi === 0 || group.dateKey !== groups[gi - 1].dateKey) && (
              <div className="flex items-center gap-2 pt-1">
                <span className="h-px flex-1 bg-soft" />
                <span className="text-[11px] font-semibold text-muted">{group.dateLabel}</span>
                <span className="h-px flex-1 bg-soft" />
              </div>
            )}
            {group.messages.map((m, mi) => {
              const mine = m.mine || m.socketId === mySocketId;
              return (
                <div key={m.id} className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
                  <div
                    className={cn(
 "max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed",
                      mine
                        ? "rounded-br-md bg-accent text-ink"
                        : "rounded-bl-md bg-soft text-ink",
                    )}
                  >
                    <div className="break-words whitespace-pre-wrap">
                      <MessageText text={m.text} />
                    </div>
                  </div>
                  {mi === 0 && (
                    <span className="mt-0.5 text-[10px] text-muted">{timeFmt(m.at)}</span>
                  )}
                </div>
              );
            })}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="relative border-t border-line p-3">
        {pickerOpen && (
          <EmojiPicker onPick={pickEmoji} onClose={() => setPickerOpen(false)} />
        )}
        {sendError ? (
          <p className="mb-2 text-xs text-danger">{sendError}</p>
        ) : null}
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={peerLeft ? peerName + " left the meeting" : "Message " + peerName + "..."}
              maxLength={PRIVATE_MESSAGE_MAX_CHARS}
              disabled={peerLeft}
              className="block w-full resize-none overflow-y-auto rounded-xl border border-line bg-soft px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus-visible:outline-2 disabled:opacity-40"
            />
          </div>
          <button
            type="button"
            onClick={() => setPickerOpen((open) => !open)}
            disabled={peerLeft}
            aria-label="Add emoji"
            aria-expanded={pickerOpen}
            title="Add emoji"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-soft text-secondary transition hover:bg-hover hover:text-ink disabled:opacity-40"
          >
            <Smile className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void send()}
            disabled={!draft.trim() || peerLeft || sending}
            aria-label="Send direct message"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-ink transition hover:bg-accent-hover disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
        {draft.length > 800 && (
          <p className="mt-1 text-right text-[10px] text-muted">
            {draft.length}/{PRIVATE_MESSAGE_MAX_CHARS}
          </p>
        )}
      </div>
    </aside>
  );
}
