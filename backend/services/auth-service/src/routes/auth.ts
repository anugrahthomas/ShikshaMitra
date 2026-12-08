import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { config } from "../config.js";
import { logger } from "../logger.js";
import * as store from "../store/userStore.js";
import type { User } from "../store/userStore.js";
import { newOpaqueToken, sha256Hex, signAccessToken, signTwoFactorToken, verifyTwoFactorToken } from "../services/tokens.js";
import {
  findRevokedRefreshToken,
  issueRefreshToken,
  revokeAllRefreshTokens,
  revokeRefreshToken,
  sessionMeta,
  touchRefreshToken,
} from "../services/session.js";
import { consumeBackupCode, verifyTotpCode } from "../services/twoFactor.js";
import { sendTemplate } from "../services/emailClient.js";
import { generalLimiter, strictLimiter } from "../middleware/rateLimit.js";
import { requireAuth } from "../middleware/requireAuth.js";
import {
  REFRESH_COOKIE,
  clearRefreshCookie,
  getCookie,
  setRefreshCookie,
} from "./cookies.js";

const router = Router();

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

// ---------------------------------------------------------------------------
// validation
// ---------------------------------------------------------------------------
const signupSchema = z.object({
  name: z.string().trim().min(1).max(40),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8),
  /** raw invitation token, when the user signed up from an invite link */
  invite: z.string().min(1).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

const login2faSchema = z.object({
  twoFactorToken: z.string().min(1),
  /** 6-digit TOTP code, or an 11-char backup code (xxxxx-xxxxx) */
  code: z.string().trim().min(6).max(20),
});

const emailOnlySchema = z.object({
  email: z.string().trim().toLowerCase().email(),
});

const resetPasswordSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8),
});

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
export function publicUser(u: User) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    emailVerified: u.emailVerified,
    avatarUrl: u.avatarUrl ?? null,
    phone: u.phone ?? null,
    phoneVerified: u.phoneVerified,
    role: u.role,
    isAdmin: u.isAdmin,
    status: u.status,
    twoFactorEnabled: u.twoFactorEnabled,
    providers: {
      google: !!u.providers.google,
      github: !!u.providers.github,
    },
    createdAt: u.createdAt,
  };
}

// ---------------------------------------------------------------------------
// routes
// ---------------------------------------------------------------------------

/** Register with email + password. Sends a verification email (fail-open). */
router.post("/signup", strictLimiter(), async (req, res, next) => {
  try {
    const { name, email, password, invite } = signupSchema.parse(req.body);
    const existing = await store.findByEmail(email);
    if (existing) {
      res.status(409).json({ error: "email already registered" });
      return;
    }
    // An invitation proves control of the inbox, so the account starts
    // verified and with the invited role; otherwise it is a plain signup.
    let invitedRole: "teacher" | "student" | null = null;
    let invitedVerified = false;
    let foundInvite: { id: string } | null = null;
    if (invite) {
      const found = await store.findInviteByTokenHash(sha256Hex(invite));
      if (!found || found.usedAt || found.expiresAt < Date.now() || found.email !== email) {
        res.status(400).json({ error: "invalid or expired invitation" });
        return;
      }
      invitedRole = found.role;
      invitedVerified = true;
      foundInvite = found;
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const token = newOpaqueToken();
    const user = await store.createUser({
      name,
      email,
      passwordHash,
      emailVerified: invitedVerified,
      emailVerification: invitedVerified
        ? null
        : {
            tokenHash: sha256Hex(token),
            expiresAt: Date.now() + DAY_MS,
          },
      providers: {},
      role: invitedRole ?? "student",
    });
    // Burn the invite only now that the account exists — a create failure
    // above must not waste it.
    if (foundInvite) {
      await store.markInviteUsed(foundInvite.id);
    }
    const refreshToken = await issueRefreshToken(user.id, sessionMeta(req));
    setRefreshCookie(res, refreshToken);
    if (!invitedVerified) {
      void sendTemplate(email, "verify-email", {
        name,
        link: `${config.frontendUrl}/verify-email?token=${token}`,
      });
    }
    logger.info(`signup: ${email}${invitedRole ? ` (invited as ${invitedRole})` : ""}`);
    res.status(201).json({ user: publicUser(user), accessToken: signAccessToken(user) });
  } catch (err) {
    next(err);
  }
});

/** Email + password login. Issues a rotated refresh cookie. */
router.post("/login", strictLimiter(), async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const user = await store.findByEmail(email);
    if (!user) {
      res.status(401).json({ error: "invalid email or password" });
      return;
    }
    if (user.status === "suspended") {
      res.status(403).json({ error: "account suspended" });
      return;
    }
    if (!user.passwordHash) {
      res.status(401).json({ error: "use OAuth login for this account" });
      return;
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      res.status(401).json({ error: "invalid email or password" });
      return;
    }
    // 2FA accounts stop here: the client asks for the code and completes
    // login at /login/2fa with the short-lived token below.
    if (user.twoFactorEnabled) {
      res.json({ twoFactorRequired: true, twoFactorToken: signTwoFactorToken(user.id) });
      return;
    }
    const refreshToken = await issueRefreshToken(user.id, sessionMeta(req));
    setRefreshCookie(res, refreshToken);
    logger.info(`login: ${email}`);
    res.json({ user: publicUser(user), accessToken: signAccessToken(user) });
  } catch (err) {
    next(err);
  }
});

