# OAuth 500 — flow

## The callback, step by step

  Google/GitHub consent -> callback to the gateway (:3000, HTTPS)
    | gateway proxies /api/auth/* to the auth-service (:4002)
    v
  GET /api/auth/oauth/google/callback (or github)
    | strict rate limit
    | state check: consumeOAuthState (in-memory, single-use, 10 min)
    v
  exchangeGoogleCode / exchangeGithubCode
    | POST the code to the provider token endpoint
    | GET the profile (sub, email, name)
    | (Both providers passed this — the error was not here.)
    v
  findOrCreateOAuthUser
    | findByProvider (googleId / githubId) — read, fine on standalone
    | not found -> findByEmail — read, fine on standalone
    | found by email -> updateUser: store the provider id
    |   prisma.user.update() at userStore.ts:169
    |   Prisma runs the update inside a transaction.
    |   MongoDB standalone refuses transactions.
    v
  THROW: PrismaClientKnownRequestError, replica set required
    | global error handler logs "unhandled:" + stack, returns 500
    v
  Browser: {"error":"internal server error"}
  completeOAuthLogin never runs: no refresh cookie, no redirect.

## Why both providers failed identically

The token exchange differs per provider (different endpoints, secrets,
code paths). Everything after it is shared: findOrCreateOAuthUser,
updateUser, completeOAuthLogin. The shared database write is where it
broke, so the provider made no difference — the same 500 on Google and
GitHub is the fingerprint of a shared-path failure.

## Why signup and login still worked

createUser and the login refresh-token writes are single-document
operations that Prisma does not wrap in a transaction, so standalone
Mongo accepts them. Only updates to a user document go through the
transactional path. The database looked healthy from the outside while
OAuth linking, password change, and profile update were all broken.

## After the fix

  Mongo runs as rs0 -> updateUser succeeds -> completeOAuthLogin sets
  the refresh cookie, signs the access token, 302s to the frontend
  /auth/callback -> logged in.
