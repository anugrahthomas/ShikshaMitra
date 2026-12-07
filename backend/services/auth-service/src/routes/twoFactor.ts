import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import * as store from "../store/userStore.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { strictLimiter } from "../middleware/rateLimit.js";
import {
  encryptSecret,
  newBackupCodes,
  newTotpSetup,
  verifyTotpCode,
} from "../services/twoFactor.js";

const router = Router();

const codeSchema = z.object({
  code: z.string().trim().min(6).max(20),
});

const disableSchema = z.object({
  password: z.string().min(1).optional(),
  code: z.string().trim().min(6).max(20).optional(),
});

/**
 * Start 2FA setup: returns the secret, the otpauth URL and a QR image.
 * The secret is stored encrypted right away, but 2FA stays OFF until
 * POST /2fa/verify proves the user scanned it.
 */
router.post("/2fa/setup", strictLimiter(), requireAuth, async (req, res, next) => {
  try {
    const user = await store.findById(req.user!.id);
    if (!user) {
      res.status(401).json({ error: "user not found" });
      return;
    }
    if (user.twoFactorEnabled) {
      res.status(400).json({ error: "two-factor authentication is already enabled" });
      return;
    }
    const setup = await newTotpSetup(user.email);
    await store.updateUser(user.id, { twoFactorSecret: encryptSecret(setup.secret) });
    res.json({ secret: setup.secret, otpauthUrl: setup.otpauthUrl, qrDataUrl: setup.qrDataUrl });
  } catch (err) {
    next(err);
  }
});

/** Confirm the setup with a code from the authenticator app. Returns the backup codes (shown once). */
router.post("/2fa/verify", strictLimiter(), requireAuth, async (req, res, next) => {
  try {
    const { code } = codeSchema.parse(req.body);
    const user = await store.findById(req.user!.id);
    if (user?.twoFactorEnabled) {
      res.status(400).json({ error: "two-factor authentication is already enabled" });
      return;
    }
    if (!user?.twoFactorSecret) {
      res.status(400).json({ error: "two-factor setup has not started" });
      return;
    }
    if (!verifyTotpCode(user.twoFactorSecret, code)) {
      res.status(401).json({ error: "invalid two-factor code" });
      return;
    }
    const { codes, hashes } = newBackupCodes();
    await store.updateUser(user.id, { twoFactorEnabled: true, twoFactorBackupCodes: hashes });
    res.json({ ok: true, backupCodes: codes });
  } catch (err) {
    next(err);
  }
});

/** Turn 2FA off. Proves identity with the password, or with a TOTP code for OAuth-only accounts. */
router.post("/2fa/disable", strictLimiter(), requireAuth, async (req, res, next) => {
  try {
    const { password, code } = disableSchema.parse(req.body);
    const user = await store.findById(req.user!.id);
    if (!user) {
      res.status(401).json({ error: "user not found" });
      return;
    }
    let proven = false;
    if (password && user.passwordHash) {
      proven = await bcrypt.compare(password, user.passwordHash);
    }
    // A wrong password falls through to the code check: reject only when
    // neither the password nor the code validates.
    if (!proven && code && user.twoFactorSecret) {
      proven = verifyTotpCode(user.twoFactorSecret, code);
    }
    if (!proven) {
      res.status(401).json({ error: "password or two-factor code required" });
      return;
    }
    await store.updateUser(user.id, {
      twoFactorEnabled: false,
      twoFactorSecret: null,
      twoFactorBackupCodes: [],
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
