import { config } from "../config.js";

/** Timeout for one chunk round-trip to the AI service (Whisper tiny on CPU
 *  transcribes a 4s clip in ~1-2s; 60s is a generous ceiling). */
export const SUBTITLE_AI_TIMEOUT_MS = 60_000;

/** Timeout for one synthesis round-trip (Piper speaks a short sentence
 *  in well under a second; 30s is a generous ceiling). */
export const SUBTITLE_AUDIO_TIMEOUT_MS = 30_000;

/** The AI service rejects /synthesize text over 1000 chars (422); longer
 *  subtitles are truncated here so the clip is spoken instead of
 *  silently skipped. */
export const MAX_SYNTHESIS_TEXT_CHARS = 1000;

export interface SubtitleResult {
  original_text: string;
  translated_text: string;
  language: string | null;
  segments: { start: number; end: number; text: string }[];
}

/**
 * Send one recorded mic chunk to the AI service and return the
 * transcribe+translate result for the given source/target pair
 * (en->hi or hi->en). Throws on network error, non-2xx, or a
 * malformed response — the caller acks the client with the failure.
 */
export async function transcribeChunk(
  audio: Buffer,
  source: string = "en",
  target: string = "hi",
): Promise<SubtitleResult> {
  const form = new FormData();
  form.append("file", new Blob([Uint8Array.from(audio)], { type: "audio/webm" }), "chunk.webm");
  const url =
    config.aiServiceUrl +
    "/transcribe-translate?source=" +
    encodeURIComponent(source) +
    "&target=" +
    encodeURIComponent(target);
  const res = await fetch(url, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(SUBTITLE_AI_TIMEOUT_MS),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error("AI service " + res.status + (detail ? ": " + detail.slice(0, 200) : ""));
  }
  const body = (await res.json()) as Partial<SubtitleResult>;
  if (typeof body.original_text !== "string" || typeof body.translated_text !== "string") {
    throw new Error("AI service returned an unexpected response");
  }
  return {
    original_text: body.original_text,
    translated_text: body.translated_text,
    language: typeof body.language === "string" ? body.language : null,
    segments: Array.isArray(body.segments) ? body.segments : [],
  };
}

/**
 * Ask the AI service to speak translated text with the Piper voice for
 * the target language (Hindi voice for hi, English voice for en).
 * Returns raw WAV bytes. Throws on network error or non-2xx — the
 * caller treats a failure as best-effort (the subtitle was already
 * broadcast) and skips the audio.
 */
export async function synthesizeSpeech(text: string, target: string = "hi"): Promise<Buffer> {
  const clipped = text.slice(0, MAX_SYNTHESIS_TEXT_CHARS);
  const res = await fetch(config.aiServiceUrl + "/synthesize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: clipped, target_lang: target }),
    signal: AbortSignal.timeout(SUBTITLE_AUDIO_TIMEOUT_MS),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error("AI service " + res.status + (detail ? ": " + detail.slice(0, 200) : ""));
  }
  return Buffer.from(await res.arrayBuffer());
}

/** True when at least one peer in the room wants translated audio. */
export function roomWantsTranslatedAudio(
  peerSocketIds: string[],
  wantsAudio: Map<string, boolean>,
): boolean {
  return peerSocketIds.some((id) => wantsAudio.get(id) === true);
}
