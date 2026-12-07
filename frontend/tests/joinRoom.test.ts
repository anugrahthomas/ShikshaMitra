import { describe, expect, test } from "vitest";
import { classReturnPath, entryInputKinds, parseJoinTarget, PRIVATE_ENTRY } from "../src/call/joinRoom.ts";

const origin = "https://school.example";

describe("room entry targets", () => {
  test("normalizes short typed codes and preserves the exact code in a room URL", () => {
    expect(parseJoinTarget(" abc123 ", origin)).toEqual({ kind: "room", code: "ABC123" });
    expect(parseJoinTarget(`${origin}/room/abc123`, origin)).toEqual({ kind: "room", code: "abc123" });
  });

  test("keeps the case of meeting IDs and distinguishes link and lookup", () => {
    expect(parseJoinTarget("Ab3dEf7hJk", origin)).toEqual({ kind: "lookup", code: "Ab3dEf7hJk" });
    expect(parseJoinTarget("/room/Ab3dEf7hJk", origin)).toEqual({ kind: "lookup", code: "Ab3dEf7hJk" });
    expect(parseJoinTarget(`${origin}/m/Ab3dEf7hJk?source=email`, origin)).toEqual({ kind: "class", code: "Ab3dEf7hJk" });
  });

  test.each(["   ", "https://other.example/m/Ab3dEf7hJk", "/m/short", "/room/%FF", "/room/%0D", "/login", "javascript:alert(1)"])("rejects invalid or unrelated targets (%s)", (input) => {
    expect(parseJoinTarget(input, origin)).toBeNull();
  });

  test("accepts only class IDs for login return paths", () => {
    expect(classReturnPath("Ab3dEf7hJk")).toBe("/m/Ab3dEf7hJk");
    expect(classReturnPath("https://other.example")).toBeNull();
  });
});

test("starts only the selected inputs, with legacy behavior for existing callers", () => {
  expect(entryInputKinds(PRIVATE_ENTRY)).toEqual([]);
  expect(entryInputKinds({ micOn: false, camOn: true })).toEqual(["video"]);
  expect(entryInputKinds({ micOn: true, camOn: false })).toEqual(["audio"]);
  expect(entryInputKinds()).toEqual(["audio", "video"]);
});
