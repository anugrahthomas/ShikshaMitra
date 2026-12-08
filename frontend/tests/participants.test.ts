import { expect, test } from "vitest";
import { filterParticipants } from "../src/call/participants.ts";

const peers = [
  { socketId: "peer-1", name: "Ana" },
  { socketId: "peer-2", name: "Bo" },
  { socketId: "peer-3", name: "Ananya" },
];

test("empty query returns every peer in the existing order", () => {
  expect(filterParticipants(peers, "")).toEqual(peers);
});

test("whitespace-only query returns every peer", () => {
  expect(filterParticipants(peers, "   ")).toEqual(peers);
});

test("matching is a case-insensitive substring", () => {
  expect(filterParticipants(peers, "AN")).toEqual([
    { socketId: "peer-1", name: "Ana" },
    { socketId: "peer-3", name: "Ananya" },
  ]);
  expect(filterParticipants(peers, "bo")).toEqual([{ socketId: "peer-2", name: "Bo" }]);
});

test("the query is trimmed before matching", () => {
  expect(filterParticipants(peers, "  ana  ")).toEqual([
    { socketId: "peer-1", name: "Ana" },
    { socketId: "peer-3", name: "Ananya" },
  ]);
});

test("no match returns an empty list", () => {
  expect(filterParticipants(peers, "zzz")).toEqual([]);
});

test("filtering is by name alone — no peer is exempted as self", () => {
  // The helper has no notion of self: the panel keeps the self row
  // visible itself, and every peer here is filtered by name only.
  expect(filterParticipants(peers, "me")).toEqual([]);
  expect(filterParticipants([{ socketId: "me", name: "Meera" }], "me")).toEqual([
    { socketId: "me", name: "Meera" },
  ]);
});
