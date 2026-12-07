import { describe, expect, test } from "vitest";
import {
  buildFfmpegArgs,
  buildRecordingSdp,
  isFfmpegAvailable,
} from "../src/mediasoup/recording.ts";
import {
  buildRecordingFileName,
  canStartRecording,
  isSafeRecordingFileName,
  isSafeRecordingId,
  sanitizeRecordingRoomId,
} from "../src/signaling/validation.ts";
import {
  cloudRecordingProvider,
  cloudUploadKey,
} from "../src/signaling/cloudRecording.ts";

describe("sanitizeRecordingRoomId", () => {
  test("keeps letters, digits, dash and underscore", () => {
    expect(sanitizeRecordingRoomId("Abc-123_x")).toBe("Abc-123_x");
  });

  test("strips path separators and other unsafe characters", () => {
    expect(sanitizeRecordingRoomId("../etc/passwd")).toBe("etcpasswd");
    expect(sanitizeRecordingRoomId("room id!")).toBe("roomid");
  });

  test("falls back to room for an empty result", () => {
    expect(sanitizeRecordingRoomId("///")).toBe("room");
    expect(sanitizeRecordingRoomId("")).toBe("room");
  });

  test("caps at 40 characters", () => {
    expect(sanitizeRecordingRoomId("a".repeat(50)).length).toBe(40);
  });
});

describe("buildRecordingFileName", () => {
  test("is room id plus a timestamp, never user input", () => {
    const name = buildRecordingFileName("Abc123", Date.parse("2026-11-24T21:00:00.000Z"));
    expect(name).toBe("Abc123-2026-11-24T21-00-00-000Z.mp4");
  });

  test("sanitizes a hostile room id", () => {
    const name = buildRecordingFileName("../../x", 0);
    expect(name.startsWith("x-")).toBe(true);
    expect(name.endsWith(".mp4")).toBe(true);
    expect(name.includes("/")).toBe(false);
    expect(name.includes("..")).toBe(false);
  });
});

describe("isSafeRecordingId / isSafeRecordingFileName", () => {
  test("accepts UUID record ids", () => {
    expect(isSafeRecordingId("123e4567-e89b-12d3-a456-426614174000")).toBe(true);
    expect(isSafeRecordingId("not-a-uuid")).toBe(false);
    expect(isSafeRecordingId("../../etc/passwd")).toBe(false);
    expect(isSafeRecordingId(42)).toBe(false);
  });

  test("accepts server-built mp4 names only", () => {
    expect(isSafeRecordingFileName("Abc123-2026-11-24T21-00-00-000Z.mp4")).toBe(true);
    expect(isSafeRecordingFileName("evil.mp4.exe")).toBe(false);
    expect(isSafeRecordingFileName("../x.mp4")).toBe(false);
    expect(isSafeRecordingFileName("x.mov")).toBe(false);
  });
});

describe("canStartRecording", () => {
  test("host only", () => {
    expect(canStartRecording("host")).toBe(true);
    expect(canStartRecording("co-host")).toBe(false);
    expect(canStartRecording("teacher")).toBe(false);
    expect(canStartRecording("student")).toBe(false);
  });
});

describe("buildRecordingSdp", () => {
  test("describes one audio and one video stream for ffmpeg", () => {
    const sdp = buildRecordingSdp([
      {
        kind: "audio",
        port: 52000,
        payloadType: 111,
        mimeType: "audio/opus",
        clockRate: 48000,
        channels: 2,
        parameters: { minptime: 10, useinbandfec: 1 },
        rtcpFeedback: [],
        ssrc: 1111,
      },
      {
        kind: "video",
        port: 52002,
        payloadType: 96,
        mimeType: "video/VP8",
        clockRate: 90000,
        parameters: {},
        rtcpFeedback: [{ type: "nack" }],
        ssrc: 2222,
      },
    ]);
    expect(sdp).toContain("m=audio 52000 RTP/AVP 111");
    expect(sdp).toContain("a=rtpmap:111 opus/48000/2");
    expect(sdp).toContain("a=fmtp:111 minptime=10;useinbandfec=1");
    expect(sdp).toContain("a=ssrc:1111 cname:recording");
    expect(sdp).toContain("m=video 52002 RTP/AVP 96");
    expect(sdp).toContain("a=rtpmap:96 VP8/90000");
    expect(sdp).toContain("a=rtcp-fb:96 nack");
    expect(sdp).toContain("a=ssrc:2222 cname:recording");
  });
});

