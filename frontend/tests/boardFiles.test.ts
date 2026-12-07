import { describe, expect, test } from "vitest";
import {
  BOARD_FILE_MAX_BYTES,
  boardFileHref,
  boardFilesUploadUrl,
  checkBoardFile,
  isBoardImage,
  isBoardPdf,
} from "../src/call/boardFiles.ts";

describe("isBoardImage", () => {
  test("only the image types are board images", () => {
    expect(isBoardImage("image/jpeg")).toBe(true);
    expect(isBoardImage("image/png")).toBe(true);
    expect(isBoardImage("image/gif")).toBe(true);
    expect(isBoardImage("image/webp")).toBe(true);
    expect(isBoardImage("application/pdf")).toBe(false);
    expect(isBoardImage("video/mp4")).toBe(false);
    expect(isBoardImage("")).toBe(false);
  });
});

describe("isBoardPdf", () => {
  test("only PDFs are board PDFs", () => {
    expect(isBoardPdf("application/pdf")).toBe(true);
    expect(isBoardPdf("image/png")).toBe(false);
    expect(isBoardPdf("")).toBe(false);
  });
});

describe("checkBoardFile", () => {
  test("the 10 MB limit matches the server", () => {
    expect(BOARD_FILE_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(checkBoardFile({ size: 1024, type: "image/png" })).toBeNull();
    expect(checkBoardFile({ size: BOARD_FILE_MAX_BYTES, type: "application/pdf" })).toBeNull();
    expect(checkBoardFile({ size: 1024, type: "image/webp" })).toBeNull();
  });

  test("empty, over-limit and disallowed files are rejected with a reason", () => {
    expect(checkBoardFile({ size: 0, type: "image/png" })).toBe("that file is empty");
    expect(checkBoardFile({ size: BOARD_FILE_MAX_BYTES + 1, type: "image/png" })).toBe(
      "file must be at most 10 MB",
    );
    expect(checkBoardFile({ size: 1024, type: "text/plain" })).toBe(
      "that file type is not allowed",
    );
    expect(checkBoardFile({ size: 1024, type: "video/mp4" })).toBe(
      "that file type is not allowed",
    );
    expect(checkBoardFile({ size: 1024, type: "application/zip" })).toBe(
      "that file type is not allowed",
    );
  });
});

describe("board file urls", () => {
  test("upload url ends at the gateway board-files path", () => {
    expect(boardFilesUploadUrl().endsWith("/api/media/board-files")).toBe(true);
  });

  test("attachment href prefixes the media base url", () => {
    expect(boardFileHref("/api/media/board-files/abc.png").endsWith("/api/media/board-files/abc.png")).toBe(
      true,
    );
  });

  test("href with proof carries the roomId and socketId the download route requires", () => {
    expect(
      boardFileHref("/api/media/board-files/abc.png", { roomId: "room1", socketId: "s1" }).endsWith(
        "/api/media/board-files/abc.png?roomId=room1&socketId=s1",
      ),
    ).toBe(true);
  });

  test("href without proof has no query string", () => {
    expect(boardFileHref("/api/media/board-files/abc.png")).not.toContain("?");
  });

  test("proof values are URL-encoded", () => {
    const href = boardFileHref("/api/media/board-files/abc.png", {
      roomId: "room 1",
      socketId: "s/1",
    });
    expect(
      href.endsWith("/api/media/board-files/abc.png?roomId=room%201&socketId=s%2F1"),
    ).toBe(true);
  });
});
