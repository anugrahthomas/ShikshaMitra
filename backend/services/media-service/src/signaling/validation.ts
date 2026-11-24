/**
 * Pure validation for the room-broadcast call events (reactions, hand raise,
 * live-subtitle audio chunks, translated-voice toggle). Kept free of
 * socket.io and mediasoup so it can be unit-tested without a running
 * server: see validation.test.ts (run with npm test). The emoji list must
 * match REACTION_EMOJIS in frontend/src/call/protocol.ts.
 */
export const REACTION_EMOJIS = ["👍", "👎", "👏", "😂", "🥲", "😭", "🥳", "🥰", "😡", "☠️"] as const;

export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

/** Minimum gap between two reactions from the same socket, to stop mash-spam. */
export const REACTION_MIN_GAP_MS = 500;

export function isAllowedReaction(emoji: unknown): emoji is ReactionEmoji {
  return typeof emoji === "string" && (REACTION_EMOJIS as readonly string[]).includes(emoji);
}

export function canSendReaction(lastSentAt: number | undefined, now: number): boolean {
  return now - (lastSentAt ?? 0) >= REACTION_MIN_GAP_MS;
}

export function isValidHandRaise(raised: unknown): raised is boolean {
  return typeof raised === "boolean";
}

/** Live subtitles (Milestone 2): one mic chunk is a 4s webm/opus clip. */
export const SUBTITLE_CHUNK_MAX_BYTES = 1_000_000;

export function isValidAudioChunk(data: unknown): data is Buffer {
  return Buffer.isBuffer(data) && data.length > 0 && data.length <= SUBTITLE_CHUNK_MAX_BYTES;
}

/** Subtitles support both directions between English and Hindi for now
 *  (the AI service's only pairs). Same-language pairs are not supported. */
export function isSupportedSubtitlePair(source: unknown, target: unknown): boolean {
  return (source === "en" && target === "hi") || (source === "hi" && target === "en");
}

/** A client toggle flag (translated-voice on/off) must be a boolean. */
export function isValidBooleanFlag(value: unknown): value is boolean {
  return typeof value === "boolean";
}

// ---------------------------------------------------------------------------
// Chat file sharing
// ---------------------------------------------------------------------------

/** One file per chat message, at most 10 MB. */
export const CHAT_FILE_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Allowlist by MIME type — deny-by-default, so executables, scripts and
 * HTML (which could run in the room) are rejected. The frontend mirrors
 * this list in src/call/chatFiles.ts for its pre-upload check; the server
 * list here is the authority.
 */
export const ALLOWED_CHAT_FILE_MIMES: readonly string[] = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/zip",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "audio/webm",
  "video/mp4",
  "video/webm",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];

export function isAllowedChatFileMime(mime: unknown): mime is string {
  return typeof mime === "string" && (ALLOWED_CHAT_FILE_MIMES as readonly string[]).includes(mime);
}

export function isValidChatFileSize(size: unknown): size is number {
  return typeof size === "number" && size > 0 && size <= CHAT_FILE_MAX_BYTES;
}

/** File extension derived from the MIME type — the stored name is a random
 *  UUID plus this extension, never the client-supplied filename. */
export function extFromChatMime(mime: string): string {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/gif":
      return "gif";
    case "image/webp":
      return "webp";
    case "application/pdf":
      return "pdf";
    case "text/plain":
      return "txt";
    case "text/csv":
      return "csv";
    case "application/zip":
      return "zip";
    case "audio/mpeg":
      return "mp3";
    case "audio/wav":
      return "wav";
    case "audio/ogg":
      return "ogg";
    case "audio/webm":
      return "webm";
    case "video/mp4":
      return "mp4";
    case "video/webm":
      return "webm";
    case "application/msword":
      return "doc";
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return "docx";
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return "xlsx";
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return "pptx";
    default:
      return "bin";
  }
}

/** Stored chat-file ids are exactly a UUID plus a short extension. */
export function isSafeChatFileId(id: unknown): id is string {
  return typeof id === "string" && /^[0-9a-f-]{36}\.[a-z0-9]{1,10}$/.test(id);
}

/** Display name for a chat file: trimmed, at most 100 chars, no path
 *  separators or control characters (safe for Content-Disposition). */
export function sanitizeFileName(name: string): string {
  return name
    .replace(/[\\/:*?"<>|\r\n\t]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}

/** Records shared in one room — the room-close cleanup uses this to find
 *  what to delete. Generic over any map whose values carry a roomId. */
export function collectRoomFiles<T extends { roomId: string }>(
  all: Map<string, T>,
  roomId: string,
): T[] {
  const out: T[] = [];
  for (const record of all.values()) {
    if (record.roomId === roomId) out.push(record);
  }
  return out;
}
