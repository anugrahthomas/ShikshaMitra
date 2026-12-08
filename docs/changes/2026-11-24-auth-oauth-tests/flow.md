# Auth audit + OAuth tests — flow

## The OAuth flow, end to end

  Login/Signup page — "Continue with Google" (or GitHub)
    |
    | GET {API_URL}/api/auth/oauth/google
    |   (API_URL is the gateway, :3000; it proxies to auth-service :4002)
    v
  auth-service: googleEnabled() — 503 if no credentials configured
    | createOAuthState() — 32-char hex, stored in memory, 10-min expiry
    | 302 -> accounts.google.com/o/oauth2/v2/auth
    |   client_id, redirect_uri {PUBLIC_BASE_URL}/api/auth/oauth/google/callback,
    |   response_type code, scope openid email profile, state
    v
  Google consent screen -> user approves
    |
    | GET /api/auth/oauth/google/callback?code=...&state=...
    |   consumeOAuthState(state) — single-use, false on reuse/unknown/expired
    |   exchangeGoogleCode(code) — POST oauth2.googleapis.com/token,
    |   then GET googleapis.com/oauth2/v3/userinfo
    v
  findOrCreateOAuthUser(google, sub, email, name, email_verified)
    |   1. findByProvider(google, sub) — returning user
    |   2. else findByEmail(email) — link the provider to the existing account
    |   3. else createUser — fresh verified passwordless account
    v
  completeOAuthLogin — issueRefreshToken (httpOnly cookie) + signAccessToken
    | 302 -> {FRONTEND_URL}/auth/callback?accessToken=...
    v
  OAuthCallbackPage — stores the token, fetches /me, lands on /

GitHub is the same shape, with two differences: the authorize scope is
user:email, and when the profile hides the email the service fetches
/api.github.com/user/emails and takes the verified primary (else any
verified) email — a GitHub account with no verified email cannot sign
in, by design.

## Where the tests sit

The new tests cover the service layer only (services/oauth.ts): the
state machine, the authorize-URL builders, and both code-exchange
functions with fetch stubbed. They do not cover findOrCreateOAuthUser
or the routes — those live in routes/oauth.ts and touch the database,
so they stay in the live-check column. The state map is module-level
and in-memory: it does not survive a restart, and it is not shared
across processes — fine for a single-instance service, a known limit if
the auth-service ever runs behind a load balancer.
