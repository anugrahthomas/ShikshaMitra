import { expect, test } from "vitest";
import { buildPageListRows } from "../src/call/whiteboardPages.ts";
import type { WhiteboardPage } from "../src/call/protocol.ts";

function page(id: string): WhiteboardPage {
  return { id, name: "Page " + id };
}

const twoPages = [page("p1"), page("p2")];

test("moderator can switch to a non-current page", () => {
  const rows = buildPageListRows(twoPages, "p1", true);
  const other = rows.find((row) => row.id === "p2");
  expect(other?.isCurrent).toBe(false);
  expect(other?.canSwitch).toBe(true);
  expect(other?.switchTitle).toBe("Switch to Page p2");
});

test("the current page is marked and cannot be switched", () => {
  const rows = buildPageListRows(twoPages, "p1", true);
  const current = rows.find((row) => row.id === "p1");
  expect(current?.isCurrent).toBe(true);
  expect(current?.canSwitch).toBe(false);
  expect(current?.switchTitle).toBe("Switch to Page p1");
});

test("a student cannot switch any page", () => {
  const rows = buildPageListRows(twoPages, "p1", false);
  expect(rows.map((row) => row.canSwitch)).toEqual([false, false]);
  expect(rows[0]?.switchTitle).toBe("Only a host, co-host or teacher can switch pages");
  expect(rows[1]?.switchTitle).toBe("Only a host, co-host or teacher can switch pages");
});

test("a moderator can delete the current page when more than one exists", () => {
  const rows = buildPageListRows(twoPages, "p1", true);
  expect(rows.find((row) => row.id === "p1")?.canDelete).toBe(true);
});

test("a moderator cannot delete the only page", () => {
  const rows = buildPageListRows([page("p1")], "p1", true);
  expect(rows[0]?.canDelete).toBe(false);
});

test("a student cannot delete even the current page", () => {
  const rows = buildPageListRows(twoPages, "p1", false);
  expect(rows.map((row) => row.canDelete)).toEqual([false, false]);
});

test("a non-current page is never deletable", () => {
  const rows = buildPageListRows([page("p1"), page("p2"), page("p3")], "p1", true);
  expect(rows.map((row) => row.canDelete)).toEqual([true, false, false]);
});

test("no pages gives no rows", () => {
  expect(buildPageListRows([], null, true)).toEqual([]);
});

test("an unknown current page marks nothing current and allows no delete", () => {
  const rows = buildPageListRows(twoPages, "missing", true);
  expect(rows.map((row) => row.isCurrent)).toEqual([false, false]);
  expect(rows.map((row) => row.canDelete)).toEqual([false, false]);
  expect(rows.map((row) => row.canSwitch)).toEqual([true, true]);
});
