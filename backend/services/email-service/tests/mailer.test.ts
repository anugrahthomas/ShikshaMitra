import { expect, test } from "vitest";

// The email config throws unless EMAIL_SERVICE_API_KEY is set.
// Set a test-only key before the module (and its config) loads.
process.env.EMAIL_SERVICE_API_KEY = "test-key";

const { providerStatus, sendMail } = await import("../src/mailer.js");

test("sendMail throws when no providers are configured", async () => {
  // initMailer() is never called here, so the provider list stays empty.
  await expect(
    sendMail({ to: "ana@example.com", subject: "Hi" }),
  ).rejects.toThrow(/no email providers configured/);
});

test("providerStatus reports nothing configured", () => {
  expect(providerStatus()).toEqual({
    smtpPrimary: false,
    smtpFallback: false,
    api: null,
  });
});
