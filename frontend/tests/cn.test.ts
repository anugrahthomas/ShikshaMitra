import { expect, test } from "vitest";
import { cn } from "../src/lib/cn.ts";

test("cn joins truthy parts with spaces", () => {
  expect(cn("a", "b", "c")).toBe("a b c");
});

test("cn drops false, null and undefined", () => {
  expect(cn("a", false, null, undefined, "b")).toBe("a b");
});

test("cn returns an empty string for no parts", () => {
  expect(cn()).toBe("");
});