/** Second step of login for 2FA accounts: TOTP code or a backup code. */
router.post("/login/2fa", strictLimiter(), async (req, res, next) => {
  try {
    const { twoFactorToken, code } = login2faSchema.parse(req.body);
    let userId: string;
    try {
      userId = verifyTwoFactorToken(twoFactorToken);
    } catch {
      res.status(401).json({ error: "invalid or expired two-factor token" });
      return;
    }
    const user = await store.findById(userId);
    if (!user || user.status === "suspended" || !user.twoFactorEnabled) {
      res.status(401).json({ error: "two-factor login not available" });
      return;
    }
    let verified = false;
    if (user.twoFactorSecret && verifyTotpCode(user.twoFactorSecret, code)) {
      verified = true;
    } else {
      // Backup codes are single-use: a match consumes the code.
      const remaining = consumeBackupCode(user.twoFactorBackupCodes, code);
      if (remaining) {
        await store.updateUser(user.id, { twoFactorBackupCodes: remaining });
        verified = true;
      }
    }
    if (!verified) {
      res.status(401).json({ error: "invalid two-factor code" });
      return;
    }
    const refreshToken = await issueRefreshToken(user.id, sessionMeta(req));
    setRefreshCookie(res, refreshToken);
    logger.info(`login (2fa): ${user.email}`);
    res.json({ user: publicUser(user), accessToken: signAccessToken(user) });
  } catch (err) {
    next(err);
  }
});

