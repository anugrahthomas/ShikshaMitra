import { describe, expect, test } from "vitest";
import reducer, {
  recordingStarted,
  recordingStopped,
} from "../src/store/callSlice.ts";
import {
  recordingDownloadHref,
  recordingsListUrl,
} from "../src/call/recordings.ts";

describe("recordingsListUrl / recordingDownloadHref", () => {
  test("builds the gateway recordings URLs from the media base URL", () => {
    expect(recordingsListUrl("Abc123")).toContain("/api/media/recordings/Abc123");
    expect(
      recordingDownloadHref("/api/media/recordings/Abc123/some-id"),
    ).toContain("/api/media/recordings/Abc123/some-id");
  });

  test("encodes a hostile room id instead of letting it escape the path", () => {
    expect(recordingsListUrl("a/b")).toContain("/api/media/recordings/a%2Fb");
    expect(recordingsListUrl("a/b")).not.toContain("recordings/a/b");
  });
});

describe("callSlice recording state", () => {
  test("starts not recording", () => {
    const state = reducer(undefined, { type: "@@init" });
    expect(state.isRecording).toBe(false);
    expect(state.recordingStartedAt).toBeNull();
  });

  test("recordingStarted sets the badge state, recordingStopped clears it", () => {
    const initial = reducer(undefined, { type: "@@init" });
    const started = reducer(
      initial,
      recordingStarted({ startedAt: 1700000000000, startedBy: "Ana" }),
    );
    expect(started.isRecording).toBe(true);
    expect(started.recordingStartedAt).toBe(1700000000000);
    expect(started.recordingStartedBy).toBe("Ana");
    const stopped = reducer(started, recordingStopped());
    expect(stopped.isRecording).toBe(false);
    expect(stopped.recordingStartedAt).toBeNull();
    expect(stopped.recordingStartedBy).toBeNull();
  });
});
