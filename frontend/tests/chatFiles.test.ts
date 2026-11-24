import { describe, expect, test } from "vitest";
import {
  CHAT_FILE_MAX_BYTES,
  chatFileHref,
  chatFilesUploadUrl,
  checkChatFile,
  formatFileSize,
  isPreviewableImage,
} from "../src/call/chatFiles.ts";

describe("formatFileSize", () => {
  test("bytes stay as bytes", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1023)).toBe("1023 B");
  });

  test("scales through KB, MB and GB with one decimal", () => {
    expect(formatFileSize(1024)).toBe("1.0 KB");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(1024 * 1024)).toBe("1.0 MB");
    expect(formatFileSize(10 * 1024 * 1024)).toBe("10.0 MB");
    expect(formatFileSize(1024 * 1024 * 1024)).toBe("1.0 GB");
  });
});

describe("isPreviewableImage", () => {
  test("only the image types preview inline", () => {
    expect(isPreviewableImage("image/jpeg")).toBe(true);
    expect(isPreviewableImage("image/png")).toBe(true);
    expect(isPreviewableImage("image/gif")).toBe(true);
    expect(isPreviewableImage("image/webp")).toBe(true);
    expect(isPreviewableImage("application/pdf")).toBe(false);
    expect(isPreviewableImage("video/mp4")).toBe(false);
    expect(isPreviewableImage("")).toBe(false);
  });
});

describe("checkChatFile", () => {
  test("the 10 MB limit matches the server", () => {
    expect(CHAT_FILE_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(checkChatFile({ size: 1024, type: "image/png" })).toBeNull();
    expect(checkChatFile({ size: CHAT_FILE_MAX_BYTES, type: "application/pdf" })).toBeNull();
  });

  test("empty, over-limit and disallowed files are rejected with a reason", () => {
    expect(checkChatFile({ size: 0, type: "image/png" })).toBe("that file is empty");
    expect(checkChatFile({ size: CHAT_FILE_MAX_BYTES + 1, type: "image/png" })).toBe(
      "file must be at most 10 MB",
    );
    expect(checkChatFile({ size: 1024, type: "application/x-msdownload" })).toBe(
      "that file type is not allowed",
    );
    expect(checkChatFile({ size: 1024, type: "text/html" })).toBe(
      "that file type is not allowed",
    );
  });
});

describe("chat file urls", () => {
  test("upload url ends at the gateway chat-files path", () => {
    expect(chatFilesUploadUrl().endsWith("/api/media/chat-files")).toBe(true);
  });

  test("attachment href prefixes the media base url", () => {
    expect(chatFileHref("/api/media/chat-files/abc.png").endsWith("/api/media/chat-files/abc.png")).toBe(
      true,
    );
  });
});
