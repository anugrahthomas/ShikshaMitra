import { expect, test } from "vitest";
import callReducer, {
  connectionLost,
  joinConnected,
  joinFailed,
  joinStarted,
  layoutChanged,
  peerLocalMuteToggled,
  pinChanged,
  speakerStripChanged,
} from "../src/store/callSlice.ts";
import { shouldReconnectOnDisconnect, snapshotViewState } from "../src/call/reconnect.ts";

function freshState() {
  return callReducer(undefined, { type: "@@INIT" });
}

function connectedState() {
  let state = freshState();
  state = callReducer(state, joinStarted({ roomId: "room-1" }));
  state = callReducer(state, joinConnected({ socketId: "me" }));
  return state;
}

test("connectionLost moves a connected call to reconnecting", () => {
  let state = connectedState();
  expect(state.status).toBe("connected");
  state = callReducer(state, connectionLost());
  expect(state.status).toBe("reconnecting");
});

test("connectionLost is a no-op unless the call is connected", () => {
  let state = freshState();
  state = callReducer(state, connectionLost());
  expect(state.status).toBe("idle");
  state = callReducer(state, joinStarted({ roomId: "room-1" }));
  state = callReducer(state, connectionLost());
  expect(state.status).toBe("joining");
  state = callReducer(state, joinFailed({ error: "boom" }));
  state = callReducer(state, connectionLost());
  expect(state.status).toBe("failed");
});

test("a reconnecting call returns to connected on joinConnected", () => {
  let state = connectedState();
  state = callReducer(state, connectionLost());
  state = callReducer(state, joinConnected({ socketId: "me-2" }));
  expect(state.status).toBe("connected");
  expect(state.socketId).toBe("me-2");
  expect(state.error).toBeNull();
});

test("a reconnecting call falls back to failed when the rejoin fails", () => {
  let state = connectedState();
  state = callReducer(state, connectionLost());
  expect(state.status).toBe("reconnecting");
  state = callReducer(state, joinFailed({ error: "signaling connection timed out" }));
  expect(state.status).toBe("failed");
  expect(state.error).toBe("signaling connection timed out");
});

test("joinStarted resets layout, filmstrip, pin and local mutes, which the rejoin restores", () => {
  let state = connectedState();
  state = callReducer(state, layoutChanged({ layout: "speaker" }));
  state = callReducer(state, speakerStripChanged({ strip: "right" }));
  state = callReducer(state, pinChanged({ socketId: "peer-1" }));
  state = callReducer(state, peerLocalMuteToggled({ socketId: "peer-2" }));
  expect(state.layout).toBe("speaker");
  expect(state.speakerStrip).toBe("right");
  expect(state.pinnedSocketId).toBe("peer-1");
  expect(state.peerMutedLocally["peer-2"]).toBe(true);
  // The rejoin's teardown-and-rejoin runs joinStarted, which wipes them.
  state = callReducer(state, joinStarted({ roomId: "room-1" }));
  expect(state.status).toBe("joining");
  expect(state.layout).toBe("gallery");
  expect(state.speakerStrip).toBe("bottom");
  expect(state.pinnedSocketId).toBeNull();
  expect(state.peerMutedLocally).toEqual({});
  // The engine then restores the snapshot with the existing actions.
  state = callReducer(state, layoutChanged({ layout: "speaker" }));
  state = callReducer(state, speakerStripChanged({ strip: "right" }));
  state = callReducer(state, pinChanged({ socketId: "peer-1" }));
  state = callReducer(state, peerLocalMuteToggled({ socketId: "peer-2" }));
  expect(state.layout).toBe("speaker");
  expect(state.speakerStrip).toBe("right");
  expect(state.pinnedSocketId).toBe("peer-1");
  expect(state.peerMutedLocally["peer-2"]).toBe(true);
});

test("snapshotViewState captures layout, filmstrip, pin and the muted peers only", () => {
  const snapshot = snapshotViewState({
    layout: "speaker",
    speakerStrip: "right",
    pinnedSocketId: "peer-1",
    peerMutedLocally: { "peer-2": true, "peer-3": false },
  });
  expect(snapshot.layout).toBe("speaker");
  expect(snapshot.speakerStrip).toBe("right");
  expect(snapshot.pinnedSocketId).toBe("peer-1");
  expect(snapshot.mutedSocketIds).toEqual(["peer-2"]);
});

test("snapshotViewState is a copy: later changes do not leak into it", () => {
  const view = {
    layout: "gallery" as const,
    speakerStrip: "bottom" as const,
    pinnedSocketId: null as string | null,
    peerMutedLocally: { "peer-2": true } as Record<string, boolean>,
  };
  const snapshot = snapshotViewState(view);
  view.peerMutedLocally["peer-9"] = true;
  delete view.peerMutedLocally["peer-2"];
  expect(snapshot.mutedSocketIds).toEqual(["peer-2"]);
});

test("snapshotViewState handles the gallery default with nothing pinned or muted", () => {
  const snapshot = snapshotViewState({
    layout: "gallery",
    speakerStrip: "bottom",
    pinnedSocketId: null,
    peerMutedLocally: {},
  });
  expect(snapshot.layout).toBe("gallery");
  expect(snapshot.speakerStrip).toBe("bottom");
  expect(snapshot.pinnedSocketId).toBeNull();
  expect(snapshot.mutedSocketIds).toEqual([]);
});

test("shouldReconnectOnDisconnect rejoins on transport drops", () => {
  expect(shouldReconnectOnDisconnect("transport close")).toBe(true);
  expect(shouldReconnectOnDisconnect("transport error")).toBe(true);
  expect(shouldReconnectOnDisconnect("ping timeout")).toBe(true);
});

test("shouldReconnectOnDisconnect never rejoins a deliberate disconnect", () => {
  expect(shouldReconnectOnDisconnect("io server disconnect")).toBe(false);
  expect(shouldReconnectOnDisconnect("io client disconnect")).toBe(false);
});
