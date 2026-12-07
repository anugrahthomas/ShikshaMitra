import { expect, test } from "vitest";
import {
  QUALITY_MAX_BITRATE_KBPS,
  QUALITY_MAX_PEERS,
  isValidQualityReport,
  mergeQualitySummaries,
  sanitizeQualityReport,
} from "../src/signaling/validation.js";
import type { QualitySummary } from "../src/signaling/validation.js";

function report(peer: Record<string, unknown>): QualitySummary {
  return {
    sampledAt: 60000,
    peers: [
      {
        socketId: "self",
        name: "Me",
        avgBitrateKbps: 800,
        avgPacketLossPct: 1,
        avgJitterMs: 12,
        avgRttMs: 42,
        samples: 12,
        ...peer,
      },
    ],
  };
}

test("isValidQualityReport accepts a well-formed client view", () => {
  expect(isValidQualityReport(report({}))).toBe(true);
  // A peer with only some fields measured is still valid.
  expect(isValidQualityReport(report({ avgBitrateKbps: undefined, avgRttMs: undefined }))).toBe(true);
});

test("isValidQualityReport rejects bad shapes", () => {
  const bad: unknown[] = [
    null,
    undefined,
    "report",
    42,
    { sampledAt: 60000, peers: [] },
    { sampledAt: 0, peers: [report({}).peers[0]] },
    { sampledAt: "60000", peers: [report({}).peers[0]] },
    { sampledAt: 60000 },
    report({ socketId: "" }),
    report({ name: "  " }),
    report({ name: "x".repeat(101) }),
    report({ avgBitrateKbps: -1 }),
    report({ avgBitrateKbps: QUALITY_MAX_BITRATE_KBPS + 1 }),
    report({ avgPacketLossPct: 101 }),
    report({ avgJitterMs: -5 }),
    report({ avgRttMs: 10001 }),
    report({ samples: 0 }),
    report({ samples: 1.5 }),
    report({ samples: 100001 }),
  ];
  for (const value of bad) {
    expect(isValidQualityReport(value), JSON.stringify(value)).toBe(false);
  }
});

test("isValidQualityReport bounds the peer count", () => {
  const many = Array.from({ length: QUALITY_MAX_PEERS + 1 }, (_v, i) => ({
    socketId: "peer-" + i,
    name: "Peer " + i,
    samples: 1,
  }));
  expect(isValidQualityReport({ sampledAt: 1000, peers: many })).toBe(false);
  expect(
    isValidQualityReport({ sampledAt: 1000, peers: many.slice(0, QUALITY_MAX_PEERS) }),
  ).toBe(true);
});

test("sanitizeQualityReport trims names and returns null for invalid payloads", () => {
  const cleaned = sanitizeQualityReport(report({ name: "  Me  " }));
  expect(cleaned?.peers[0].name).toBe("Me");
  expect(cleaned?.sampledAt).toBe(60000);
  expect(sanitizeQualityReport({ sampledAt: 1, peers: [] })).toBeNull();
  expect(sanitizeQualityReport(null)).toBeNull();
});

test("mergeQualitySummaries prefers each peer's own view of itself", () => {
  const merged = mergeQualitySummaries([
    {
      senderSocketId: "a",
      summary: {
        sampledAt: 1000,
        peers: [
          { socketId: "a", name: "Ana", avgBitrateKbps: 900, samples: 10 },
          { socketId: "b", name: "Bo", avgBitrateKbps: 100, samples: 10 },
        ],
      },
    },
    {
      senderSocketId: "b",
      summary: {
        sampledAt: 2000,
        peers: [
          { socketId: "b", name: "Bo", avgBitrateKbps: 700, samples: 8 },
          { socketId: "a", name: "Ana", avgBitrateKbps: 200, samples: 8 },
        ],
      },
    },
  ]);
  expect(merged?.sampledAt).toBe(2000);
  const byId = new Map(merged?.peers.map((p) => [p.socketId, p]));
  // Ana's own outbound view (900) wins over Bo's inbound view (200).
  expect(byId.get("a")?.avgBitrateKbps).toBe(900);
  // Bo's own outbound view (700) wins over Ana's inbound view (100).
  expect(byId.get("b")?.avgBitrateKbps).toBe(700);
});

test("mergeQualitySummaries keeps a peer who never reported, from an observer", () => {
  const merged = mergeQualitySummaries([
    {
      senderSocketId: "a",
      summary: {
        sampledAt: 1000,
        peers: [
          { socketId: "a", name: "Ana", avgBitrateKbps: 900, samples: 10 },
          { socketId: "c", name: "Cy", avgBitrateKbps: 300, samples: 10 },
        ],
      },
    },
  ]);
  expect(merged?.peers.map((p) => p.socketId).sort()).toEqual(["a", "c"]);
  expect(merged?.peers.find((p) => p.socketId === "c")?.avgBitrateKbps).toBe(300);
});

test("mergeQualitySummaries is undefined with no reports", () => {
  expect(mergeQualitySummaries([])).toBeUndefined();
  expect(mergeQualitySummaries([{ senderSocketId: "a", summary: { sampledAt: 1, peers: [] } }])).toBeUndefined();
});
