import { expect, test } from "vitest";
import { authenticator } from "otplib";

process.env.JWT_SECRET = "test-secret-that-is-long-enough-1234";

const {
  consumeBackupCode,
  decryptSecret,
  encryptSecret,
  newBackupCodes,
  verifyTotpCode,
} = await import("../src/services/twoFactor.js");

test("encrypt/decrypt round-trips the TOTP secret", () => {
  const encrypted = encryptSecret("JBSWY3DPEHPK3PXP");
  expect(encrypted).not.toBe("JBSWY3DPEHPK3PXP");
  expect(decryptSecret(encrypted)).toBe("JBSWY3DPEHPK3PXP");
});

test("a fresh TOTP code verifies, a wrong one does not", () => {
  const secret = authenticator.generateSecret();
  const stored = encryptSecret(secret);
  const code = authenticator.generate(secret);
  expect(verifyTotpCode(stored, code)).toBe(true);
  expect(verifyTotpCode(stored, "000000")).toBe(false);
  expect(verifyTotpCode(stored, "not-a-code")).toBe(false);
});

test("backup codes are single-use", () => {
  const { codes, hashes } = newBackupCodes();
  expect(codes).toHaveLength(10);
  expect(new Set(codes).size).toBe(10);
  const remaining = consumeBackupCode(hashes, codes[0]);
  expect(remaining).not.toBeNull();
  expect(remaining).toHaveLength(9);
  // The same code cannot be used twice.
  expect(consumeBackupCode(remaining!, codes[0])).toBeNull();
  expect(consumeBackupCode(remaining!, "zzzzz-zzzzz")).toBeNull();
});

test("backup codes are two groups of 5 hex chars", () => {
  const { codes, hashes } = newBackupCodes();
  for (const code of codes) {
    expect(code).toMatch(/^[0-9a-f]{5}-[0-9a-f]{5}$/);
    expect(code).toHaveLength(11);
  }
  // The normalizer strips the dash, so a code typed without it still works.
  const dashed = codes[0];
  const undashed = dashed.replace("-", "");
  expect(consumeBackupCode(hashes, undashed)).not.toBeNull();
});
