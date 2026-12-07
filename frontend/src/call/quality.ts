import type {
  PeerQualitySample,
  QualityPeerAverage,
  QualitySummary,
} from "./protocol.ts";

/**
 * Quality analytics (Module 6): pure helpers over mediasoup-client
 * getStats() reports. No socket, no Redux, no DOM here — the engine
 * (src/call/engine.ts) owns sampling, this file only turns raw stats
 * into per-peer samples and call averages. Unit-tested in
 * tests/quality.test.ts.
 *
 * What is measured, per peer, every 5s:
 *   own outbound — video/audio producer bytesSent deltas give the
 *     send bitrate; the remote-inbound-rtp report gives packet loss
 *     and jitter for what the server actually received; RTT comes
 *     from the send transport's remote-candidate-pair report
 *     (currentRoundTripTime), falling back to the remote-inbound
 *     report's roundTripTime. When neither carries an RTT, rttMs is
 *     left undefined rather than faked.
 *   each remote peer — the video/audio consumers' inbound-rtp
 *     reports give bytesReceived deltas (receive bitrate), packet
 *     loss and jitter. Consumers carry no RTT, so per-peer rttMs is
 *     always undefined: the panel shows a dash for peers.
 */

export const QUALITY_SAMPLE_INTERVAL_MS = 5000;

/** Samples kept per peer for the end-of-call averages: 720 samples
 *  at 5s is one hour; older samples are dropped. */
export const QUALITY_MAX_SAMPLES_PER_PEER = 720;

/** Bitrate in kbps from a byte-counter delta. Undefined when the
 *  interval is not positive or the counter went backwards (a reset). */
export function bitrateKbps(
  prevBytes: number,
  bytes: number,
  dtMs: number,
): number | undefined {
  if (!Number.isFinite(prevBytes) || !Number.isFinite(bytes) || !Number.isFinite(dtMs)) {
    return undefined;
  }
  if (dtMs <= 0 || bytes < prevBytes) return undefined;
  return ((bytes - prevBytes) * 8) / (dtMs / 1000) / 1000;
}

/** Packet-loss percent from lost/received counters. Undefined when
 *  there are no packets to judge by. Clamped to 0-100. */
export function packetLossPct(
  packetsLost: number,
  packetsReceived: number,
): number | undefined {
  if (!Number.isFinite(packetsLost) || !Number.isFinite(packetsReceived)) return undefined;
  const total = packetsLost + packetsReceived;
  if (total <= 0) return undefined;
  return Math.min(100, Math.max(0, (packetsLost / total) * 100));
}

/** One getStats() report entry, as a plain record. The engine flattens
 *  the RTCStatsReport into these so this file stays DOM-free. */
export type RtcStatEntry = Record<string, unknown>;

export interface ExtractedRtcStats {
  bytesSent?: number;
  bytesReceived?: number;
  packetsSent?: number;
  packetsReceived?: number;
  packetsLost?: number;
  /** fractionLost from remote-inbound-rtp, 0-1, when present */
  fractionLost?: number;
  jitterMs?: number;
  rttMs?: number;
}

