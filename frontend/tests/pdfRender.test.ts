import { beforeEach, describe, expect, test, vi } from "vitest";

// The real pdf.js build never loads in this test: getDocument is the
// exact call under test, and the worker import is only an asset URL.
vi.mock("pdfjs-dist", () => ({
  getDocument: vi.fn(),
  GlobalWorkerOptions: { workerSrc: "" },
}));

import { getDocument } from "pdfjs-dist";
import { getPdfPageCount, pdfDocumentParams } from "../src/call/pdfRender.ts";

const mockedGetDocument = vi.mocked(getDocument);

function fakeLoadingTask(doc: { numPages: number }): ReturnType<typeof getDocument> {
  return {
    promise: Promise.resolve(doc),
  } as unknown as ReturnType<typeof getDocument>;
}

beforeEach(() => {
  mockedGetDocument.mockClear();
});

describe("pdfDocumentParams", () => {
  test("returns the object form getDocument requires", () => {
    expect(pdfDocumentParams("https://localhost:3000/api/media/board-files/abc.pdf")).toEqual({
      url: "https://localhost:3000/api/media/board-files/abc.pdf",
    });
  });

  test("an empty or blank URL throws a clear error instead of the pdf.js error", () => {
    expect(() => pdfDocumentParams("")).toThrow("no PDF file URL to load");
    expect(() => pdfDocumentParams("   ")).toThrow("no PDF file URL to load");
    expect(() => pdfDocumentParams(undefined as unknown as string)).toThrow("no PDF file URL to load");
  });
});

describe("getPdfPageCount", () => {
  test("calls getDocument with the params object, not a bare string", async () => {
    mockedGetDocument.mockReturnValue(fakeLoadingTask({ numPages: 7 }));
    await expect(
      getPdfPageCount("https://localhost:3000/api/media/board-files/abc.pdf?roomId=r1&socketId=s1"),
    ).resolves.toBe(7);
    expect(mockedGetDocument).toHaveBeenCalledTimes(1);
    expect(mockedGetDocument).toHaveBeenCalledWith({
      url: "https://localhost:3000/api/media/board-files/abc.pdf?roomId=r1&socketId=s1",
    });
  });

  test("a failed load rejects with the pdf.js reason", async () => {
    mockedGetDocument.mockReturnValue({
      promise: Promise.reject(new Error("fetch failed")),
    } as unknown as ReturnType<typeof getDocument>);
    await expect(
      getPdfPageCount("https://localhost:3000/api/media/board-files/missing.pdf"),
    ).rejects.toThrow("fetch failed");
  });
});