describe("buildFfmpegArgs", () => {
  test("one video plus one audio maps both streams", () => {
    const args = buildFfmpegArgs("rec.sdp", "out.mp4", { hasVideo: true, audioCount: 1 });
    expect(args).toContain("-i");
    expect(args).toContain("rec.sdp");
    expect(args).toContain("0:v:0");
    expect(args).toContain("0:a:0");
    expect(args).toContain("libx264");
    expect(args).toContain("aac");
    expect(args.at(-1)).toBe("out.mp4");
  });

  test("several audio streams are mixed with amix", () => {
    const args = buildFfmpegArgs("rec.sdp", "out.mp4", { hasVideo: true, audioCount: 3 });
    expect(args).toContain("-filter_complex");
    const filter = args[args.indexOf("-filter_complex") + 1];
    expect(filter).toContain("[0:a:0][0:a:1][0:a:2]amix=inputs=3");
    expect(args).toContain("[aout]");
  });

  test("audio-only recording has no video codec", () => {
    const args = buildFfmpegArgs("rec.sdp", "out.mp4", { hasVideo: false, audioCount: 1 });
    expect(args).not.toContain("libx264");
    expect(args).toContain("aac");
  });

  test("throws when there is nothing to record", () => {
    expect(function () {
      buildFfmpegArgs("rec.sdp", "out.mp4", { hasVideo: false, audioCount: 0 });
    }).toThrow("nothing to record");
  });
});

describe("isFfmpegAvailable", () => {
  test("returns a boolean and is stable across calls", () => {
    const first = isFfmpegAvailable();
    expect(typeof first).toBe("boolean");
    expect(isFfmpegAvailable()).toBe(first);
  });
});

describe("cloudUploadKey", () => {
  test("nests the file under recordings/<room>/", () => {
    expect(cloudUploadKey("Abc123", "Abc123-2026-11-24T21-00-00-000Z.mp4")).toBe(
      "recordings/Abc123/Abc123-2026-11-24T21-00-00-000Z.mp4",
    );
  });
});

describe("cloudRecordingProvider", () => {
  test("unknown provider falls back to local", () => {
    const provider = cloudRecordingProvider({ provider: "whatever" });
    expect(provider.name).toBe("local");
    expect(provider.isConfigured()).toBe(true);
  });

  test("local provider upload is a no-op reporting the local path", async () => {
    const provider = cloudRecordingProvider({ provider: "local" });
    const result = await provider.upload("/tmp/out.mp4", "recordings/r/out.mp4");
    expect(result.location).toBe("local:/tmp/out.mp4");
  });

  test("s3 without creds reports unconfigured and refuses to upload", async () => {
    const provider = cloudRecordingProvider({ provider: "s3" });
    expect(provider.name).toBe("s3");
    expect(provider.isConfigured()).toBe(false);
    await expect(provider.upload("/tmp/out.mp4", "recordings/r/out.mp4")).rejects.toThrow(
      "not configured",
    );
  });

  test("s3 with partial creds is still unconfigured", () => {
    const provider = cloudRecordingProvider({
      provider: "s3",
      s3Endpoint: "https://s3.example.test",
      s3Bucket: "bucket",
      s3Region: "us-east-1",
    });
    expect(provider.isConfigured()).toBe(false);
  });
});
