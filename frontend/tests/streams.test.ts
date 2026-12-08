import { expect, test } from "vitest";
import { streamRegistry } from "../src/call/streams.ts";

/** A stand-in MediaStream: only getTracks/stop are used by the registry. */
function fakeStream(): { stream: MediaStream; stops: () => number } {
  let stopped = 0;
  const stream = {
    getTracks: () => [{ stop: () => { stopped += 1; } }],
  } as unknown as MediaStream;
  return { stream, stops: () => stopped };
}

test("set then get returns the same stream; unknown keys return null", () => {
  streamRegistry.clear();
  const { stream } = fakeStream();
  streamRegistry.set("cam-1", stream);
  expect(streamRegistry.get("cam-1")).toBe(stream);
  expect(streamRegistry.get("cam-missing")).toBe(null);
  streamRegistry.remove("cam-1");
});

test("remove deletes the stream and notifies subscribers", () => {
  streamRegistry.clear();
  const { stream } = fakeStream();
  let calls = 0;
  const off = streamRegistry.subscribe(() => { calls += 1; });
  streamRegistry.set("cam-2", stream);
  expect(calls).toBe(1);
  streamRegistry.remove("cam-2");
  expect(calls).toBe(2);
  expect(streamRegistry.get("cam-2")).toBe(null);
  off();
});

test("removing a missing key does not notify", () => {
  streamRegistry.clear();
  let calls = 0;
  const off = streamRegistry.subscribe(() => { calls += 1; });
  streamRegistry.remove("cam-missing");
  expect(calls).toBe(0);
  off();
});

test("unsubscribe stops notifications", () => {
  streamRegistry.clear();
  const { stream } = fakeStream();
  let calls = 0;
  const off = streamRegistry.subscribe(() => { calls += 1; });
  off();
  streamRegistry.set("cam-3", stream);
  expect(calls).toBe(0);
  streamRegistry.remove("cam-3");
});

test("clear stops every track, empties the registry, and notifies once", () => {
  streamRegistry.clear();
  const a = fakeStream();
  const b = fakeStream();
  let calls = 0;
  const off = streamRegistry.subscribe(() => { calls += 1; });
  streamRegistry.set("cam-4", a.stream);
  streamRegistry.set("cam-5", b.stream);
  calls = 0;
  streamRegistry.clear();
  expect(a.stops()).toBe(1);
  expect(b.stops()).toBe(1);
  expect(streamRegistry.get("cam-4")).toBe(null);
  expect(streamRegistry.get("cam-5")).toBe(null);
  expect(calls).toBe(1);
  // Clearing an empty registry is a no-op and does not notify.
  streamRegistry.clear();
  expect(calls).toBe(1);
  off();
});
