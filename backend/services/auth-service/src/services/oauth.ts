import { randomBytes } from "node:crypto";
import { config } from "../config.js";

export const googleEnabled = (): boolean =>
  config.googleClientId !== "" && config.googleClientSecret !== "";
export const githubEnabled = (): boolean =>
  config.githubClientId !== "" && config.githubClientSecret !== "";

// ---------------------------------------------------------------------------
// OAuth `state` — CSRF protection, in-memory with 10-minute expiry.
// ---------------------------------------------------------------------------
const states = new Map<string, number>();
const STATE_TTL_MS = 10 * 60 * 1000;

export function createOAuthState(): string {
  const state = randomBytes(16).toString("hex");
  states.set(state, Date.now() + STATE_TTL_MS);
  // opportunistic cleanup of expired entries
  const now = Date.now();
  for (const [s, exp] of states) {
    if (exp < now) states.delete(s);
  }
  return state;
}

/** Single-use: returns false for unknown, reused, or expired states. */
export function consumeOAuthState(state: string): boolean {
  const exp = states.get(state);
  states.delete(state);
  return exp !== undefined && exp > Date.now();
}

// ---------------------------------------------------------------------------
// Authorize URLs (302 targets for the login buttons)
// ---------------------------------------------------------------------------
function redirectUri(provider: "google" | "github"): string {
  return `${config.publicBaseUrl}/api/auth/oauth/${provider}/callback`;
}

export function buildGoogleAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: redirectUri("google"),
    response_type: "code",
    scope: "openid email profile",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function buildGithubAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: config.githubClientId,
    redirect_uri: redirectUri("github"),
    scope: "user:email",
    state,
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

// ---------------------------------------------------------------------------
// Code exchange + profile fetch
// ---------------------------------------------------------------------------
export interface GoogleProfile {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
}

export async function exchangeGoogleCode(code: string): Promise<GoogleProfile> {
  const signal = AbortSignal.timeout(15_000);
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    signal,
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: redirectUri("google"),
      grant_type: "authorization_code",
    }).toString(),
  });
  if (!tokenRes.ok) {
    throw new Error(`google token exchange failed: HTTP ${tokenRes.status}`);
  }
  const { access_token } = (await tokenRes.json()) as { access_token?: string };
  if (!access_token) throw new Error("google token exchange: no access_token");

  const meRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    signal,
    headers: { authorization: `Bearer ${access_token}` },
  });
  if (!meRes.ok) {
    throw new Error(`google userinfo failed: HTTP ${meRes.status}`);
  }
  const profile = (await meRes.json()) as GoogleProfile;
  if (!profile.sub || !profile.email) {
    throw new Error("google userinfo: missing sub/email");
  }
  return profile;
}

export interface GithubProfile {
  id: number;
  login: string;
  name?: string | null;
  email?: string | null;
}

export async function exchangeGithubCode(
  code: string,
): Promise<{ profile: GithubProfile; email: string }> {
  const signal = AbortSignal.timeout(15_000);
  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    signal,
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      client_id: config.githubClientId,
      client_secret: config.githubClientSecret,
      code,
      redirect_uri: redirectUri("github"),
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`github token exchange failed: HTTP ${tokenRes.status}`);
  }
  const { access_token, error } = (await tokenRes.json()) as {
    access_token?: string;
    error?: string;
  };
  if (!access_token) {
    throw new Error(`github token exchange failed: ${error ?? "no access_token"}`);
  }

  const headers = {
    authorization: `Bearer ${access_token}`,
    // GitHub requires a User-Agent on API requests
    "user-agent": "last-auth-service",
    accept: "application/vnd.github+json",
  };
  const meRes = await fetch("https://api.github.com/user", { headers, signal });
  if (!meRes.ok) {
    throw new Error(`github user fetch failed: HTTP ${meRes.status}`);
  }
  const profile = (await meRes.json()) as GithubProfile;

  let email = profile.email ?? null;
  if (!email) {
    const emRes = await fetch("https://api.github.com/user/emails", { headers, signal });
    if (!emRes.ok) {
      throw new Error(`github emails fetch failed: HTTP ${emRes.status}`);
    }
    const emails = (await emRes.json()) as {
      email: string;
      primary: boolean;
      verified: boolean;
    }[];
    email =
      emails.find((e) => e.primary && e.verified)?.email ??
      emails.find((e) => e.verified)?.email ??
      null;
  }
  if (!email) throw new Error("github: no verified email available");
  return { profile, email };
}
