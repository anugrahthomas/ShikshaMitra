import { describe, expect, test } from "vitest";
import {
  CHAT_FILE_MAX_BYTES,
  collectRoomFiles,
  extFromChatMime,
  isAllowedChatFileMime,
  isChatFileContentMatching,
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

describe("legacy Office formats", () => {
  test("xls and ppt are allowlisted and map to their extensions", () => {
    expect(isAllowedChatFileMime("application/vnd.ms-excel")).toBe(true);
    expect(isAllowedChatFileMime("application/vnd.ms-powerpoint")).toBe(true);
    expect(extFromChatMime("application/vnd.ms-excel")).toBe("xls");
    expect(extFromChatMime("application/vnd.ms-powerpoint")).toBe("ppt");
  });
});

describe("isChatFileContentMatching (magic-byte sniff)", () => {
  const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);
  const PK = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
  function zipWith(marker: string): Buffer {
    return Buffer.concat([PK, Buffer.from("junk" + marker + "more", "utf-8")]);
  }

  test("accepts genuine files for every allowlisted MIME", () => {
    const genuine: [Buffer, string][] = [
      [Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"],
      [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/png"],
      [Buffer.from("GIF89a", "ascii"), "image/gif"],
      [Buffer.from("GIF87a", "ascii"), "image/gif"],
      [Buffer.concat([Buffer.from("RIFF", "ascii"), Buffer.from([0x10, 0, 0, 0]), Buffer.from("WEBP", "ascii")]), "image/webp"],
      [Buffer.from("%PDF-1.7", "ascii"), "application/pdf"],
      [Buffer.from("hello world\n", "utf-8"), "text/plain"],
      [Buffer.from("a,b,c\n1,2,3\n", "utf-8"), "text/csv"],
      [PK, "application/zip"],
      [Buffer.from([0x49, 0x44, 0x33, 0x04]), "audio/mpeg"],
      [Buffer.from([0xff, 0xfb, 0x90, 0x00]), "audio/mpeg"],
      [Buffer.concat([Buffer.from("RIFF", "ascii"), Buffer.from([0x10, 0, 0, 0]), Buffer.from("WAVE", "ascii")]), "audio/wav"],
      [Buffer.from("OggS", "ascii"), "audio/ogg"],
      [Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01]), "audio/webm"],
      [Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01]), "video/webm"],
      [Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom", "ascii")]), "video/mp4"],
      [OLE, "application/msword"],
      [OLE, "application/vnd.ms-excel"],
      [OLE, "application/vnd.ms-powerpoint"],
      [zipWith("word/document.xml"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
      [zipWith("xl/workbook.xml"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
      [zipWith("ppt/presentation.xml"), "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    ];
    for (const [bytes, mime] of genuine) {
      expect(isChatFileContentMatching(bytes, mime), mime).toBe(true);
    }
  });

  test("rejects a renamed binary for every image/document MIME", () => {
    const exe = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
    for (const mime of [
      "image/jpeg",
      "image/png",
      "image/gif",
      "image/webp",
      "application/pdf",
      "application/zip",
      "audio/mpeg",
      "video/mp4",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ]) {
      expect(isChatFileContentMatching(exe, mime), mime).toBe(false);
    }
    // A PNG renamed to .jpg, and a zip without the Office marker
    // claimed as a docx, must both fail.
    expect(
      isChatFileContentMatching(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "image/jpeg"),
    ).toBe(false);
    expect(
      isChatFileContentMatching(PK, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    ).toBe(false);
    expect(isChatFileContentMatching(zipWith("word/document.xml"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).toBe(false);
  });

  test("text types reject binary bytes, and empty or unknown inputs fail", () => {
    expect(isChatFileContentMatching(Buffer.from([0x00, 0x01, 0x02]), "text/plain")).toBe(false);
    expect(isChatFileContentMatching(Buffer.from([0xff, 0xfe, 0xfd]), "text/csv")).toBe(false);
    expect(isChatFileContentMatching(Buffer.alloc(0), "image/png")).toBe(false);
    expect(isChatFileContentMatching("not a buffer", "image/png")).toBe(false);
    expect(isChatFileContentMatching(Buffer.from([0x89, 0x50]), "application/x-msdownload")).toBe(false);
  });
});
