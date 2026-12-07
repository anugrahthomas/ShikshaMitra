import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  Download,
  FileText,
  Loader2,
  MessageCircle,
  Paperclip,
  Send,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import type { ChatFileAttachment } from "../../call/protocol.ts";
import type { ChatMessageState as ChatMessage } from "../../store/callSlice.ts";
import { callActions } from "../../call/engine.ts";
import { canModerateRole, type ClassroomRole } from "../../call/protocol.ts";
import {
  ALLOWED_CHAT_FILE_MIMES,
  formatFileSize,
  isPreviewableImage,
} from "../../call/chatFiles.ts";
import { groupChatMessages } from "../../call/chatGroups.ts";
import EmojiPicker, { insertEmojiAtCursor } from "./EmojiPicker.tsx";
import MessageText from "./MessageText.tsx";
import { cn } from "../../lib/cn.ts";

const ROOM_MESSAGE_MAX_CHARS = 1000;
/** Composer growth cap, about four lines: past that the box scrolls
 *  inside itself instead of eating the message list. The old 160px
 *  cap grew on nearly every message in this narrow panel. */
const COMPOSER_MAX_HEIGHT = 100;

function timeFmt(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function FileRow({ file }: { file: ChatFileAttachment }) {
  const href = callActions.chatFileHref(file.url);
  return (
    <a
      href={href}
      download={file.name}
      className="mt-1 flex items-center gap-1 text-xs opacity-80 hover:underline"
    >
      <Download className="h-3 w-3 shrink-0" />
      <span className="min-w-0 truncate">{file.name}</span>
      <span className="shrink-0">· {formatFileSize(file.size)}</span>
    </a>
  );
}

function FileAttachment({
  file,
  onOpenImage,
}: {
  file: ChatFileAttachment;
  onOpenImage: (file: ChatFileAttachment) => void;
}) {
  const href = callActions.chatFileHref(file.url);
  if (isPreviewableImage(file.mime)) {
    return (
      <div>
        <button type="button" onClick={() => onOpenImage(file)} title={file.name} className="block">
          <img src={href} alt={file.name} className="max-h-48 max-w-full rounded-xl object-cover" />
        </button>
        <FileRow file={file} />
      </div>
    );
  }
  if (file.mime.startsWith("audio/")) {
    return (
      <div>
        <audio controls src={href} preload="metadata" className="w-full max-w-full" />
        <FileRow file={file} />
      </div>
    );
  }
  if (file.mime.startsWith("video/")) {
    return (
      <div>
        <video controls src={href} preload="metadata" className="max-h-48 max-w-full rounded-xl" />
        <FileRow file={file} />
      </div>
    );
  }
  return (
    <a
      href={href}
      download={file.name}
      className="flex items-center gap-2 text-sm font-medium underline-offset-2 hover:underline"
    >
      <FileText className="h-4 w-4 shrink-0" />
      <span className="min-w-0 truncate">{file.name}</span>
      <span className="shrink-0 text-xs opacity-70">{formatFileSize(file.size)}</span>
      <Download className="h-3.5 w-3.5 shrink-0" />
    </a>
  );
}

export default function ChatPanel({
  messages,
  mySocketId,
  myRole,
  onSend,
  onSendFile,
  onClose,
}: {
  messages: ChatMessage[];
  mySocketId: string;
  myRole: ClassroomRole;
  onSend: (text: string) => Promise<boolean>;
  onSendFile: (file: File) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [uploading, setUploading] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [lightbox, setLightbox] = useState<ChatFileAttachment | null>(null);
  const [pinned, setPinned] = useState(true);
  const [newCount, setNewCount] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pinnedRef = useRef(true);
  const prevLenRef = useRef(messages.length);

  const groups = groupChatMessages(messages);
  const moderator = canModerateRole(myRole);

  // Auto-grow the composer, capped at about four lines: past that it
  // scrolls inside itself instead of eating the message list. The old
  // 160px cap grew on nearly every message in this narrow panel.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, COMPOSER_MAX_HEIGHT) + "px";
  }, [draft]);

  // Only auto-scroll when the list is already pinned near the bottom.
  // If the user scrolled up to read history, new messages pile into
  // the "N new messages" pill instead of yanking them down.
  useEffect(() => {
    const added = messages.length - prevLenRef.current;
    prevLenRef.current = messages.length;
    if (pinnedRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    } else if (added > 0) {
      setNewCount((count) => count + added);
    }
  }, [messages.length]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    pinnedRef.current = nearBottom;
    setPinned(nearBottom);
    if (nearBottom) setNewCount(0);
  };

  const jumpToBottom = () => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
    setNewCount(0);
    pinnedRef.current = true;
    setPinned(true);
  };

  const send = async () => {
    const text = draft.trim();
    if (!text) return;
    setSendError(null);
    try {
      const ok = await onSend(text);
      if (ok) {
        setDraft("");
      } else {
        setSendError("Message failed to send — try again");
      }
    } catch {
      setSendError("Message failed to send — try again");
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

  const handleDelete = (m: ChatMessage) => {
    if (!window.confirm("Delete this message?")) return;
    void callActions.deleteChatMessage(m.id);
  };

  const handleFile = async (picked: File | undefined) => {
    if (!picked) return;
    setUploading(picked.name);
    setUploadError(null);
    try {
      await onSendFile(picked);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "file upload failed");
    } finally {
      setUploading(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <>
      <aside className="flex h-full w-80 max-w-[85vw] shrink-0 flex-col overflow-hidden rounded-3xl border border-white/10 bg-zinc-950/70 shadow-2xl backdrop-blur-xl">
        <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <h2 className="font-display text-lg font-bold text-white">Chat</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="relative min-h-0 flex-1">
          <div
            ref={listRef}
            onScroll={handleScroll}
            className="slim-scroll h-full space-y-3 overflow-y-auto px-4 py-3"
          >
            {messages.length === 0 && (
              <div className="flex flex-col items-center gap-2 py-8 text-center">
                <MessageCircle className="h-8 w-8 text-zinc-600" />
                <p className="text-sm text-zinc-500">No messages yet — say hello to the room.</p>
              </div>
            )}
            {groups.map((group, gi) => (
              <div key={group.messages[0].id + "-" + gi} className="space-y-3">
                {(gi === 0 || group.dateKey !== groups[gi - 1].dateKey) && (
                  <div className="flex items-center gap-2 pt-1">
                    <span className="h-px flex-1 bg-white/10" />
                    <span className="text-[11px] font-semibold text-zinc-500">{group.dateLabel}</span>
                    <span className="h-px flex-1 bg-white/10" />
                  </div>
                )}
                {group.messages.map((m, mi) => {
                  const mine = m.mine || m.socketId === mySocketId;
                  const firstInGroup = mi === 0;
                  const canDelete = mine || moderator;
                  const deleteButton = canDelete ? (
                    <button
                      type="button"
                      onClick={() => handleDelete(m)}
                      aria-label="Delete message"
                      title="Delete message"
                      className="mt-1 shrink-0 rounded-full p-1.5 text-zinc-500 opacity-0 transition hover:bg-white/10 hover:text-red-400 focus:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null;
                  return (
                    <div
                      key={m.id}
                      className={cn("group flex flex-col", mine ? "items-end" : "items-start")}
                    >
                      {firstInGroup && (
                        <div className="mb-0.5 flex items-baseline gap-2">
                          {!mine && (
                            <span className="text-xs font-semibold text-zinc-400">{m.name}</span>
                          )}
                          <span className="text-[10px] text-zinc-500">{timeFmt(m.at)}</span>
                        </div>
                      )}
                      <div className="flex max-w-full items-start gap-1">
                        {mine && deleteButton}
                        <div
                          className={cn(
                            "max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed",
                            mine
                              ? "rounded-br-md bg-emerald-600 text-white"
                              : "rounded-bl-md bg-zinc-800 text-zinc-100",
                          )}
                        >
                          {m.text ? (
                            <div className="break-words whitespace-pre-wrap">
                              <MessageText text={m.text} />
                            </div>
                          ) : null}
                          {m.file ? (
                            <div className={m.text ? "mt-2" : ""}>
                              <FileAttachment file={m.file} onOpenImage={setLightbox} />
                            </div>
                          ) : null}
                        </div>
                        {!mine && deleteButton}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
          {!pinned && newCount > 0 && (
            <button
              type="button"
              onClick={jumpToBottom}
              className="absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-lg transition hover:bg-emerald-500"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              {newCount === 1 ? "1 new message" : newCount + " new messages"}
            </button>
          )}
        </div>

        <div className="border-t border-white/10 p-3">
          {uploading ? (
            <p className="mb-2 flex items-center gap-2 text-xs text-zinc-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Uploading {uploading}...
            </p>
          ) : null}
          {uploadError ? (
            <p className="mb-2 flex items-center justify-between gap-2 text-xs text-red-400">
              <span>{uploadError}</span>
              <button
                type="button"
                onClick={() => setUploadError(null)}
                aria-label="Dismiss upload error"
                className="shrink-0 rounded-full p-0.5 text-red-300 hover:bg-red-500/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </p>
          ) : null}
          {sendError ? (
            <p className="mb-2 flex items-center justify-between gap-2 text-xs text-red-400">
              <span>{sendError}</span>
              <button
                type="button"
                onClick={() => setSendError(null)}
                aria-label="Dismiss send error"
                className="shrink-0 rounded-full p-0.5 text-red-300 hover:bg-red-500/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </p>
          ) : null}
          <div className="flex items-end gap-2">
            <input
              ref={fileRef}
              type="file"
              accept={ALLOWED_CHAT_FILE_MIMES.join(",")}
              className="hidden"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => {
                setUploadError(null);
                fileRef.current?.click();
              }}
              disabled={uploading !== null}
              aria-label="Share a file"
              title="Share a file (max 10 MB)"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-zinc-800 text-zinc-300 transition hover:bg-zinc-700 hover:text-white disabled:opacity-40"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <div className="relative min-w-0 flex-1">
              {pickerOpen && (
                <EmojiPicker onPick={pickEmoji} onClose={() => setPickerOpen(false)} />
              )}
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
                placeholder="Message the room..."
                maxLength={ROOM_MESSAGE_MAX_CHARS}
                className="block w-full resize-none overflow-y-auto rounded-xl border border-white/10 bg-zinc-800 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setPickerOpen((open) => !open)}
              aria-label="Add emoji"
              aria-expanded={pickerOpen}
              title="Add emoji"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-zinc-800 text-zinc-300 transition hover:bg-zinc-700 hover:text-white"
            >
              <Smile className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void send()}
              disabled={!draft.trim()}
              aria-label="Send message"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white transition hover:bg-emerald-500 disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
          {draft.length > 800 && (
            <p className="mt-1 text-right text-[10px] text-zinc-500">
              {draft.length}/{ROOM_MESSAGE_MAX_CHARS}
            </p>
          )}
        </div>
      </aside>
      {lightbox && (
        <div
          role="dialog"
          aria-label={lightbox.name}
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/85 p-4"
        >
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label="Close image"
            className="self-end rounded-full p-2 text-white transition hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={callActions.chatFileHref(lightbox.url)}
            alt={lightbox.name}
            className="max-h-[80vh] max-w-full rounded-xl object-contain"
          />
          <p className="max-w-full truncate text-sm text-zinc-300">
            {lightbox.name} · {formatFileSize(lightbox.size)}
          </p>
        </div>
      )}
    </>
  );
}
