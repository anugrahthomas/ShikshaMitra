import { describe, expect, test } from "vitest";
import {
  CHAT_FILE_MAX_BYTES,
  collectRoomFiles,
  extFromChatMime,
  isAllowedChatFileMime,
  isSafeChatFileId,
  isValidChatFileSize,
  sanitizeFileName,
} from "../src/signaling/validation.ts";

describe("chat file mime allowlist", () => {
  test("allows images, pdf, text, zip, audio, video and office docs", () => {
    for (const mime of [
      "image/jpeg",
      "image/png",
      "image/gif",
      "image/webp",
      "application/pdf",
      "text/plain",
      "text/csv",
      "application/zip",
      "audio/mpeg",
      "video/mp4",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ]) {
      expect(isAllowedChatFileMime(mime), mime).toBe(true);
    }
  });

  test("rejects executables, scripts and html by default", () => {
    for (const mime of [
      "application/x-msdownload",
      "application/x-executable",
      "text/html",
      "application/javascript",
      "text/javascript",
      "application/octet-stream",
      "",
    ]) {
      expect(isAllowedChatFileMime(mime), mime).toBe(false);
    }
    expect(isAllowedChatFileMime(undefined)).toBe(false);
    expect(isAllowedChatFileMime(42)).toBe(false);
  });
});

describe("chat file size", () => {
  test("1 byte through the 10 MB limit is valid", () => {
    expect(CHAT_FILE_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(isValidChatFileSize(1)).toBe(true);
    expect(isValidChatFileSize(CHAT_FILE_MAX_BYTES)).toBe(true);
  });

  test("zero, negative, over-limit and non-numbers are invalid", () => {
    expect(isValidChatFileSize(0)).toBe(false);
    expect(isValidChatFileSize(-1)).toBe(false);
    expect(isValidChatFileSize(CHAT_FILE_MAX_BYTES + 1)).toBe(false);
    expect(isValidChatFileSize("100")).toBe(false);
    expect(isValidChatFileSize(undefined)).toBe(false);
  });
});

describe("chat file extension from mime", () => {
  test("maps the allowlisted types", () => {
    expect(extFromChatMime("image/jpeg")).toBe("jpg");
    expect(extFromChatMime("image/png")).toBe("png");
    expect(extFromChatMime("application/pdf")).toBe("pdf");
    expect(extFromChatMime("text/plain")).toBe("txt");
    expect(extFromChatMime("application/zip")).toBe("zip");
    expect(extFromChatMime("audio/mpeg")).toBe("mp3");
    expect(extFromChatMime("video/mp4")).toBe("mp4");
    expect(
      extFromChatMime(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ),
    ).toBe("docx");
  });

  test("unknown types fall back to bin", () => {
    expect(extFromChatMime("application/x-msdownload")).toBe("bin");
    expect(extFromChatMime("")).toBe("bin");
  });
});

describe("chat file id safety", () => {
  test("accepts a uuid plus a short extension", () => {
    expect(isSafeChatFileId("123e4567-e89b-12d3-a456-426614174000.jpg")).toBe(true);
    expect(isSafeChatFileId("123e4567-e89b-12d3-a456-426614174000.pdf")).toBe(true);
  });

  test("rejects traversal, missing extensions and odd shapes", () => {
    expect(isSafeChatFileId("../etc/passwd")).toBe(false);
    expect(isSafeChatFileId("123e4567-e89b-12d3-a456-426614174000")).toBe(false);
    expect(isSafeChatFileId("123e4567-e89b-12d3-a456-426614174000.JPG")).toBe(false);
    expect(isSafeChatFileId("not-a-uuid.png")).toBe(false);
    expect(isSafeChatFileId("")).toBe(false);
    expect(isSafeChatFileId(undefined)).toBe(false);
  });
});

describe("sanitizeFileName", () => {
  test("strips path separators, quotes and control characters", () => {
    expect(sanitizeFileName("../secret.txt")).toBe("..secret.txt");
    expect(sanitizeFileName("a/b\\c.txt")).toBe("abc.txt");
    expect(sanitizeFileName('my "file".pdf')).toBe("my file.pdf");
    expect(sanitizeFileName("  notes.txt  ")).toBe("notes.txt");
  });

  test("caps the name at 100 characters", () => {
    expect(sanitizeFileName("a".repeat(150)).length).toBe(100);
  });
});

describe("collectRoomFiles", () => {
  function record(roomId: string, id: string) {
    return { roomId, id };
  }

  test("returns only the records of the given room", () => {
    const all = new Map([
      ["a1", record("room-1", "a1")],
      ["a2", record("room-1", "a2")],
      ["b1", record("room-2", "b1")],
    ]);
    const found = collectRoomFiles(all, "room-1");
    expect(found.map((r) => r.id).sort()).toEqual(["a1", "a2"]);
  });

  test("returns an empty list for a room with no files", () => {
    const all = new Map([["a1", record("room-1", "a1")]]);
    expect(collectRoomFiles(all, "room-9")).toEqual([]);
    expect(collectRoomFiles(new Map(), "room-1")).toEqual([]);
  });
});
