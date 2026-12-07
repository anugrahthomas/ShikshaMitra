import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { types as ms } from "mediasoup";

/**
 * Server-side recording: mediasoup PlainTransport + ffmpeg.
 *
 * One PlainTransport + consumer per recorded producer sends RTP to a
 * local UDP port; ffmpeg listens on those ports (described by a
 * generated SDP file) and writes ONE mixed file: the first camera
 * video stream (screen share only if nobody has a camera on) plus
 * every audio stream mixed together with amix. Producers that join
 * after recording starts are not recorded — only the producers live
 * at start time are wired up.
 *
 * ffmpeg is a hard requirement, not an optional extra: startRecording
 * refuses honestly when ffmpeg is missing (see
 * RECORDING_FFMPEG_MISSING_ERROR) instead of pretending to record.
 * Install it with: brew install ffmpeg (libx264 + aac are included).
 *
 * Pure helpers (SDP + ffmpeg args + filename) live here so they can
 * be unit-tested without a running mediasoup worker or ffmpeg.
 */

export const RECORDING_FFMPEG_MISSING_ERROR =
  "recording unavailable: ffmpeg is not installed";

// ---------------------------------------------------------------------------
// ffmpeg availability
// ---------------------------------------------------------------------------

let ffmpegAvailableCache: boolean | null = null;

/** True when `ffmpeg` runs on this machine. Cached after the first check. */
export function isFfmpegAvailable(): boolean {
  if (ffmpegAvailableCache !== null) return ffmpegAvailableCache;
  try {
    const result = spawnSync("ffmpeg", ["-version"], { stdio: "ignore", timeout: 5000 });
    ffmpegAvailableCache = result.status === 0;
  } catch {
    ffmpegAvailableCache = false;
  }
  return ffmpegAvailableCache;
}

// ---------------------------------------------------------------------------
// SDP + ffmpeg args (pure)
// ---------------------------------------------------------------------------

export interface RecordingStreamInput {
  kind: "audio" | "video";
  port: number;
  payloadType: number;
  mimeType: string;
  clockRate: number;
  channels?: number;
  parameters: Record<string, unknown>;
  rtcpFeedback: { type: string; parameter?: string }[];
  ssrc: number;
}

function fmtpLine(payloadType: number, parameters: Record<string, unknown>): string | null {
  const entries = Object.entries(parameters);
  if (entries.length === 0) return null;
  const parts = entries.map(function (entry) {
    return entry[0] + "=" + String(entry[1]);
  });
  return "a=fmtp:" + payloadType + " " + parts.join(";");
}

/** One SDP describing every RTP stream ffmpeg should listen for. */
export function buildRecordingSdp(streams: RecordingStreamInput[]): string {
  const lines: string[] = [
    "v=0",
    "o=- 0 0 IN IP4 127.0.0.1",
    "s=last-recording",
    "c=IN IP4 127.0.0.1",
    "t=0 0",
  ];
  for (const stream of streams) {
    const media = stream.kind === "audio" ? "audio" : "video";
    lines.push("m=" + media + " " + stream.port + " RTP/AVP " + stream.payloadType);
    const subtype = stream.mimeType.split("/")[1] ?? "";
    let rtpmap = "a=rtpmap:" + stream.payloadType + " " + subtype + "/" + stream.clockRate;
    if (stream.kind === "audio" && stream.channels) {
      rtpmap = rtpmap + "/" + stream.channels;
    }
    lines.push(rtpmap);
    const fmtp = fmtpLine(stream.payloadType, stream.parameters);
    if (fmtp) lines.push(fmtp);
    for (const fb of stream.rtcpFeedback) {
      const param = fb.parameter ? " " + fb.parameter : "";
      lines.push("a=rtcp-fb:" + stream.payloadType + " " + fb.type + param);
    }
    lines.push("a=ssrc:" + stream.ssrc + " cname:recording");
  }
  return lines.join("\n") + "\n";
}

export interface FfmpegPlan {
  hasVideo: boolean;
  audioCount: number;
}