/** Log out: revoke the refresh token in the cookie and clear it. */
router.post("/logout", generalLimiter(), async (req, res, next) => {
  try {
    const token = getCookie(req, REFRESH_COOKIE);
    if (token) {
      await revokeRefreshToken(sha256Hex(token));
    }
    clearRefreshCookie(res);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/** Rotate the refresh cookie and return a fresh access token. */
router.post("/refresh", generalLimiter(), async (req, res, next) => {
  try {
    const token = getCookie(req, REFRESH_COOKIE);
    if (!token) {
      res.status(401).json({ error: "missing refresh token" });
      return;
    }
    const found = await store.findByRefreshToken(sha256Hex(token));
    if (!found) {
      // A revoked (already rotated) token presented again means it was
      // stolen or replayed: revoke the whole token family at once.
      const revoked = await findRevokedRefreshToken(sha256Hex(token));
      if (revoked) {
        await revokeAllRefreshTokens(revoked.userId);
        logger.warn("refresh token reuse detected - revoked all sessions for user " + revoked.userId);
      }
      clearRefreshCookie(res);
      res.status(401).json({ error: "invalid or expired refresh token" });
      return;
    }
    if (found.entry.expiresAt < Date.now()) {
      clearRefreshCookie(res);
      res.status(401).json({ error: "invalid or expired refresh token" });
      return;
    }
    if (found.user.status === "suspended") {
      await revokeRefreshToken(sha256Hex(token));
      clearRefreshCookie(res);
      res.status(403).json({ error: "account suspended" });
      return;
    }
    await revokeRefreshToken(sha256Hex(token));
    const nextToken = await issueRefreshToken(found.user.id, sessionMeta(req));
    await touchRefreshToken(sha256Hex(nextToken));
    setRefreshCookie(res, nextToken);
    res.json({ accessToken: signAccessToken(found.user) });
  } catch (err) {
    next(err);
  }
});

/** Current user from the Bearer access token. */
router.get("/me", generalLimiter(), requireAuth, async (req, res, next) => {
  try {
    const user = await store.findById(req.user!.id);
    if (!user) {
      res.status(401).json({ error: "user not found" });
      return;
    }
    res.json({ user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

/** Verify email via the link token. */
router.get("/verify-email", generalLimiter(), async (req, res, next) => {
  try {
    const token = typeof req.query.token === "string" ? req.query.token : "";
    if (!token) {
      res.status(400).json({ error: "invalid or expired token" });
      return;
    }
    const user = await store.findByVerificationToken(sha256Hex(token));
    if (!user?.emailVerification || user.emailVerification.expiresAt < Date.now()) {
      res.status(400).json({ error: "invalid or expired token" });
      return;
    }
    await store.updateUser(user.id, { emailVerified: true, emailVerification: null });
    void sendTemplate(user.email, "welcome", { name: user.name });
    logger.info(`email verified: ${user.email}`);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/**
 * Re-send the verification email. Always 200 — never reveals whether the
 * address is registered.
 */
router.post("/resend-verification", strictLimiter(), async (req, res, next) => {
  try {
    const { email } = emailOnlySchema.parse(req.body);
    const user = await store.findByEmail(email);
    if (user && !user.emailVerified) {
      const token = newOpaqueToken();
      await store.updateUser(user.id, {
        emailVerification: { tokenHash: sha256Hex(token), expiresAt: Date.now() + DAY_MS },
      });
      void sendTemplate(email, "verify-email", {
        name: user.name,
        link: `${config.frontendUrl}/verify-email?token=${token}`,
      });
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/**
 * Start password reset. Always 200 — never reveals whether the address is
 * registered (and only for password accounts).
 */
router.post("/forgot-password", strictLimiter(), async (req, res, next) => {
  try {
    const { email } = emailOnlySchema.parse(req.body);
    const user = await store.findByEmail(email);
    if (user?.passwordHash) {
      const token = newOpaqueToken();
      await store.updateUser(user.id, {
        passwordReset: { tokenHash: sha256Hex(token), expiresAt: Date.now() + HOUR_MS },
      });
      void sendTemplate(email, "password-reset", {
        name: user.name,
        link: `${config.frontendUrl}/reset-password?token=${token}`,
      });
      logger.info(`password reset requested: ${email}`);
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/** Complete password reset; revokes all sessions. */
router.post("/reset-password", generalLimiter(), async (req, res, next) => {
  try {
    const { token, password } = resetPasswordSchema.parse(req.body);
    const user = await store.findByPasswordResetToken(sha256Hex(token));
    if (!user?.passwordReset || user.passwordReset.expiresAt < Date.now()) {
      res.status(400).json({ error: "invalid or expired token" });
      return;
    }
    const passwordHash = await bcrypt.hash(password, 10);
    await store.updateUser(user.id, {
      passwordHash,
      passwordReset: null,
      refreshTokens: [],
    });
    clearRefreshCookie(res);
    void sendTemplate(user.email, "password-changed", { name: user.name });
    logger.info(`password reset: ${user.email}`);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get("/health", generalLimiter(), (_req, res) => {
  res.json({ ok: true, service: "auth-service" });
});

export default router;
