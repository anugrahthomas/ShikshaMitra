import { expect, test } from "vitest";
import callReducer, {
  joinStarted,
  whiteboardCleared,
  whiteboardCurrentPageChanged,
  whiteboardDrawingChanged,
  whiteboardElementReceived,
  whiteboardElementsRemoved,
  whiteboardElementsSet,
  whiteboardOpenChanged,
  whiteboardPageAdded,
  whiteboardPagesSet,
} from "../src/store/callSlice.ts";
import type { WhiteboardElement, WhiteboardPage } from "../src/call/protocol.ts";

function freshState() {
  return callReducer(undefined, { type: "@@INIT" });
}

function page(id: string): WhiteboardPage {
  return { id, name: "Page " + id };
}

function stroke(id: string, pageId = "p1"): WhiteboardElement {
  return {
    id,
    pageId,
    type: "stroke",
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.3, y: 0.4 },
    ],
    color: "#000000",
    width: 3,
    tool: "pen",
    by: { socketId: "peer-1", name: "Ana" },
    at: 1000,
  };
}

/** Fresh state landed on page p1 (pages p1 + p2, no elements). */
function onPageOne() {
  let state = freshState();
  state = callReducer(state, whiteboardPagesSet({ pages: [page("p1"), page("p2")] }));
  state = callReducer(state, whiteboardCurrentPageChanged({ pageId: "p1", elements: [] }));
  return state;
}

test("whiteboardElementReceived appends an element to the current page", () => {
  let state = onPageOne();
  expect(state.whiteboardElements.length).toBe(0);
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e1") }));
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e2") }));
  expect(state.whiteboardElements.length).toBe(2);
  expect(state.whiteboardElements.at(1)?.id).toBe("e2");
});

test("whiteboardElementReceived ignores a duplicate id", () => {
  let state = onPageOne();
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e1") }));
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e1") }));
  expect(state.whiteboardElements.length).toBe(1);
});

test("whiteboardElementReceived caps the page at 500, dropping the oldest", () => {
  let state = onPageOne();
  for (let i = 0; i < 501; i++) {
    state = callReducer(state, whiteboardElementReceived({ element: stroke("e" + i) }));
  }
  expect(state.whiteboardElements.length).toBe(500);
  expect(state.whiteboardElements.at(0)?.id).toBe("e1");
  expect(state.whiteboardElements.at(-1)?.id).toBe("e500");
});

test("whiteboardElementReceived ignores elements for another page", () => {
  let state = onPageOne();
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e1", "p2") }));
  expect(state.whiteboardElements.length).toBe(0);
});

test("whiteboardElementsRemoved removes by ids, and a wrong page is a no-op", () => {
  let state = onPageOne();
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e1") }));
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e2") }));
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e3") }));
  state = callReducer(
    state,
    whiteboardElementsRemoved({ pageId: "p2", ids: ["e1"] }),
  );
  expect(state.whiteboardElements.map((e) => e.id)).toEqual(["e1", "e2", "e3"]);
  state = callReducer(
    state,
    whiteboardElementsRemoved({ pageId: "p1", ids: ["e1", "e3", "missing"] }),
  );
  expect(state.whiteboardElements.map((e) => e.id)).toEqual(["e2"]);
});

test("whiteboardElementsSet replaces the page and caps a long list at 500", () => {
  let state = onPageOne();
  state = callReducer(state, whiteboardElementReceived({ element: stroke("old") }));
  state = callReducer(
    state,
    whiteboardElementsSet({ elements: [stroke("e1"), stroke("e2")] }),
  );
  expect(state.whiteboardElements.map((e) => e.id)).toEqual(["e1", "e2"]);
  const many = Array.from({ length: 502 }, (_v, i) => stroke("e" + i));
  state = callReducer(state, whiteboardElementsSet({ elements: many }));
  expect(state.whiteboardElements.length).toBe(500);
  expect(state.whiteboardElements.at(0)?.id).toBe("e2");
  expect(state.whiteboardElements.at(-1)?.id).toBe("e501");
});

test("whiteboardPagesSet replaces the page list", () => {
  let state = freshState();
  state = callReducer(state, whiteboardPagesSet({ pages: [page("p1"), page("p2")] }));
  expect(state.whiteboardPages.map((p) => p.id)).toEqual(["p1", "p2"]);
  state = callReducer(state, whiteboardPagesSet({ pages: [page("p3")] }));
  expect(state.whiteboardPages.map((p) => p.id)).toEqual(["p3"]);
});

test("whiteboardPagesSet falls back when the current page disappears", () => {
  let state = onPageOne();
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e1") }));
  state = callReducer(state, whiteboardPagesSet({ pages: [page("p2"), page("p3")] }));
  expect(state.whiteboardCurrentPageId).toBe("p2");
  expect(state.whiteboardElements.length).toBe(0);
});

