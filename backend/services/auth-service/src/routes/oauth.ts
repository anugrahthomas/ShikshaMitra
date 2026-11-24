import { Router } from "express";
import { config } from "../config.js";
import { logger } from "../logger.js";
import * as store from "../store/userStore.js";
import type { User } from "../store/userStore.js";
import { signAccessToken } from "../services/tokens.js";
import { issueRefreshToken } from "../services/session.js";
import {
  buildGithubAuthUrl,
  buildGoogleAuthUrl,
  consumeOAuthState,
  createOAuthState,
  exchangeGithubCode,
  exchangeGoogleCode,
  githubEnabled,
  googleEnabled,
} from "../services/oauth.js";
import { strictLimiter } from "../middleware/rateLimit.js";
import { setRefreshCookie } from "./cookies.js";

const router = Router();

type Provider = "google" | "github";

/**
 * Find-or-create for OAuth: by provider sub first, else link to the existing
 * account with the same email, else create a fresh (verified, passwordless)
 * user.
 */
async function findOrCreateOAuthUser(
  provider: Provider,
  sub: string,
  email: string,
  name: string,
  emailVerified: boolean,
): Promise<User> {
  const normalizedEmail = email.toLowerCase();
  let user = await store.findByProvider(provider, sub);
  if (!user) {
    const byEmail = await store.findByEmail(normalizedEmail);
    if (byEmail) {
      user =
        (await store.updateUser(byEmail.id, {
          providers: { ...byEmail.providers, [provider]: sub },
        })) ?? byEmail;
      logger.info(`oauth linked (${provider}): ${normalizedEmail}`);
    }
  }
  if (!user) {
    user = await store.createUser({
      name: name.slice(0, 40) || normalizedEmail.split("@")[0],
      email: normalizedEmail,
      emailVerified,
      emailVerification: null,
      providers: { [provider]: sub },
    });
    logger.info(`oauth signup (${provider}): ${normalizedEmail}`);
  } else {
    logger.info(`oauth login (${provider}): ${normalizedEmail}`);
  }
  return user;
}

/** Issue the refresh cookie + access token, then hand off to the SPA. */
async function completeOAuthLogin(
  res: import("express").Response,
  user: User,
): Promise<void> {
  const refreshToken = await issueRefreshToken(user.id);
  setRefreshCookie(res, refreshToken);
  const accessToken = signAccessToken(user);
  res.redirect(302, `${config.frontendUrl}/auth/callback?accessToken=${accessToken}`);
}

// ---------------------------------------------------------------------------
// Google
// ---------------------------------------------------------------------------
router.get("/oauth/google", strictLimiter(), (_req, res) => {
  if (!googleEnabled()) {
    res.status(503).json({ error: "google oauth not configured" });
    return;
  }
  res.redirect(302, buildGoogleAuthUrl(createOAuthState()));
});

router.get("/oauth/google/callback", strictLimiter(), async (req, res, next) => {
  try {
    if (!googleEnabled()) {
      res.status(503).json({ error: "google oauth not configured" });
      return;
    }
    const { code, state } = req.query;
    if (typeof code !== "string" || typeof state !== "string" || !consumeOAuthState(state)) {
      res.status(400).json({ error: "invalid oauth state" });
      return;
    }
    const profile = await exchangeGoogleCode(code);
    const user = await findOrCreateOAuthUser(
      "google",
      profile.sub,
      profile.email,
      profile.name ?? profile.email,
      profile.email_verified ?? true,
    );
    await completeOAuthLogin(res, user);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// GitHub
// ---------------------------------------------------------------------------
router.get("/oauth/github", strictLimiter(), (_req, res) => {
  if (!githubEnabled()) {
    res.status(503).json({ error: "github oauth not configured" });
    return;
  }
  res.redirect(302, buildGithubAuthUrl(createOAuthState()));
});

router.get("/oauth/github/callback", strictLimiter(), async (req, res, next) => {
  try {
    if (!githubEnabled()) {
      res.status(503).json({ error: "github oauth not configured" });
      return;
    }
    const { code, state } = req.query;
    if (typeof code !== "string" || typeof state !== "string" || !consumeOAuthState(state)) {
      res.status(400).json({ error: "invalid oauth state" });
      return;
    }
    const { profile, email } = await exchangeGithubCode(code);
    const user = await findOrCreateOAuthUser(
      "github",
      String(profile.id),
      email,
      profile.name ?? profile.login,
      true, // email came from GitHub's verified list
    );
    await completeOAuthLogin(res, user);
  } catch (err) {
    next(err);
  }
});

export default router;