function num(entry: RtcStatEntry, key: string): number | undefined {
  const value = entry[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * Pull the fields quality sampling needs out of one producer, consumer
 * or transport getStats() report. Sums byte/packet counters across
 * the report's rtp entries; jitter is the worst (largest) jitter in
 * the report; RTT prefers the candidate-pair report and falls back
 * to remote-inbound-rtp's roundTripTime. All times are converted to
 * milliseconds here, so callers never juggle seconds.
 */
export function extractRtcStats(entries: RtcStatEntry[]): ExtractedRtcStats {
  const out: ExtractedRtcStats = {};
  for (const entry of entries) {
    const type = entry.type;
    if (type === "outbound-rtp") {
      const bytes = num(entry, "bytesSent");
      if (bytes !== undefined) out.bytesSent = (out.bytesSent ?? 0) + bytes;
      const packets = num(entry, "packetsSent");
      if (packets !== undefined) out.packetsSent = (out.packetsSent ?? 0) + packets;
    } else if (type === "inbound-rtp") {
      const bytes = num(entry, "bytesReceived");
      if (bytes !== undefined) out.bytesReceived = (out.bytesReceived ?? 0) + bytes;
      const packets = num(entry, "packetsReceived");
      if (packets !== undefined) out.packetsReceived = (out.packetsReceived ?? 0) + packets;
      const lost = num(entry, "packetsLost");
      if (lost !== undefined) out.packetsLost = (out.packetsLost ?? 0) + lost;
      const jitter = num(entry, "jitter");
      if (jitter !== undefined) {
        out.jitterMs = Math.max(out.jitterMs ?? 0, jitter * 1000);
      }
    } else if (type === "remote-inbound-rtp") {
      const lost = num(entry, "packetsLost");
      if (lost !== undefined) out.packetsLost = (out.packetsLost ?? 0) + lost;
      const fraction = num(entry, "fractionLost");
      if (fraction !== undefined) out.fractionLost = fraction;
      const jitter = num(entry, "jitter");
      if (jitter !== undefined) {
        out.jitterMs = Math.max(out.jitterMs ?? 0, jitter * 1000);
      }
      const rtt = num(entry, "roundTripTime");
      if (rtt !== undefined && out.rttMs === undefined) out.rttMs = rtt * 1000;
    } else if (type === "remote-candidate-pair" || type === "candidate-pair") {
      const rtt = num(entry, "currentRoundTripTime");
      if (rtt !== undefined) out.rttMs = rtt * 1000;
    }
  }
  return out;
}

export interface SampledStats {
  bitrateKbps?: number;
  packetLossPct?: number;
  jitterMs?: number;
  rttMs?: number;
}

/**
 * Turn extracted stats plus a previous byte counter into the four
 * sample fields. `bytes` is bytesSent for outbound or bytesReceived
 * for inbound, with `prevBytes`/`prevAt` the previous tick's values;
 * the first tick has no previous counter, so bitrate is undefined
 * and the caller records only the baseline. Loss prefers
 * fractionLost (remote-inbound), then lost/received counters, then
 * lost/sent counters for outbound reports that carry no received
 * count. Jitter and RTT pass through unchanged.
 */
export function sampleFromStats(
  prevBytes: number | undefined,
  prevAt: number | undefined,
  bytes: number | undefined,
  at: number,
  stats: ExtractedRtcStats,
): SampledStats {
  const out: SampledStats = {};
  if (prevBytes !== undefined && prevAt !== undefined && bytes !== undefined) {
    const bitrate = bitrateKbps(prevBytes, bytes, at - prevAt);
    if (bitrate !== undefined) out.bitrateKbps = bitrate;
  }
  if (stats.fractionLost !== undefined) {
    out.packetLossPct = Math.min(100, Math.max(0, stats.fractionLost * 100));
  } else if (stats.packetsLost !== undefined && stats.packetsReceived !== undefined) {
    const loss = packetLossPct(stats.packetsLost, stats.packetsReceived);
    if (loss !== undefined) out.packetLossPct = loss;
  } else if (stats.packetsLost !== undefined && stats.packetsSent !== undefined) {
    const loss = packetLossPct(stats.packetsLost, stats.packetsSent);
    if (loss !== undefined) out.packetLossPct = loss;
  }
  if (stats.jitterMs !== undefined) out.jitterMs = stats.jitterMs;
  if (stats.rttMs !== undefined) out.rttMs = stats.rttMs;
  return out;
}

/**
 * Average one peer's samples into the per-peer summary row. Only
 * defined fields are averaged (a peer with no video has no bitrate
 * on audio-only ticks, and that must not drag the average to zero);
 * a peer with no defined field at all still reports its sample
 * count. Undefined for an empty sample list.
 */
export function averageSamples(samples: PeerQualitySample[]): QualityPeerAverage | undefined {
  if (samples.length === 0) return undefined;
  const first = samples[0];
  const avg = (pick: (s: PeerQualitySample) => number | undefined): number | undefined => {
    let sum = 0;
    let count = 0;
    for (const s of samples) {
      const value = pick(s);
      if (value !== undefined) {
        sum += value;
        count += 1;
      }
    }
    return count > 0 ? sum / count : undefined;
  };
  const row: QualityPeerAverage = {
    socketId: first.socketId,
    name: first.name,
    samples: samples.length,
  };
  const bitrate = avg((s) => s.bitrateKbps);
  if (bitrate !== undefined) row.avgBitrateKbps = bitrate;
  const loss = avg((s) => s.packetLossPct);
  if (loss !== undefined) row.avgPacketLossPct = loss;
  const jitter = avg((s) => s.jitterMs);
  if (jitter !== undefined) row.avgJitterMs = jitter;
  const rtt = avg((s) => s.rttMs);
  if (rtt !== undefined) row.avgRttMs = rtt;
  return row;
}

/**
 * Build the end-of-call summary from every peer's samples: one
 * averaged row per peer, in first-seen order. Undefined when no peer
 * has any samples (nothing to report).
 */
export function summarizeSamples(
  byPeer: Array<{ socketId: string; name: string; samples: PeerQualitySample[] }>,
  sampledAt: number,
): QualitySummary | undefined {
  const peers: QualityPeerAverage[] = [];
  for (const entry of byPeer) {
    const row = averageSamples(entry.samples);
    if (row) peers.push(row);
  }
  if (peers.length === 0) return undefined;
  return { sampledAt, peers };
}

/**
 * One-word grade for a live sample, for the header badge next to
 * "Connected". Undefined when there is no sample yet, or when the
 * sample carries none of loss, jitter or RTT to judge by. Missing
 * fields count as no trouble — only measured trouble downgrades.
 */
export type QualityLevel = "excellent" | "good" | "fair" | "poor";

export function qualityLevel(
  sample: PeerQualitySample | undefined,
): QualityLevel | undefined {
  if (!sample) return undefined;
  const loss = sample.packetLossPct;
  const jitter = sample.jitterMs;
  const rtt = sample.rttMs;
  if (loss === undefined && jitter === undefined && rtt === undefined) return undefined;
  if ((loss ?? 0) > 5 || (jitter ?? 0) > 100 || (rtt ?? 0) > 400) return "poor";
  if ((loss ?? 0) > 2 || (jitter ?? 0) > 50 || (rtt ?? 0) > 250) return "fair";
  if ((loss ?? 0) > 0.5 || (jitter ?? 0) > 30 || (rtt ?? 0) > 150) return "good";
  return "excellent";
}
