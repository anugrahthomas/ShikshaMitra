/**
 * Chat file sharing — client-side helpers (pure, unit-tested).
 *
 * The upload goes over HTTP to the media-service through the gateway
 * (POST {media}/api/media/chat-files); the service then broadcasts a
 * chat-message carrying the file, so the message flows through the same
 * Redux path as text. The MIME allowlist and the 10 MB limit mirror the
 * server rules in media-service/src/signaling/validation.ts — the server
 * list is the authority, this one is only a pre-upload check so a bad
 * file fails fast in the UI instead of after the upload.
 */

export function mediaBaseUrl(): string {
  return (import.meta.env.VITE_MEDIA_URL as string | undefined) ?? "https://localhost:4001";
}

/** Full URL for the chat-file upload endpoint. */
export function chatFilesUploadUrl(): string {
  return mediaBaseUrl() + "/api/media/chat-files";
}

/** Room-membership proof for a file download: the server refuses a
 *  download without it (403), so every URL the browser fetches
 *  (image previews, downloads) must carry it. */
export interface FileUrlProof {
  roomId: string;
  socketId: string;
}

/** Download / preview URL for an attachment (its `url` is the gateway path).
 *  With a proof, the roomId/socketId query the download route requires
 *  is appended; without one the bare URL is returned (and the server
 *  answers 403). */
export function chatFileHref(url: string, proof?: FileUrlProof): string {
  const href = mediaBaseUrl() + url;
  if (!proof) return href;
  return (
    href +
    "?roomId=" +
    encodeURIComponent(proof.roomId) +
    "&socketId=" +
    encodeURIComponent(proof.socketId)
  );
}

export const CHAT_FILE_MAX_BYTES = 10 * 1024 * 1024;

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
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
];

/** Pre-upload check: null means the file may go up, otherwise the reason. */
export function checkChatFile(file: { size: number; type: string }): string | null {
  if (file.size <= 0) return "that file is empty";
  if (file.size > CHAT_FILE_MAX_BYTES) return "file must be at most 10 MB";
  if (!(ALLOWED_CHAT_FILE_MIMES as readonly string[]).includes(file.type)) {
    return "that file type is not allowed";
  }
  return null;
}

/** 1536 -> "1.5 KB", 1048576 -> "1.0 MB". */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + " B";
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value = value / 1024;
    unit += 1;
  }
  return value.toFixed(1) + " " + units[unit];
}

/** Images render as an inline thumbnail in the chat; anything else is a
 *  download row. */
export function isPreviewableImage(mime: string): boolean {
  return (
    mime === "image/jpeg" ||
    mime === "image/png" ||
    mime === "image/gif" ||
    mime === "image/webp"
  );
}
