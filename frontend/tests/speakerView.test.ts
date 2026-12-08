import { expect, test } from "vitest";
import callReducer, {
  activityNoticeSet,
  joinConnected,
  joinStarted,
  layoutAutoSwitchedForShare,
  layoutChanged,
  layoutMenuOpenChanged,
  layoutRestoredAfterShare,
  peerJoined,
  peerLeft,
  peerLocalMuteToggled,
  pinChanged,
  speakerStripChanged,
} from "../src/store/callSlice.ts";
import {
  activeSpeakerPinId,
  listRows,
  listViewSplit,
  resolveLargeTileId,
  type SpeakerTileRef,
} from "../src/call/speakerView.ts";

function freshState() {
  return callReducer(undefined, { type: "@@INIT" });
}

function tile(id: string, pinId: string, speaking = false): SpeakerTileRef {
  return { id, pinId, speaking };
}

const tiles = [
  tile("local-cam", "local"),
  tile("cam-ana", "peer-1", true),
  tile("cam-bo", "peer-2"),
];

test("resolveLargeTileId returns null with no tiles", () => {
  expect(resolveLargeTileId([], null, null)).toBeNull();
});

test("resolveLargeTileId falls back to the first tile with no pin or speaker", () => {
  expect(resolveLargeTileId(tiles, null, null)).toBe("local-cam");
});

test("resolveLargeTileId prefers the active speaker over the first tile", () => {
  expect(resolveLargeTileId(tiles, null, "peer-1")).toBe("cam-ana");
});

test("resolveLargeTileId prefers the pinned tile over the active speaker", () => {
  expect(resolveLargeTileId(tiles, "peer-2", "peer-1")).toBe("cam-bo");
});

test("resolveLargeTileId falls back to the speaker when the pinned tile is gone", () => {
  expect(resolveLargeTileId(tiles, "peer-9", "peer-1")).toBe("cam-ana");
});

test("resolveLargeTileId falls back to the first tile when pin and speaker are both gone", () => {
  expect(resolveLargeTileId(tiles, "peer-9", "peer-9")).toBe("local-cam");
});

test("resolveLargeTileId pins the local tile", () => {
  expect(resolveLargeTileId(tiles, "local", "peer-1")).toBe("local-cam");
});

test("resolveLargeTileId prefers the shared screen over the active speaker", () => {
  const shared = [
    tile("local-cam", "local"),
    tile("cam-ana", "peer-1", true),
    tile("screen-ana", "peer-1"),
  ];
  expect(resolveLargeTileId(shared, null, "peer-1", "screen-ana")).toBe("screen-ana");
});

test("resolveLargeTileId prefers the shared screen over a pin", () => {
  const shared = [
    tile("local-cam", "local"),
    tile("cam-ana", "peer-1"),
    tile("screen-bo", "peer-2"),
  ];
  expect(resolveLargeTileId(shared, "peer-1", null, "screen-bo")).toBe("screen-bo");
});

test("resolveLargeTileId falls back to the speaker when the shared screen is gone", () => {
  expect(resolveLargeTileId(tiles, null, "peer-1", "screen-gone")).toBe("cam-ana");
});

test("activeSpeakerPinId returns the speaking peer, the local client, or null", () => {
  expect(
    activeSpeakerPinId(
      [
        { socketId: "peer-1", speaking: false },
        { socketId: "peer-2", speaking: true },
      ],
      false,
    ),
  ).toBe("peer-2");
  expect(activeSpeakerPinId([{ socketId: "peer-1", speaking: false }], true)).toBe("local");
  expect(activeSpeakerPinId([{ socketId: "peer-1", speaking: false }], false)).toBeNull();
  expect(activeSpeakerPinId([], false)).toBeNull();
});

test("layout defaults to gallery and layoutChanged switches it", () => {
  let state = freshState();
  expect(state.layout).toBe("gallery");
  state = callReducer(state, layoutChanged({ layout: "speaker" }));
  expect(state.layout).toBe("speaker");
  state = callReducer(state, layoutChanged({ layout: "gallery" }));
  expect(state.layout).toBe("gallery");
});

test("pinChanged sets the pin and switches to speaker view", () => {
  let state = freshState();
  state = callReducer(state, pinChanged({ socketId: "peer-1" }));
  expect(state.pinnedSocketId).toBe("peer-1");
  expect(state.layout).toBe("speaker");
});

test("pinChanged clears the pin and leaves the layout alone", () => {
  let state = freshState();
  state = callReducer(state, pinChanged({ socketId: "peer-1" }));
  state = callReducer(state, pinChanged({ socketId: null }));
  expect(state.pinnedSocketId).toBeNull();
  expect(state.layout).toBe("speaker");
});

