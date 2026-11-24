import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { config } from "../config.js";
import { logger } from "../logger.js";
import * as store from "../store/userStore.js";
import type { User } from "../store/userStore.js";
import { newOpaqueToken, sha256Hex, signAccessToken } from "../services/tokens.js";
import { issueRefreshToken, revokeRefreshToken } from "../services/session.js";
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
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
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
    const { name, email, password } = signupSchema.parse(req.body);
    const existing = await store.findByEmail(email);
    if (existing) {
      res.status(409).json({ error: "email already registered" });
      return;
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const token = newOpaqueToken();
    const user = await store.createUser({
      name,
      email,
      passwordHash,
      emailVerified: false,
      emailVerification: {
        tokenHash: sha256Hex(token),
        expiresAt: Date.now() + DAY_MS,
      },
      providers: {},
    });
    const refreshToken = await issueRefreshToken(user.id);
    setRefreshCookie(res, refreshToken);
    void sendTemplate(email, "verify-email", {
      name,
      link: `${config.frontendUrl}/verify-email?token=${token}`,
    });
    logger.info(`signup: ${email}`);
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
    if (!user.passwordHash) {
      res.status(401).json({ error: "use OAuth login for this account" });
      return;
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      res.status(401).json({ error: "invalid email or password" });
      return;
    }
    const refreshToken = await issueRefreshToken(user.id);
    setRefreshCookie(res, refreshToken);
    logger.info(`login: ${email}`);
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
    if (!found || found.entry.expiresAt < Date.now()) {
      clearRefreshCookie(res);
      res.status(401).json({ error: "invalid or expired refresh token" });
      return;
    }
    await revokeRefreshToken(sha256Hex(token));
    const nextToken = await issueRefreshToken(found.user.id);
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
