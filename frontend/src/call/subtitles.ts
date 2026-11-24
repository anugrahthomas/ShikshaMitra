/**
 * Live mic capture for translated subtitles (Milestone 2, pulled forward
 * from Milestone 3).
 *
 * The capture records the local mic stream in short chunks with
 * MediaRecorder and hands each chunk to the caller, which sends it to the
 * media-service over Socket.IO. It is a second consumer of the same mic
 * track the call already uses — recording does not disturb the call.
 *
 * Silence gating: Whisper hallucinates on silence, so an AnalyserNode
 * samples the mic level while each chunk is recorded and chunks whose
 * loudest moment stays below SUBTITLE_SILENCE_RMS are dropped in the
 * browser, never sent. If the analyser cannot be created (rare), every
 * chunk is sent and the server still skips empty transcripts.
 */
export const SUBTITLE_CHUNK_MS = 4000;
export const SUBTITLE_LEVEL_SAMPLE_MS = 250;
/** RMS below this counts as silence. Tunable: raise it if quiet speech is
 *  dropped, lower it if silence slips through. */
export const SUBTITLE_SILENCE_RMS = 0.02;

/** RMS level of byte time-domain data from an AnalyserNode (0..~1). */
export function rmsLevel(data: Uint8Array): number {
  if (data.length === 0) return 0;
  let sum = 0;
  for (const v of data) {
    const n = (v - 128) / 128;
    sum += n * n;
  }
  return Math.sqrt(sum / data.length);
}

export interface SubtitleCaptureOpts {
  chunkMs?: number;
  onAudio: (blob: Blob) => void;
}

export class SubtitleCapture {
  private recorder: MediaRecorder | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private sampleTimer: number | null = null;
  private windowPeak = 0;
  private started = false;

  constructor(
    private stream: MediaStream,
    private opts: SubtitleCaptureOpts,
  ) {}

  start(): void {
    if (this.started) return;
    this.started = true;
    const mimeType = ["audio/webm;codecs=opus", "audio/webm"].find((t) =>
      MediaRecorder.isTypeSupported(t),
    );
    const recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    recorder.ondataavailable = (e) => {
      const peak = this.windowPeak;
      this.windowPeak = 0;
      if (e.data.size > 0 && peak >= SUBTITLE_SILENCE_RMS) {
        this.opts.onAudio(e.data);
      }
    };
    this.recorder = recorder;
    try {
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(this.stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      this.audioCtx = ctx;
      this.analyser = analyser;
      const buf = new Uint8Array(analyser.fftSize);
      this.sampleTimer = window.setInterval(() => {
        analyser.getByteTimeDomainData(buf);
        this.windowPeak = Math.max(this.windowPeak, rmsLevel(buf));
      }, SUBTITLE_LEVEL_SAMPLE_MS);
    } catch {
      this.windowPeak = 1;
    }
    recorder.start(this.opts.chunkMs ?? SUBTITLE_CHUNK_MS);
  }

  stop(): void {
    this.started = false;
    if (this.sampleTimer !== null) {
      window.clearInterval(this.sampleTimer);
      this.sampleTimer = null;
    }
    try {
      this.recorder?.stop();
    } catch {
      /* already stopped */
    }
    this.recorder = null;
    void this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
    this.analyser = null;
    this.windowPeak = 0;
  }
}
