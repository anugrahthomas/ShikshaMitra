import { useEffect, useRef, useState } from "react";
import { Download, FileText, Loader2, Paperclip, Send, X } from "lucide-react";
import type { ChatFileAttachment } from "../../call/protocol.ts";
import type { ChatMessageState as ChatMessage } from "../../store/callSlice.ts";
import { chatFileHref, formatFileSize, isPreviewableImage } from "../../call/chatFiles.ts";
import { cn } from "../../lib/cn.ts";

function timeFmt(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function FileAttachment({ file }: { file: ChatFileAttachment }) {
  const href = chatFileHref(file.url);
  if (isPreviewableImage(file.mime)) {
    return (
      <a href={href} target="_blank" rel="noreferrer" title={file.name} className="block">
        <img src={href} alt={file.name} className="max-h-48 max-w-full rounded-xl object-cover" />
        <span className="mt-1 flex items-center gap-1 text-xs opacity-80">
          <Download className="h-3 w-3" />
          <span className="min-w-0 truncate">{file.name}</span>
          <span className="shrink-0">· {formatFileSize(file.size)}</span>
        </span>
      </a>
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
  onSend,
  onSendFile,
  onClose,
}: {
  messages: ChatMessage[];
  mySocketId: string;
  onSend: (text: string) => void;
  onSendFile: (file: File) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [uploading, setUploading] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    onSend(text);
    setDraft("");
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
    <aside className="flex h-full w-80 shrink-0 flex-col overflow-hidden rounded-3xl border border-white/10 bg-zinc-950/70 shadow-2xl backdrop-blur-xl">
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

      <div className="slim-scroll flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {messages.length === 0 && (
          <p className="py-8 text-center text-sm text-zinc-500">
            No messages yet — say hello to the room.
          </p>
        )}
        {messages.map((m) => {
          const mine = m.mine || m.socketId === mySocketId;
          return (
            <div key={m.id} className={cn("flex flex-col", mine ? "items-end" : "items-start")}>
              {!mine && <span className="mb-0.5 text-xs font-semibold text-zinc-400">{m.name}</span>}
              <div
                className={cn(
                  "max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed",
                  mine
                    ? "rounded-br-md bg-emerald-600 text-white"
                    : "rounded-bl-md bg-zinc-800 text-zinc-100",
                )}
              >
                {m.text ? <div className="break-words">{m.text}</div> : null}
                {m.file ? <FileAttachment file={m.file} /> : null}
              </div>
              <span className="mt-0.5 text-[10px] text-zinc-500">{timeFmt(m.at)}</span>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-white/10 p-3">
        {uploading ? (
          <p className="mb-2 flex items-center gap-2 text-xs text-zinc-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Uploading {uploading}...
          </p>
        ) : null}
        {uploadError ? (
          <p className="mb-2 text-xs text-red-400">{uploadError}</p>
        ) : null}
        <div className="flex gap-2">
          <input
            ref={fileRef}
            type="file"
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
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && send()}
            placeholder="Message the room..."
            maxLength={1000}
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-zinc-800 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={send}
            disabled={!draft.trim()}
            aria-label="Send message"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white transition hover:bg-emerald-500 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
