# Auth audit + OAuth tests

## What the audit found

The auth code is complete. Every route the frontend needs already exists
and is wired end to end:

- Backend auth-service: signup, login, logout, refresh, me, verify-email
  + resend, forgot/reset password, Google + GitHub OAuth (authorize,
  callback, code exchange, profile fetch, find-or-create with link-by-
  email), profile (PATCH /me, avatar upload/delete, change-password),
  rate limiting, Prisma/Mongo store with googleId/githubId, refresh
  rotation with a 20-session cap.
- Frontend: login, signup, verify-email, forgot/reset password,
  auth/callback, dashboard — all routes registered in App.tsx. The
  Google and GitHub buttons link to the gateway OAuth endpoints, and the
  callback page stores the access token and fetches /me. RTK Query
  silently refreshes on 401.
- Env docs: .env.example documents every OAuth variable plus the exact
  redirect URIs to register with Google and GitHub.

The one gap the audit found: OAuth was the only auth surface with no
tests. Tokens and publicUser were covered; the state machine, the
 authorize-URL builders, and both code-exchange flows were not. This
change closes that gap. No source file changed.

## What was added

- backend/services/auth-service/tests/oauth.test.ts — 13 Vitest tests:
  - state: createOAuthState returns 32-char hex; consumeOAuthState
    accepts a fresh state exactly once; unknown states rejected.
  - authorize URLs: Google URL carries client, redirect, code flow,
    openid email profile scope, state; GitHub URL carries client,
    redirect, user:email scope, state; both providers report enabled
    when credentials are set.
  - exchangeGoogleCode: success returns the profile and hits the token
    then userinfo endpoints in order; token failure throws; userinfo
    without sub/email throws.
  - exchangeGithubCode: falls back to the verified primary email when
    the profile hides it; uses the public email when present; throws
    when no verified email exists; token failure throws.
  - fetch is stubbed per test with vi.stubGlobal and restored in
    afterEach, so no test touches the network.

Auth-service suite is now 21 Vitest tests (8 old + 13 new), as written.

## What is still NOT done (not code — needs the user)

- OAuth credentials: GOOGLE_CLIENT_ID/SECRET and GITHUB_CLIENT_ID/SECRET
  are empty. The OAuth apps must be created (Google Cloud console,
  GitHub OAuth Apps) with the redirect URIs from .env.example, and the
  four values put in the auth-service .env. Until then the OAuth routes
  return 503 "oauth not configured". Only the user can do this — the
  credentials belong to their Google/GitHub accounts.
- Live OAuth check: the flow has never been run end to end (it needs the
  credentials first). Steps are in working.md.
- Email verification end to end needs a mail provider configured in the
  email-service; auth is fail-open, so signup works without it, but no
  verification email arrives until a provider is set.
