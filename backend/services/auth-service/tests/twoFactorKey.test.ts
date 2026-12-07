import { expect, test } from "vitest";
import { authenticator } from "otplib";

// Dedicated TOTP key path: set TOTP_ENCRYPTION_KEY before the service (and
// its config) loads. dotenv will not override a variable already set, and
// each test file runs in its own worker, so the legacy-path tests in
// twoFactor.test.ts are unaffected.
process.env.JWT_SECRET = "test-secret-that-is-long-enough-1234";
process.env.TOTP_ENCRYPTION_KEY = "test-dedicated-totp-key-that-is-long-enough";

const { decryptSecret, encryptSecret, verifyTotpCode } = await import(
  "../src/services/twoFactor.js"
);

test("encrypt/decrypt round-trips under the dedicated TOTP key", () => {
  const encrypted = encryptSecret("JBSWY3DPEHPK3PXP");
  expect(encrypted).not.toBe("JBSWY3DPEHPK3PXP");
  expect(decryptSecret(encrypted)).toBe("JBSWY3DPEHPK3PXP");
});

test("a fresh TOTP code verifies under the dedicated key", () => {
  const secret = authenticator.generateSecret();
  const stored = encryptSecret(secret);
  const code = authenticator.generate(secret);
  expect(verifyTotpCode(stored, code)).toBe(true);
  expect(verifyTotpCode(stored, "000000")).toBe(false);
});
