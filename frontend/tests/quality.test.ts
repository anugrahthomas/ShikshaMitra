import { expect, test } from "vitest";
import {
  QUALITY_MAX_SAMPLES_PER_PEER,
  QUALITY_SAMPLE_INTERVAL_MS,
  averageSamples,
  bitrateKbps,
  extractRtcStats,
  packetLossPct,
  qualityLevel,
  sampleFromStats,
  summarizeSamples,
} from "../src/call/quality.ts";
import type { PeerQualitySample } from "../src/call/protocol.ts";

test("sampling runs every 5s and keeps at most an hour of samples per peer", () => {
  expect(QUALITY_SAMPLE_INTERVAL_MS).toBe(5000);
  expect(QUALITY_MAX_SAMPLES_PER_PEER).toBe(720);
});

test("bitrateKbps converts a byte delta over the interval to kbps", () => {
  // 12500 bytes in 5s = 100000 bits / 5s = 20 kbps.
  expect(bitrateKbps(0, 12500, 5000)).toBeCloseTo(20, 6);
  // 112500 bytes in 5s = 180 kbps.
  expect(bitrateKbps(1000, 113500, 5000)).toBeCloseTo(180, 6);
});

test("bitrateKbps is undefined for a zero or negative interval or a backwards counter", () => {
  expect(bitrateKbps(0, 1000, 0)).toBeUndefined();
  expect(bitrateKbps(0, 1000, -5)).toBeUndefined();
  expect(bitrateKbps(2000, 1000, 5000)).toBeUndefined();
  expect(bitrateKbps(1000, 1000, 5000)).toBe(0);
});

test("packetLossPct is lost over lost plus received", () => {
  expect(packetLossPct(5, 95)).toBeCloseTo(5, 6);
  expect(packetLossPct(0, 100)).toBe(0);
  expect(packetLossPct(10, 0)).toBe(100);
  expect(packetLossPct(0, 0)).toBeUndefined();
});

test("extractRtcStats reads outbound bytes and remote-inbound loss, jitter and RTT", () => {
  const stats = extractRtcStats([
    { type: "outbound-rtp", bytesSent: 500000, packetsSent: 500 },
    { type: "remote-inbound-rtp", packetsLost: 5, fractionLost: 0.02, jitter: 0.012, roundTripTime: 0.08 },
  ]);
  expect(stats.bytesSent).toBe(500000);
  expect(stats.packetsSent).toBe(500);
  expect(stats.packetsLost).toBe(5);
  expect(stats.fractionLost).toBe(0.02);
  expect(stats.jitterMs).toBeCloseTo(12, 6);
  expect(stats.rttMs).toBeCloseTo(80, 6);
});

test("extractRtcStats reads inbound bytes, loss and jitter for a consumer", () => {
  const stats = extractRtcStats([
    { type: "inbound-rtp", bytesReceived: 250000, packetsReceived: 250, packetsLost: 2, jitter: 0.005 },
  ]);
  expect(stats.bytesReceived).toBe(250000);
  expect(stats.packetsReceived).toBe(250);
  expect(stats.packetsLost).toBe(2);
  expect(stats.jitterMs).toBeCloseTo(5, 6);
  expect(stats.rttMs).toBeUndefined();
});

test("extractRtcStats prefers the candidate-pair RTT over remote-inbound RTT", () => {
  const stats = extractRtcStats([
    { type: "remote-inbound-rtp", roundTripTime: 0.2 },
    { type: "remote-candidate-pair", currentRoundTripTime: 0.045 },
  ]);
  expect(stats.rttMs).toBeCloseTo(45, 6);
});

test("extractRtcStats returns no RTT when neither report carries one", () => {
  const stats = extractRtcStats([
    { type: "outbound-rtp", bytesSent: 1000, packetsSent: 10 },
  ]);
  expect(stats.rttMs).toBeUndefined();
});

test("sampleFromStats combines a bitrate delta with loss, jitter and RTT", () => {
  const sample = sampleFromStats(0, 0, 12500, 5000, {
    bytesSent: 12500,
    packetsLost: 2,
    packetsReceived: 98,
    jitterMs: 12,
    rttMs: 45,
  });
  expect(sample.bitrateKbps).toBeCloseTo(20, 6);
  expect(sample.packetLossPct).toBeCloseTo(2, 6);
  expect(sample.jitterMs).toBe(12);
  expect(sample.rttMs).toBe(45);
});

test("sampleFromStats has no bitrate on the first tick, when there is no baseline", () => {
  const sample = sampleFromStats(undefined, undefined, 12500, 5000, {
    packetsLost: 0,
    packetsReceived: 10,
    jitterMs: 3,
  });
  expect(sample.bitrateKbps).toBeUndefined();
  expect(sample.packetLossPct).toBe(0);
  expect(sample.jitterMs).toBe(3);
  expect(sample.rttMs).toBeUndefined();
});

