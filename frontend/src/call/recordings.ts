import { mediaBaseUrl } from "./chatFiles.ts";

/**
 * Recording downloads — client-side helpers (pure, unit-tested).
 *
 * The list/download go over HTTP to the media-service through the
 * gateway, exactly like chat files (GET {media}/api/media/recordings
 * /<roomId>). Access is per-room and per-requester: the server only
 * lists/downloads for someone who was in the room — a signed-in
 * user proves it with their access token, a guest still in the room
 * with their socket id. A plain <a href> cannot send a Bearer token,
 * so downloads go through downloadRecording(), which fetches with
 * the token and saves the blob in the browser.
 */

export type RecordingCloudStatus = "local-only" | "uploaded" | "unconfigured" | "failed";

export interface RecordingView {
  id: string;
  roomId: string;
  fileName: string;
  size: number;
  startedAt: number;
  endedAt: number;
  startedByName: string;
  cloudProvider: string;
  cloudStatus: RecordingCloudStatus;
  cloudLocation?: string;
  /** gateway path (/api/media/recordings/<room>/<id>) — prefix it
   *  with the media base URL, like a chat-file attachment url. */
  url: string;
}

/** Full URL for the recordings list of one room. */
export function recordingsListUrl(roomId: string): string {
  return mediaBaseUrl() + "/api/media/recordings/" + encodeURIComponent(roomId);
}

/** Full download URL for a recording view (its `url` is the gateway path). */
export function recordingDownloadHref(url: string): string {
  return mediaBaseUrl() + url;
}

/** List a room's recordings. Throws on a rejected list (403: not in
 *  that room) so the UI can show the reason. */
export async function fetchRecordings(
  roomId: string,
  token?: string,
  socketId?: string,
): Promise<RecordingView[]> {
  let url = recordingsListUrl(roomId);
  if (socketId) url = url + "?socketId=" + encodeURIComponent(socketId);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = "Bearer " + token;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "could not list recordings");
  }
  const body = (await res.json()) as { recordings?: RecordingView[] };
  return body.recordings ?? [];
}

/**
 * Download one recording in the browser: fetch with the access
 * token (the server checks the requester was in the room), then
 * save the blob under the server's filename.
 */
export async function downloadRecording(
  recording: RecordingView,
  token?: string,
  socketId?: string,
): Promise<void> {
  let url = recordingDownloadHref(recording.url);
  if (socketId) url = url + "?socketId=" + encodeURIComponent(socketId);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = "Bearer " + token;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "could not download recording");
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = recording.fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}


export async function recordingPlaybackUrl(recording: RecordingView, token: string | undefined, signal: AbortSignal): Promise<string> {
  const response = await fetch(recordingDownloadHref(recording.url) + "/playback-ticket", {
    method: "POST",
    headers: token ? { Authorization: "Bearer " + token } : undefined,
    signal,
  });
  const data = await response.json().catch(() => null) as { path?: string; error?: string } | null;
  if (!response.ok || !data?.path?.startsWith(recording.url + "/play?")) {
    throw new Error(data?.error ?? "Couldn’t open this recording.");
  }
  return recordingDownloadHref(data.path);
}
