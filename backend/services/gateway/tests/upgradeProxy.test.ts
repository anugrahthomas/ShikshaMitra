import { expect, test } from "vitest";
import { isSocketIoUpgradePath } from "../src/proxy/upgradeProxy.js";

test("accepts socket.io upgrade paths", () => {
  expect(isSocketIoUpgradePath("/socket.io/?EIO=4&transport=websocket")).toBe(true);
  expect(isSocketIoUpgradePath("/socket.io/")).toBe(true);
});

test("rejects every other upgrade path", () => {
  expect(isSocketIoUpgradePath("/api/media")).toBe(false);
  expect(isSocketIoUpgradePath("/")).toBe(false);
  expect(isSocketIoUpgradePath("/socket.io")).toBe(false);
  expect(isSocketIoUpgradePath("/socket.io.evil/")).toBe(false);
  expect(isSocketIoUpgradePath(undefined)).toBe(false);
});