test("screen share auto-switches to speaker view and restores the layout when it ends", () => {
  let state = freshState();
  state = callReducer(state, layoutAutoSwitchedForShare({ from: "gallery" }));
  expect(state.layout).toBe("speaker");
  expect(state.layoutBeforeShare).toBe("gallery");
  state = callReducer(state, layoutRestoredAfterShare());
  expect(state.layout).toBe("gallery");
  expect(state.layoutBeforeShare).toBeNull();
});

test("layoutChanged mid-share rewrites the restore target", () => {
  let state = freshState();
  state = callReducer(state, layoutAutoSwitchedForShare({ from: "gallery" }));
  state = callReducer(state, layoutChanged({ layout: "list" }));
  expect(state.layout).toBe("list");
  expect(state.layoutBeforeShare).toBe("list");
  state = callReducer(state, layoutRestoredAfterShare());
  expect(state.layout).toBe("list");
});

test("layoutRestoredAfterShare is a no-op with no auto-switch in effect", () => {
  let state = freshState();
  state = callReducer(state, layoutRestoredAfterShare());
  expect(state.layout).toBe("gallery");
  expect(state.layoutBeforeShare).toBeNull();
});

test("pinChanged mid-share makes speaker view the restore target", () => {
  let state = freshState();
  state = callReducer(state, layoutAutoSwitchedForShare({ from: "gallery" }));
  state = callReducer(state, pinChanged({ socketId: "peer-1" }));
  expect(state.layout).toBe("speaker");
  expect(state.layoutBeforeShare).toBe("speaker");
});

test("peerLocalMuteToggled mutes and unmutes one peer only", () => {
  let state = freshState();
  expect(state.peerMutedLocally).toEqual({});
  state = callReducer(state, peerLocalMuteToggled({ socketId: "peer-1" }));
  expect(state.peerMutedLocally).toEqual({ "peer-1": true });
  state = callReducer(state, peerLocalMuteToggled({ socketId: "peer-2" }));
  expect(state.peerMutedLocally).toEqual({ "peer-1": true, "peer-2": true });
  state = callReducer(state, peerLocalMuteToggled({ socketId: "peer-1" }));
  expect(state.peerMutedLocally).toEqual({ "peer-2": true });
});

test("peerLeft clears the pin when the pinned peer leaves and drops their local mute", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(state, peerJoined({ socketId: "peer-1", name: "Ana" }));
  state = callReducer(state, peerJoined({ socketId: "peer-2", name: "Bo" }));
  state = callReducer(state, pinChanged({ socketId: "peer-1" }));
  state = callReducer(state, peerLocalMuteToggled({ socketId: "peer-1" }));
  state = callReducer(state, peerLocalMuteToggled({ socketId: "peer-2" }));
  state = callReducer(state, peerLeft({ socketId: "peer-1" }));
  expect(state.pinnedSocketId).toBeNull();
  expect(state.peerMutedLocally).toEqual({ "peer-2": true });
});

test("peerLeft keeps the pin when another peer leaves", () => {
  let state = freshState();
  state = callReducer(state, joinConnected({ socketId: "me" }));
  state = callReducer(state, peerJoined({ socketId: "peer-1", name: "Ana" }));
  state = callReducer(state, peerJoined({ socketId: "peer-2", name: "Bo" }));
  state = callReducer(state, pinChanged({ socketId: "peer-1" }));
  state = callReducer(state, peerLeft({ socketId: "peer-2" }));
  expect(state.pinnedSocketId).toBe("peer-1");
});

test("joinStarted resets layout, pin and local mutes", () => {
  let state = freshState();
  state = callReducer(state, pinChanged({ socketId: "peer-1" }));
  state = callReducer(state, peerLocalMuteToggled({ socketId: "peer-2" }));
  state = callReducer(state, joinStarted({ roomId: "room-1" }));
  expect(state.layout).toBe("gallery");
  expect(state.pinnedSocketId).toBeNull();
  expect(state.peerMutedLocally).toEqual({});
});

test("layoutChanged accepts the list layout", () => {
  let state = freshState();
  state = callReducer(state, layoutChanged({ layout: "list" }));
  expect(state.layout).toBe("list");
  state = callReducer(state, layoutChanged({ layout: "gallery" }));
  expect(state.layout).toBe("gallery");
});

test("speakerStrip defaults to bottom and speakerStripChanged moves it", () => {
  let state = freshState();
  expect(state.speakerStrip).toBe("bottom");
  state = callReducer(state, speakerStripChanged({ strip: "right" }));
  expect(state.speakerStrip).toBe("right");
  state = callReducer(state, speakerStripChanged({ strip: "bottom" }));
  expect(state.speakerStrip).toBe("bottom");
});

