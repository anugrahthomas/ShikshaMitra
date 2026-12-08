import { expect, test } from "vitest";

// An unknown EMAIL_API_PROVIDER must fail at startup instead of silently
// mapping to "disabled" (no providers, every send failing at send time).
process.env.EMAIL_SERVICE_API_KEY = "test-key";
process.env.EMAIL_API_PROVIDER = "pigeon-post";

test("unknown EMAIL_API_PROVIDER throws at startup", async () => {
  await expect(import("../src/config.js")).rejects.toThrow(
    /unknown EMAIL_API_PROVIDER/,
  );
});