test("sampleFromStats prefers fractionLost for outbound loss", () => {
  const sample = sampleFromStats(0, 0, 1000, 5000, {
    packetsLost: 50,
    packetsSent: 100,
    fractionLost: 0.05,
  });
  expect(sample.packetLossPct).toBeCloseTo(5, 6);
});

function sample(
  socketId: string,
  at: number,
  fields: Partial<PeerQualitySample>,
): PeerQualitySample {
  return { socketId, name: socketId === "self" ? "Me" : "Ana", at, ...fields };
}

test("averageSamples averages only the defined fields", () => {
  const row = averageSamples([
    sample("self", 1000, { bitrateKbps: 100, packetLossPct: 0, jitterMs: 10, rttMs: 40 }),
    sample("self", 6000, { bitrateKbps: 200, packetLossPct: 2, jitterMs: 20 }),
    sample("self", 11000, { packetLossPct: 4, jitterMs: 30, rttMs: 60 }),
  ]);
  expect(row?.socketId).toBe("self");
  expect(row?.samples).toBe(3);
  expect(row?.avgBitrateKbps).toBeCloseTo(150, 6);
  expect(row?.avgPacketLossPct).toBeCloseTo(2, 6);
  expect(row?.avgJitterMs).toBeCloseTo(20, 6);
  expect(row?.avgRttMs).toBeCloseTo(50, 6);
});

test("averageSamples omits a field no sample measured", () => {
  const row = averageSamples([
    sample("peer-1", 1000, { bitrateKbps: 100 }),
    sample("peer-1", 6000, { bitrateKbps: 300 }),
  ]);
  expect(row?.avgBitrateKbps).toBeCloseTo(200, 6);
  expect(row?.avgPacketLossPct).toBeUndefined();
  expect(row?.avgJitterMs).toBeUndefined();
  expect(row?.avgRttMs).toBeUndefined();
});

test("averageSamples is undefined for an empty list", () => {
  expect(averageSamples([])).toBeUndefined();
});

test("summarizeSamples builds one row per peer and undefined when empty", () => {
  const summary = summarizeSamples(
    [
      { socketId: "self", name: "Me", samples: [sample("self", 1000, { bitrateKbps: 100 })] },
      { socketId: "peer-1", name: "Ana", samples: [sample("peer-1", 1000, { bitrateKbps: 200 })] },
      { socketId: "peer-2", name: "Bo", samples: [] },
    ],
    60000,
  );
  expect(summary?.sampledAt).toBe(60000);
  expect(summary?.peers.map((p) => p.socketId)).toEqual(["self", "peer-1"]);
  expect(summary?.peers[0].avgBitrateKbps).toBeCloseTo(100, 6);
  expect(summarizeSamples([], 60000)).toBeUndefined();
  expect(summarizeSamples([{ socketId: "x", name: "X", samples: [] }], 60000)).toBeUndefined();
});

test("qualityLevel is undefined with no sample or no measured field", () => {
  expect(qualityLevel(undefined)).toBeUndefined();
  expect(qualityLevel(sample("self", 1000, { bitrateKbps: 500 }))).toBeUndefined();
});

test("qualityLevel grades clean samples excellent and degrades on loss, jitter or RTT", () => {
  expect(qualityLevel(sample("self", 1000, { packetLossPct: 0, jitterMs: 5, rttMs: 40 }))).toBe("excellent");
  expect(qualityLevel(sample("self", 1000, { packetLossPct: 1, jitterMs: 10, rttMs: 100 }))).toBe("good");
  expect(qualityLevel(sample("self", 1000, { packetLossPct: 3, jitterMs: 10, rttMs: 100 }))).toBe("fair");
  expect(qualityLevel(sample("self", 1000, { packetLossPct: 0, jitterMs: 80, rttMs: 100 }))).toBe("fair");
  expect(qualityLevel(sample("self", 1000, { packetLossPct: 0, jitterMs: 10, rttMs: 300 }))).toBe("fair");
  expect(qualityLevel(sample("self", 1000, { packetLossPct: 8, jitterMs: 10, rttMs: 100 }))).toBe("poor");
  expect(qualityLevel(sample("self", 1000, { packetLossPct: 0, jitterMs: 200, rttMs: 100 }))).toBe("poor");
  expect(qualityLevel(sample("self", 1000, { packetLossPct: 0, jitterMs: 10, rttMs: 500 }))).toBe("poor");
});

test("qualityLevel judges only the fields present", () => {
  expect(qualityLevel(sample("self", 1000, { rttMs: 40 }))).toBe("excellent");
  expect(qualityLevel(sample("self", 1000, { packetLossPct: 6 }))).toBe("poor");
});
