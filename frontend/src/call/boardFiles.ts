/**
 * Board file sharing — client-side helpers (pure, unit-tested).
 *
 * The upload goes over HTTP to the media-service through the gateway
 * (POST {media}/api/media/board-files); unlike a chat file, the
 * service sends no broadcast — the caller places the returned file on
 * the board itself (an image element, or addWhiteboardPdf for a PDF).
 * The MIME allowlist (images + PDF only) and the 10 MB limit mirror
 * the server rules — the server list is the authority, this one is
 * only a pre-upload check so a bad file fails fast in the UI instead
 * of after the upload.
 */

import { mediaBaseUrl, type FileUrlProof } from "./chatFiles.ts";

/** Full URL for the board-file upload endpoint. */
export function boardFilesUploadUrl(): string {
  return mediaBaseUrl() + "/api/media/board-files";
}

/** Download / preview URL for an attachment (its `url` is the gateway path).
 *  With a proof, the roomId/socketId query the download route requires
 *  is appended; without one the bare URL is returned (and the server
 *  answers 403). */
export function boardFileHref(url: string, proof?: FileUrlProof): string {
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

export const BOARD_FILE_MAX_BYTES = 10 * 1024 * 1024;

export const ALLOWED_BOARD_FILE_MIMES: readonly string[] = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/pdf",
];

/** A file uploaded for the board. `url` is the gateway path
 *  (/api/media/board-files/<id>); prefix it with the media base URL. */
export interface BoardFileAttachment {
  id: string;
  name: string;
  size: number;
  mime: string;
  url: string;
}

/** Pre-upload check: null means the file may go up, otherwise the reason. */
export function checkBoardFile(file: { size: number; type: string }): string | null {
  if (file.size <= 0) return "that file is empty";
  if (file.size > BOARD_FILE_MAX_BYTES) return "file must be at most 10 MB";
  if (!(ALLOWED_BOARD_FILE_MIMES as readonly string[]).includes(file.type)) {
    return "that file type is not allowed";
  }
  return null;
}

/** Images land on the board as image elements. */
export function isBoardImage(mime: string): boolean {
  return (
    mime === "image/jpeg" ||
    mime === "image/png" ||
    mime === "image/gif" ||
    mime === "image/webp"
  );
}

/** PDFs land on the board as one page per PDF page, via addWhiteboardPdf. */
export function isBoardPdf(mime: string): boolean {
  return mime === "application/pdf";
}
