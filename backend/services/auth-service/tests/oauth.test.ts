import { afterEach, describe, expect, test, vi } from "vitest";

// Importing the service pulls in the auth config, which throws unless
// JWT_SECRET is at least 32 chars. Set test-only secrets first.
// PUBLIC_BASE_URL is pinned too: config loads the real .env via dotenv,
// and the developer's .env sets it to https — the tests must not depend
// on that. https is also the correct value (it is what is registered
// with Google/GitHub).
process.env.JWT_SECRET = "test-secret-that-is-long-enough-1234";
process.env.PUBLIC_BASE_URL = "https://localhost:3000";
process.env.GOOGLE_CLIENT_ID = "test-google-id";
process.env.GOOGLE_CLIENT_SECRET = "test-google-secret";
process.env.GITHUB_CLIENT_ID = "test-github-id";
process.env.GITHUB_CLIENT_SECRET = "test-github-secret";

const oauth = await import("../src/services/oauth.js");

afterEach(() => {
  vi.unstubAllGlobals();
});

type MockResponse = { ok: boolean; status?: number; json: unknown };

function mockFetch(responses: MockResponse[]) {
  let i = 0;
  const calls: Array<{ url: string; init: unknown }> = [];
  vi.stubGlobal(
    "fetch",
    async (url: string, init?: unknown) => {
      calls.push({ url, init });
      const r = responses[i++];
      return {
        ok: r.ok,
        status: r.status ?? 200,
        json: async () => r.json,
      };
    },
  );
  return calls;
}

describe("oauth state", () => {
  test("createOAuthState returns a 32-char hex string", () => {
    const state = oauth.createOAuthState();
    expect(state).toMatch(/^[0-9a-f]{32}$/);
  });

  test("consumeOAuthState accepts a fresh state exactly once", () => {
    const state = oauth.createOAuthState();
    expect(oauth.consumeOAuthState(state)).toBe(true);
    expect(oauth.consumeOAuthState(state)).toBe(false);
  });

  test("consumeOAuthState rejects an unknown state", () => {
    expect(oauth.consumeOAuthState("never-issued")).toBe(false);
  });
});

describe("authorize urls", () => {
  test("buildGoogleAuthUrl carries the client, redirect, code flow and state", () => {
    const url = new URL(oauth.buildGoogleAuthUrl("state-1"));
    expect(url.origin + url.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(url.searchParams.get("client_id")).toBe("test-google-id");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://localhost:3000/api/auth/oauth/google/callback",
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("state")).toBe("state-1");
  });

  test("buildGithubAuthUrl carries the client, redirect, email scope and state", () => {
    const url = new URL(oauth.buildGithubAuthUrl("state-2"));
    expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("test-github-id");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://localhost:3000/api/auth/oauth/github/callback",
    );
    expect(url.searchParams.get("scope")).toBe("user:email");
    expect(url.searchParams.get("state")).toBe("state-2");
  });

  test("both providers report enabled when credentials are set", () => {
    expect(oauth.googleEnabled()).toBe(true);
    expect(oauth.githubEnabled()).toBe(true);
  });
});

describe("exchangeGoogleCode", () => {
  test("exchanges the code and returns the Google profile", async () => {
    const calls = mockFetch([
      { ok: true, json: { access_token: "google-token" } },
      {
        ok: true,
        json: {
          sub: "google-sub-1",
          email: "ana@example.com",
          email_verified: true,
          name: "Ana",
        },
      },
    ]);
    const profile = await oauth.exchangeGoogleCode("auth-code");
    expect(profile).toEqual({
      sub: "google-sub-1",
      email: "ana@example.com",
      email_verified: true,
      name: "Ana",
    });
    expect(calls[0].url).toBe("https://oauth2.googleapis.com/token");
    expect(calls[1].url).toBe("https://www.googleapis.com/oauth2/v3/userinfo");
  });

  test("throws when the token exchange fails", async () => {
    mockFetch([{ ok: false, status: 400, json: { error: "invalid_grant" } }]);
    await expect(oauth.exchangeGoogleCode("bad-code")).rejects.toThrow(
      /google token exchange failed/,
    );
  });

  test("throws when userinfo has no sub or email", async () => {
    mockFetch([
      { ok: true, json: { access_token: "google-token" } },
      { ok: true, json: { name: "No Identity" } },
    ]);
    await expect(oauth.exchangeGoogleCode("auth-code")).rejects.toThrow(
      /missing sub\/email/,
    );
  });
});

describe("exchangeGithubCode", () => {
  test("falls back to the verified primary email when the profile hides it", async () => {
    const calls = mockFetch([
      { ok: true, json: { access_token: "github-token" } },
      { ok: true, json: { id: 42, login: "ana-dev", name: "Ana", email: null } },
      {
        ok: true,
        json: [
          { email: "old@example.com", primary: false, verified: true },
          { email: "ana@example.com", primary: true, verified: true },
        ],
      },
    ]);
    const result = await oauth.exchangeGithubCode("auth-code");
    expect(result.email).toBe("ana@example.com");
    expect(result.profile.login).toBe("ana-dev");
    expect(calls[0].url).toBe("https://github.com/login/oauth/access_token");
    expect(calls[1].url).toBe("https://api.github.com/user");
    expect(calls[2].url).toBe("https://api.github.com/user/emails");
  });

  test("uses the public profile email when present", async () => {
    mockFetch([
      { ok: true, json: { access_token: "github-token" } },
      {
        ok: true,
        json: { id: 7, login: "ana-dev", name: "Ana", email: "ana@example.com" },
      },
    ]);
    const result = await oauth.exchangeGithubCode("auth-code");
    expect(result.email).toBe("ana@example.com");
  });

  test("throws when no verified email is available", async () => {
    mockFetch([
      { ok: true, json: { access_token: "github-token" } },
      { ok: true, json: { id: 7, login: "ana-dev", name: "Ana", email: null } },
      {
        ok: true,
        json: [{ email: "ana@example.com", primary: true, verified: false }],
      },
    ]);
    await expect(oauth.exchangeGithubCode("auth-code")).rejects.toThrow(
      /no verified email/,
    );
  });

  test("throws when the token exchange fails", async () => {
    mockFetch([{ ok: false, status: 401, json: { error: "bad_verification_code" } }]);
    await expect(oauth.exchangeGithubCode("bad-code")).rejects.toThrow(
      /github token exchange failed/,
    );
  });
});
