import { expect, test } from "vitest";
import callReducer, {
  callEnded,
  joinConnected,
  joinStarted,
  peerJoined,
  peerLeft,
  qualityOpenChanged,
  qualitySamplesUpdated,
} from "../src/store/callSlice.ts";
import type { PeerQualitySample } from "../src/call/protocol.ts";

function freshState() {
  return callReducer(undefined, { type: "@@INIT" });
}

function sample(socketId: string, name: string, bitrateKbps: number): PeerQualitySample {
  return { socketId, name, bitrateKbps, packetLossPct: 1, jitterMs: 5, at: 1000 };
}

function connectedState() {
  let state = freshState();
  state = callReducer(state, joinStarted({ roomId: "room-1" }));
  state = callReducer(state, joinConnected({ socketId: "self" }));
  state = callReducer(state, peerJoined({ socketId: "peer-1", name: "Ana" }));
  return state;
}

test("quality state starts empty and closed", () => {
  const state = freshState();
  expect(state.qualityOwn).toBeUndefined();
  expect(state.qualityPeers).toEqual({});
  expect(state.qualityOpen).toBe(false);
});

test("qualitySamplesUpdated stores the own sample and per-peer samples", () => {
  let state = connectedState();
  state = callReducer(
    state,
    qualitySamplesUpdated({
      samples: [
        { ...sample("self", "Me", 800), rttMs: 42 },
        sample("peer-1", "Ana", 600),
      ],
    }),
  );
  expect(state.qualityOwn?.bitrateKbps).toBe(800);
  expect(state.qualityOwn?.rttMs).toBe(42);
  expect(state.qualityPeers["peer-1"]?.bitrateKbps).toBe(600);
});

test("qualitySamplesUpdated keeps only the latest sample per peer", () => {
  let state = connectedState();
  state = callReducer(state, qualitySamplesUpdated({ samples: [sample("peer-1", "Ana", 600)] }));
  state = callReducer(state, qualitySamplesUpdated({ samples: [sample("peer-1", "Ana", 450)] }));
  expect(state.qualityPeers["peer-1"]?.bitrateKbps).toBe(450);
});

test("qualitySamplesUpdated ignores samples for peers who already left", () => {
  let state = connectedState();
  state = callReducer(state, qualitySamplesUpdated({ samples: [sample("ghost", "Bo", 100)] }));
  expect(state.qualityPeers["ghost"]).toBeUndefined();
});

test("peerLeft drops that peer's stats sample", () => {
  let state = connectedState();
  state = callReducer(state, qualitySamplesUpdated({ samples: [sample("peer-1", "Ana", 600)] }));
  expect(state.qualityPeers["peer-1"]).toBeTruthy();
  state = callReducer(state, peerLeft({ socketId: "peer-1" }));
  expect(state.qualityPeers["peer-1"]).toBeUndefined();
});

test("qualityOpenChanged toggles the panel flag", () => {
  let state = freshState();
  state = callReducer(state, qualityOpenChanged({ open: true }));
  expect(state.qualityOpen).toBe(true);
  state = callReducer(state, qualityOpenChanged({ open: false }));
  expect(state.qualityOpen).toBe(false);
});

test("callEnded clears quality state", () => {
  let state = connectedState();
  state = callReducer(state, qualitySamplesUpdated({ samples: [sample("peer-1", "Ana", 600)] }));
  state = callReducer(state, qualityOpenChanged({ open: true }));
  state = callReducer(state, callEnded());
  expect(state.qualityOwn).toBeUndefined();
  expect(state.qualityPeers).toEqual({});
  expect(state.qualityOpen).toBe(false);
});