/**
 * ffmpeg argv for one mixed output file. Video (when present) is the
 * first video stream, re-encoded to H.264; audio is the single audio
 * stream, or all audio streams mixed with amix, re-encoded to AAC.
 * Throws when there is nothing to record.
 */
export function buildFfmpegArgs(
  sdpPath: string,
  outputPath: string,
  plan: FfmpegPlan,
): string[] {
  if (!plan.hasVideo && plan.audioCount === 0) {
    throw new Error("nothing to record");
  }
  const args: string[] = [
    "-y",
    "-protocol_whitelist",
    "file,rtp,udp",
    "-i",
    sdpPath,
  ];
  if (plan.audioCount > 1) {
    const inputs: string[] = [];
    for (let i = 0; i < plan.audioCount; i++) inputs.push("[0:a:" + i + "]");
    args.push(
      "-filter_complex",
      inputs.join("") +
        "amix=inputs=" +
        plan.audioCount +
        ":duration=longest:dropout_transition=0[aout]",
    );
  }
  if (plan.hasVideo) {
    args.push("-map", "0:v:0", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p");
  }
  if (plan.audioCount > 1) {
    args.push("-map", "[aout]");
  } else if (plan.audioCount === 1) {
    args.push("-map", "0:a:0");
  }
  if (plan.audioCount > 0) {
    args.push("-c:a", "aac", "-b:a", "128k");
  }
  args.push("-movflags", "+faststart", outputPath);
  return args;
}

// ---------------------------------------------------------------------------
// Recorder: PlainTransports + one ffmpeg process
// ---------------------------------------------------------------------------

export interface RecorderProducer {
  producer: ms.Producer;
  kind: ms.MediaKind;
  source?: string;
}

// UDP ports ffmpeg listens on, per stream. RTC media uses 40000-49999,
// so recording ports start above that and wrap rather than colliding
// with a live call. Two recordings at once share the counter, so their
// ports never overlap while the counter has room.
let nextRecordingPort = 52000;

function allocRecordingPorts(count: number): number[] {
  const ports: number[] = [];
  for (let i = 0; i < count; i++) {
    ports.push(nextRecordingPort);
    nextRecordingPort += 2;
    if (nextRecordingPort > 59990) nextRecordingPort = 52000;
  }
  return ports;
}

function delay(ms: number): Promise<void> {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

export class Recorder {
  readonly outputPath: string;
  readonly sdpPath: string;
  private ffmpeg: ChildProcess | null = null;
  private transports: ms.PlainTransport[] = [];
  private consumers: ms.Consumer[] = [];
  private stderrTail = "";

  constructor(outputPath: string) {
    this.outputPath = outputPath;
    this.sdpPath = outputPath + ".sdp";
  }

  /**
   * Wire every producer to ffmpeg and start writing the output file.
   * Returns what got recorded (video present, audio stream count).
   * Throws and cleans up when ffmpeg fails to start.
   */
  async start(router: ms.Router, producers: RecorderProducer[]): Promise<FfmpegPlan> {
    mkdirSync(path.dirname(this.outputPath), { recursive: true });
    // Camera video first, screen share second, audio last — the first
    // video stream in the SDP is the one ffmpeg maps into the file.
    const ordered = [...producers].sort(function (a, b) {
      const rank = function (p: RecorderProducer): number {
        if (p.kind === "video" && p.source !== "screen") return 0;
        if (p.kind === "video") return 1;
        return 2;
      };
      return rank(a) - rank(b);
    });
    const ports = allocRecordingPorts(ordered.length);
    const streams: RecordingStreamInput[] = [];
    try {
      for (let i = 0; i < ordered.length; i++) {
        const entry = ordered[i];
        const port = ports[i];
        const transport = await router.createPlainTransport({
          listenIp: { ip: "127.0.0.1" },
          rtcpMux: true,
          comedia: false,
        });
        this.transports.push(transport);
        const consumer = await transport.consume({
          producerId: entry.producer.id,
          rtpCapabilities: router.rtpCapabilities,
        });
        this.consumers.push(consumer);
        await transport.connect({ ip: "127.0.0.1", port });
        const params = consumer.rtpParameters;
        const codec = params.codecs[0];
        if (!codec) throw new Error("consumer has no codec");
        const ssrc = params.encodings && params.encodings[0] ? params.encodings[0].ssrc ?? 0 : 0;
        if (!ssrc) throw new Error("consumer has no SSRC");
        const rawParams = (codec as unknown as { parameters?: Record<string, unknown> }).parameters;
        const rawFeedback = (codec as unknown as { rtcpFeedback?: { type: string; parameter?: string }[] }).rtcpFeedback;
        streams.push({
          kind: entry.kind,
          port,
          payloadType: codec.payloadType,
          mimeType: codec.mimeType,
          clockRate: codec.clockRate,
          channels: codec.channels,
          parameters: rawParams ?? {},
          rtcpFeedback: rawFeedback ?? [],
          ssrc,
        });
      }
    } catch (err) {
      this.closeTransports();
      throw err;
    }
    const hasVideo = streams.some(function (s) {
      return s.kind === "video";
    });
    const audioCount = streams.filter(function (s) {
      return s.kind === "audio";
    }).length;
    const plan: FfmpegPlan = { hasVideo, audioCount };
    writeFileSync(this.sdpPath, buildRecordingSdp(streams));
    const args = buildFfmpegArgs(this.sdpPath, this.outputPath, plan);
    const child = spawn("ffmpeg", args, { stdio: ["pipe", "ignore", "pipe"] });
    this.ffmpeg = child;
    child.stderr?.on("data", (chunk: Buffer) => {
      this.stderrTail = (this.stderrTail + chunk.toString("utf-8")).slice(-2000);
    });
    // ffmpeg failing on a bad SDP exits almost immediately — catch
    // that here instead of reporting a recording that never started.
    await delay(400);
    if (child.exitCode !== null) {
      const detail = this.stderrTail.trim().slice(-500);
      this.closeTransports();
      this.ffmpeg = null;
      throw new Error("ffmpeg failed to start" + (detail ? ": " + detail : ""));
    }
    return plan;
  }

  /**
   * Stop ffmpeg cleanly ("q" on stdin, then SIGKILL after 5s) and
   * close the transports. Returns the output file size in bytes
   * (0 when ffmpeg never wrote a file).
   */
  async stop(): Promise<number> {
    const child = this.ffmpeg;
    this.ffmpeg = null;
    if (child) {
      const exited = new Promise<void>(function (resolve) {
        child.once("exit", function () {
          resolve();
        });
      });
      try {
        child.stdin?.write("q\n");
      } catch {
        // stdin already gone — fall through to the kill below
      }
      const exitedCleanly = await Promise.race([
        exited.then(function () {
          return true;
        }),
        delay(5000).then(function () {
          return false;
        }),
      ]);
      if (!exitedCleanly) {
        try {
          child.kill("SIGKILL");
        } catch {
          // already gone
        }
        await exited;
      }
    }
    this.closeTransports();
    try {
      unlinkSync(this.sdpPath);
    } catch {
      // the SDP file is scratch — a missing one is fine
    }
    try {
      return statSync(this.outputPath).size;
    } catch {
      return 0;
    }
  }

  /** Synchronous last resort for Room.close(): kill ffmpeg and drop
   *  the transports. The partial file is left on disk, unregistered. */
  killSync(): void {
    const child = this.ffmpeg;
    this.ffmpeg = null;
    if (child) {
      try {
        child.kill("SIGKILL");
      } catch {
        // already gone
      }
    }
    this.closeTransports();
  }

  private closeTransports(): void {
    for (const consumer of this.consumers) {
      try {
        consumer.close();
      } catch {
        // already closed
      }
    }
    this.consumers = [];
    for (const transport of this.transports) {
      try {
        transport.close();
      } catch {
        // already closed
      }
    }
    this.transports = [];
  }
}