test("deleting the current page moves everyone to the first remaining page", () => {
  let state = onPageOne();
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e1") }));
  // The server's post-delete broadcasts: the remaining pages, then
  // the new current page with its elements.
  state = callReducer(state, whiteboardPagesSet({ pages: [page("p2")] }));
  expect(state.whiteboardCurrentPageId).toBe("p2");
  expect(state.whiteboardElements.length).toBe(0);
  state = callReducer(
    state,
    whiteboardCurrentPageChanged({ pageId: "p2", elements: [stroke("e9", "p2")] }),
  );
  expect(state.whiteboardCurrentPageId).toBe("p2");
  expect(state.whiteboardElements.map((e) => e.id)).toEqual(["e9"]);
});

test("deleting another page leaves the current page and its elements alone", () => {
  let state = onPageOne();
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e1") }));
  // The server's post-delete broadcasts: the remaining pages, then
  // the (unchanged) current page with its elements.
  state = callReducer(state, whiteboardPagesSet({ pages: [page("p1")] }));
  state = callReducer(
    state,
    whiteboardCurrentPageChanged({ pageId: "p1", elements: [stroke("e1")] }),
  );
  expect(state.whiteboardCurrentPageId).toBe("p1");
  expect(state.whiteboardElements.map((e) => e.id)).toEqual(["e1"]);
});

test("whiteboardCurrentPageChanged sets the page and its elements", () => {
  let state = onPageOne();
  state = callReducer(state, whiteboardElementReceived({ element: stroke("old") }));
  state = callReducer(
    state,
    whiteboardCurrentPageChanged({ pageId: "p2", elements: [stroke("e1", "p2")] }),
  );
  expect(state.whiteboardCurrentPageId).toBe("p2");
  expect(state.whiteboardElements.map((e) => e.id)).toEqual(["e1"]);
});

test("whiteboardPageAdded appends a page and ignores a duplicate id", () => {
  let state = freshState();
  state = callReducer(state, whiteboardPageAdded({ page: page("p1") }));
  state = callReducer(state, whiteboardPageAdded({ page: page("p2") }));
  state = callReducer(state, whiteboardPageAdded({ page: page("p1") }));
  expect(state.whiteboardPages.map((p) => p.id)).toEqual(["p1", "p2"]);
});

test("whiteboardDrawingChanged toggles the flag, default true", () => {
  let state = freshState();
  expect(state.whiteboardDrawingEnabled).toBe(true);
  state = callReducer(state, whiteboardDrawingChanged({ enabled: false }));
  expect(state.whiteboardDrawingEnabled).toBe(false);
  state = callReducer(state, whiteboardDrawingChanged({ enabled: true }));
  expect(state.whiteboardDrawingEnabled).toBe(true);
});

test("whiteboardCleared clears only the named page", () => {
  let state = onPageOne();
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e1") }));
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e2") }));
  expect(state.whiteboardElements.length).toBe(2);
  state = callReducer(
    state,
    whiteboardCleared({ pageId: "p2", by: "Ana", at: 2000 }),
  );
  expect(state.whiteboardElements.length).toBe(2);
  state = callReducer(
    state,
    whiteboardCleared({ pageId: "p1", by: "Ana", at: 2000 }),
  );
  expect(state.whiteboardElements.length).toBe(0);
});

test("whiteboardCleared with no page clears the current page", () => {
  let state = onPageOne();
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e1") }));
  state = callReducer(state, whiteboardCleared());
  expect(state.whiteboardElements.length).toBe(0);
});

test("whiteboardOpenChanged toggles the panel flag", () => {
  let state = freshState();
  expect(state.whiteboardOpen).toBe(false);
  state = callReducer(state, whiteboardOpenChanged({ open: true }));
  expect(state.whiteboardOpen).toBe(true);
  state = callReducer(state, whiteboardOpenChanged({ open: false }));
  expect(state.whiteboardOpen).toBe(false);
});

test("joinStarted resets the whiteboard state for the new room", () => {
  let state = onPageOne();
  state = callReducer(state, whiteboardElementReceived({ element: stroke("e1") }));
  state = callReducer(state, whiteboardDrawingChanged({ enabled: false }));
  expect(state.whiteboardElements.length).toBe(1);
  expect(state.whiteboardPages.length).toBe(2);
  state = callReducer(state, joinStarted({ roomId: "room-2" }));
  expect(state.whiteboardElements).toEqual([]);
  expect(state.whiteboardPages).toEqual([]);
  expect(state.whiteboardCurrentPageId).toBeNull();
  expect(state.whiteboardDrawingEnabled).toBe(true);
});