test("layoutMenuOpenChanged opens and closes the layout menu", () => {
  let state = freshState();
  expect(state.layoutMenuOpen).toBe(false);
  state = callReducer(state, layoutMenuOpenChanged({ open: true }));
  expect(state.layoutMenuOpen).toBe(true);
  state = callReducer(state, layoutMenuOpenChanged({ open: false }));
  expect(state.layoutMenuOpen).toBe(false);
});

test("listRows returns one row per participant, first tile wins", () => {
  const rows = listRows([
    { id: "local-cam", pinId: "local", name: "Me", speaking: false, audioMuted: false, local: true },
    { id: "cam-ana", pinId: "peer-1", name: "Ana", speaking: true, audioMuted: false, handRaised: true, local: false },
    { id: "screen-ana", pinId: "peer-1", name: "Ana", speaking: false, audioMuted: false, local: false },
    { id: "cam-bo", pinId: "peer-2", name: "Bo", speaking: false, audioMuted: true, local: false, avatarUrl: "https://example.invalid/a.png" },
  ]);
  expect(rows).toEqual([
    { id: "local-cam", pinId: "local", name: "Me", speaking: false, audioMuted: false, local: true },
    { id: "cam-ana", pinId: "peer-1", name: "Ana", speaking: true, audioMuted: false, handRaised: true, local: false },
    { id: "cam-bo", pinId: "peer-2", name: "Bo", speaking: false, audioMuted: true, local: false, avatarUrl: "https://example.invalid/a.png" },
  ]);
});

test("listRows returns an empty list with no tiles", () => {
  expect(listRows([])).toEqual([]);
});

test("listViewSplit keeps the large tile out of the name list", () => {
  const tiles = [
    { id: "local-cam", pinId: "local", name: "Me", speaking: false, audioMuted: false, local: true },
    { id: "cam-ana", pinId: "peer-1", name: "Ana", speaking: true, audioMuted: false, local: false },
    { id: "screen-ana", pinId: "peer-1", name: "Ana", speaking: false, audioMuted: false, local: false },
    { id: "cam-bo", pinId: "peer-2", name: "Bo", speaking: false, audioMuted: true, local: false },
  ];
  const { large, rows } = listViewSplit(tiles, "cam-ana");
  expect(large?.id).toBe("cam-ana");
  expect(rows.map((r) => r.pinId)).toEqual(["local", "peer-2"]);
});

test("listViewSplit falls back to the first tile with no large tile id", () => {
  const tiles = [
    { id: "local-cam", pinId: "local", name: "Me", speaking: false, audioMuted: false, local: true },
    { id: "cam-ana", pinId: "peer-1", name: "Ana", speaking: true, audioMuted: false, local: false },
  ];
  const { large, rows } = listViewSplit(tiles, null);
  expect(large?.id).toBe("local-cam");
  expect(rows.map((r) => r.pinId)).toEqual(["peer-1"]);
});

test("listViewSplit is empty with no tiles", () => {
  const { large, rows } = listViewSplit([], null);
  expect(large).toBeUndefined();
  expect(rows).toEqual([]);
});

test("listRows keeps the sharing flag on the row tile", () => {
  const rows = listRows([
    { id: "local-cam", pinId: "local", name: "Me", speaking: false, audioMuted: false, local: true },
    { id: "cam-ana", pinId: "peer-1", name: "Ana", speaking: false, audioMuted: false, local: false, sharing: true },
    { id: "screen-ana", pinId: "peer-1", name: "Ana", speaking: false, audioMuted: false, local: false },
  ]);
  expect(rows.map((r) => r.pinId)).toEqual(["local", "peer-1"]);
  expect(rows[1]?.sharing).toBe(true);
  expect(rows[0]?.sharing).toBeUndefined();
});

test("activityNoticeSet sets the transient activity notice", () => {
  let state = freshState();
  expect(state.activityNotice).toBeNull();
  state = callReducer(state, activityNoticeSet({ notice: "Ana joined" }));
  expect(state.activityNotice).toBe("Ana joined");
});

test("activityNoticeSet clears the notice with null", () => {
  let state = freshState();
  state = callReducer(state, activityNoticeSet({ notice: "Ana joined" }));
  state = callReducer(state, activityNoticeSet({ notice: null }));
  expect(state.activityNotice).toBeNull();
});

test("activityNoticeSet replaces a previous notice", () => {
  let state = freshState();
  state = callReducer(state, activityNoticeSet({ notice: "Ana joined" }));
  state = callReducer(state, activityNoticeSet({ notice: "Bo left" }));
  expect(state.activityNotice).toBe("Bo left");
});
