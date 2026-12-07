import { afterEach, describe, expect, test, vi } from "vitest";
import {
  isScreenShareSupported,
  presenterLabel,
  screenShareErrorMessage,
} from "../src/call/screenShare.ts";

describe("screenShareErrorMessage", () => {
  test("a denied permission tells the user to try again and choose", () => {
    expect(screenShareErrorMessage({ name: "NotAllowedError" })).toBe(
      "Screen sharing was blocked or cancelled. Try again and choose what to share when the browser asks.",
    );
  });

  test("a security error gets the same blocked message", () => {
    expect(screenShareErrorMessage({ name: "SecurityError" })).toBe(
      "Screen sharing was blocked or cancelled. Try again and choose what to share when the browser asks.",
    );
  });

  test("no selected screen asks for a screen, window or tab", () => {
    expect(screenShareErrorMessage({ name: "NotFoundError" })).toBe(
      "No screen was selected. Try again and pick a screen, window or tab.",
    );
  });

  test("an aborted share says it was cancelled", () => {
    expect(screenShareErrorMessage({ name: "AbortError" })).toBe(
      "Screen sharing was cancelled. Try again when you are ready.",
    );
  });

  test("an unknown error falls back to a plain retry message", () => {
    expect(screenShareErrorMessage(new Error("boom"))).toBe(
      "Screen sharing failed to start. Try again.",
    );
  });

  test("a non-object failure falls back to a plain retry message", () => {
    expect(screenShareErrorMessage(null)).toBe("Screen sharing failed to start. Try again.");
    expect(screenShareErrorMessage("nope")).toBe("Screen sharing failed to start. Try again.");
  });
});

describe("isScreenShareSupported", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("false with no navigator (node test env)", () => {
    expect(isScreenShareSupported()).toBe(false);
  });

  test("true when getDisplayMedia exists", () => {
    vi.stubGlobal("navigator", {
      mediaDevices: { getDisplayMedia: () => Promise.resolve(null) },
    });
    expect(isScreenShareSupported()).toBe(true);
  });

  test("false when mediaDevices has no getDisplayMedia", () => {
    vi.stubGlobal("navigator", { mediaDevices: {} });
    expect(isScreenShareSupported()).toBe(false);
  });
});

describe("presenterLabel", () => {
  test("null when nobody is sharing", () => {
    expect(presenterLabel(false, [])).toBeNull();
  });

  test("this client presenting alone", () => {
    expect(presenterLabel(true, [])).toBe("You are presenting");
  });

  test("one peer presenting", () => {
    expect(presenterLabel(false, ["Ana"])).toBe("Ana is presenting");
  });

  test("two peers presenting", () => {
    expect(presenterLabel(false, ["Ana", "Bo"])).toBe("Ana and 1 more are presenting");
  });

  test("this client and one peer presenting", () => {
    expect(presenterLabel(true, ["Ana"])).toBe("You and Ana are presenting");
  });

  test("this client and two peers presenting", () => {
    expect(presenterLabel(true, ["Ana", "Bo"])).toBe("You and 2 others are presenting");
  });
});
