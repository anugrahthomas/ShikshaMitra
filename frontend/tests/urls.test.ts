import { afterEach, describe, expect, test, vi } from "vitest";

// Vitest loads the real frontend/.env, so VITE_* are set in every test
// run. The https fallbacks only apply with the vars unset, so each test
// unsets its var and re-imports the module fresh (authApi reads its URL
// at import time, so a static import would capture the .env value).
describe("URL fallbacks are https", () => {
  afterEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
  });

  test("API_URL falls back to https://localhost:3000", async () => {
    vi.stubEnv("VITE_API_URL", undefined);
    const { API_URL } = await import("../src/store/authApi.ts");
    expect(API_URL).toBe("https://localhost:3000");
  });

  test("media base URL falls back to https://localhost:4001", async () => {
    vi.stubEnv("VITE_MEDIA_URL", undefined);
    const { mediaBaseUrl, chatFilesUploadUrl } = await import("../src/call/chatFiles.ts");
    expect(mediaBaseUrl()).toBe("https://localhost:4001");
    expect(chatFilesUploadUrl()).toBe("https://localhost:4001/api/media/chat-files");
  });
});
