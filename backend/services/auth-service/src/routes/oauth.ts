import { Router } from "express";
import { config } from "../config.js";
import { logger } from "../logger.js";
import * as store from "../store/userStore.js";
import type { User } from "../store/userStore.js";
import { signAccessToken } from "../services/tokens.js";
import { issueRefreshToken, sessionMeta } from "../services/session.js";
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
    // An unverified provider email can never link an account or create one.
    // Only an already-linked account may sign in with it.
    if (!emailVerified) {
      throw new Error("oauth: provider email is not verified");
    }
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
  req: import("express").Request,
  res: import("express").Response,
  user: User,
): Promise<void> {
  if (user.status === "suspended") {
    res.redirect(302, config.frontendUrl + "/login?error=account_suspended");
    return;
  }
  const refreshToken = await issueRefreshToken(user.id, sessionMeta(req));
  setRefreshCookie(res, refreshToken);
  const accessToken = signAccessToken(user);
  // The token goes in the URL fragment, never the query string: fragments
  // are not sent to servers, so the token never lands in logs or referrers.
  // The callback page reads it from location.hash.
  res.redirect(302, config.frontendUrl + "/auth/callback#accessToken=" + encodeURIComponent(accessToken));
}

// ---------------------------------------------------------------------------
// Google
// ---------------------------------------------------------------------------
router.get("/oauth/google", strictLimiter(), (_req, res) => {
  if (!googleEnabled()) {
    res.redirect(302, config.frontendUrl + "/login?error=oauth_unavailable");
    return;
  }
  res.redirect(302, buildGoogleAuthUrl(createOAuthState()));
});

router.get("/oauth/google/callback", strictLimiter(), async (req, res) => {
  try {
    if (!googleEnabled()) {
      res.redirect(302, config.frontendUrl + "/login?error=oauth_unavailable");
      return;
    }
    const { code, state } = req.query;
    if (typeof state !== "string" || !consumeOAuthState(state)) {
      res.redirect(302, config.frontendUrl + "/login?error=oauth_expired");
      return;
    }
    if (typeof code !== "string" || !code) {
      res.redirect(302, config.frontendUrl + (req.query.error === "access_denied" ? "/login?error=oauth_cancelled" : "/login?error=oauth_failed"));
      return;
    }
    const profile = await exchangeGoogleCode(code);
    const user = await findOrCreateOAuthUser(
      "google",
      profile.sub,
      profile.email,
      profile.name ?? profile.email,
      profile.email_verified === true,
    );
    await completeOAuthLogin(req, res, user);
  } catch (err) {
    // OAuth failures redirect to the login page instead of a raw 500 JSON
    // page (token exchange failures, unverified Google email, DB errors).
    logger.warn("oauth google callback failed: " + (err instanceof Error ? err.message : String(err)));
    res.redirect(302, config.frontendUrl + "/login?error=oauth_failed");
  }
});

// ---------------------------------------------------------------------------
// GitHub
// ---------------------------------------------------------------------------
router.get("/oauth/github", strictLimiter(), (_req, res) => {
  if (!githubEnabled()) {
    res.redirect(302, config.frontendUrl + "/login?error=oauth_unavailable");
    return;
  }
  res.redirect(302, buildGithubAuthUrl(createOAuthState()));
});

router.get("/oauth/github/callback", strictLimiter(), async (req, res) => {
  try {
    if (!githubEnabled()) {
      res.redirect(302, config.frontendUrl + "/login?error=oauth_unavailable");
      return;
    }
    const { code, state } = req.query;
    if (typeof state !== "string" || !consumeOAuthState(state)) {
      res.redirect(302, config.frontendUrl + "/login?error=oauth_expired");
      return;
    }
    if (typeof code !== "string" || !code) {
      res.redirect(302, config.frontendUrl + (req.query.error === "access_denied" ? "/login?error=oauth_cancelled" : "/login?error=oauth_failed"));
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
    await completeOAuthLogin(req, res, user);
  } catch (err) {
    // OAuth failures redirect to the login page instead of a raw 500 JSON page.
    logger.warn("oauth github callback failed: " + (err instanceof Error ? err.message : String(err)));
    res.redirect(302, config.frontendUrl + "/login?error=oauth_failed");
  }
});

export default router;
