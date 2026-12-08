import { expect, test } from "vitest";
import { classReturnPath } from "../src/call/joinRoom.ts";
import fixtures from "../src/dev/fixtures.json";
import { isLocalDevOrigin } from "../src/dev/local.ts";

test("developer shortcuts use distinct codes accepted by the actual join lobby", () => {
  expect(new Set(fixtures.meetings.map((item) => item.code)).size).toBe(fixtures.meetings.length);
  for (const item of fixtures.meetings) {
    expect(classReturnPath(item.code)).toBe(`/m/${item.code}`);
  }
});

test("developer menu is limited to loopback app and API origins", () => {
  for (const origin of ["https://localhost:5173", "http://127.0.0.1:3000", "http://[::1]:3000"]) {
    expect(isLocalDevOrigin(origin)).toBe(true);
  }
  for (const origin of ["https://example.com", "https://localhost.example.com", "file:///localhost", "https://user@localhost"]) {
    expect(isLocalDevOrigin(origin)).toBe(false);
  }
});
