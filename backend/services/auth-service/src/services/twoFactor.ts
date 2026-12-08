import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import { config } from "../config.js";
import { logger } from "../logger.js";

/**
 * Two-factor auth (TOTP, RFC 6238) with single-use backup codes.
 *
 * The TOTP secret is AES-256-GCM encrypted before it is stored (key from
 * TOTP_ENCRYPTION_KEY when set, otherwise the legacy JWT_SECRET-derived
 * key), so a database read alone does not yield working codes.
 * otplib accepts a one-step clock window, so a code stays valid briefly
 * past its 30-second step.
 */

authenticator.options = { window: 1 };

const ISSUER = "Last";

function twoFactorKey(): Buffer {
  // Dedicated key when set; otherwise the legacy JWT_SECRET-derived key.
  if (config.totpEncryptionKey) {
    return createHash("sha256").update(config.totpEncryptionKey).digest();
  }
  return createHash("sha256").update(config.jwtSecret + ":2fa").digest();
}

// Warn once at startup when the legacy key is in use. TOTP_ENCRYPTION_KEY
// is non-rotatable without migration: changing it makes stored secrets
// undecryptable, so users must re-run 2FA setup.
if (!config.totpEncryptionKey) {
  logger.warn("TOTP_ENCRYPTION_KEY is not set - TOTP secrets use the legacy JWT_SECRET-derived key. Set TOTP_ENCRYPTION_KEY for a dedicated key.");
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", twoFactorKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
}

export function decryptSecret(stored: string): string {
  const buf = Buffer.from(stored, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ciphertext = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", twoFactorKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

/** Generate a fresh secret plus the otpauth URL and a QR data URL for it. */
export async function newTotpSetup(email: string): Promise<{
  secret: string;
  otpauthUrl: string;
  qrDataUrl: string;
}> {
  const secret = authenticator.generateSecret();
  const otpauthUrl = authenticator.keyuri(email, ISSUER, secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl);
  return { secret, otpauthUrl, qrDataUrl };
}

/** Check a 6-digit TOTP code against a stored (encrypted) secret. */
export function verifyTotpCode(storedSecret: string, code: string): boolean {
  const clean = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return false;
  try {
    const secret = decryptSecret(storedSecret);
    return authenticator.verify({ token: clean, secret });
  } catch {
    return false;
  }
}

/** Ten single-use backup codes ("xxxxx-xxxxx"); only their hashes are stored. */
export function newBackupCodes(): { codes: string[]; hashes: string[] } {
  const codes: string[] = [];
  for (let i = 0; i < 10; i++) {
    const bytes = randomBytes(5).toString("hex");
    codes.push(bytes.slice(0, 5) + "-" + bytes.slice(5));
  }
  return { codes, hashes: codes.map((c) => sha256Hex(normalizeBackupCode(c))) };
}

export function normalizeBackupCode(code: string): string {
  return code.replace(/[^a-z0-9]/gi, "").toLowerCase();
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Find and remove a matching backup-code hash; returns the remaining hashes. */
export function consumeBackupCode(hashes: string[], code: string): string[] | null {
  const target = sha256Hex(normalizeBackupCode(code));
  const index = hashes.indexOf(target);
  if (index === -1) return null;
  return [...hashes.slice(0, index), ...hashes.slice(index + 1)];
}
