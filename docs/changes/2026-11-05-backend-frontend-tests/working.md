# Working — backend and frontend tests

## How to run each suite

**Gateway** (rate limiting, ~2–3 s — init waits briefly on Redis):

```bash
cd backend/services/gateway
npm test
```

Healthy: 2 passing. No Redis needed — init falls back to the
in-memory store.

**Auth-service** (tokens + public user):

```bash
cd backend/services/auth-service
npm test
```

Healthy: 8 passing. No MongoDB needed — the tests set a test-only
`JWT_SECRET` themselves and never touch Prisma.

**Email-service** (templates + mailer):

```bash
cd backend/services/email-service
npm test
```

Healthy: 8 passing. No SMTP server or API key needed — the tests set
a test-only `EMAIL_SERVICE_API_KEY` themselves and never send mail.

**Frontend** (slices, streams, protocol, cn):

```bash
cd frontend
npm install   # only if deps are not installed yet
npm test
```

Healthy: 23 passing (7 call slice + 16 new).

## What each suite covers

- **Gateway rateLimit**: uninitialised limiter passes requests
through; with 2 points configured, the first two requests pass and
the third gets 429 + `Retry-After` + the error body.
- **Auth tokens**: JWT sign/verify round trip, tamper and foreign
secret rejection, incomplete payload rejection, opaque-token format
and uniqueness, SHA-256 vector.
- **Auth publicUser**: exact public shape for a full user; nulls for
missing avatar/phone; secrets never present in the output.
- **Email templates**: subjects, links, expiry lines for all four
templates; missing-link fallback; HTML escaping (`<b>` and `&` in
names/links); nameless greeting.
- **Email mailer**: throws with no providers; status reports nothing
configured.
- **Frontend authSlice**: logged-out start, credentials, token-only
update, logout clears all.
- **Frontend authApi**: error-message extraction and fallbacks.
- **Frontend streams**: registry set/get/remove/subscribe/clear,
including track stopping on clear.
- **Frontend protocol/cn**: emoji list parity with the server;
classnames joining.

## If a suite fails

- `JWT_SECRET must be set...` — the test files set it themselves;
if you see this, the file was run in a way that skipped its top
lines (for example, importing the module from another test file).
- `EMAIL_SERVICE_API_KEY` missing — same: the mailer test sets it
itself.
- Gateway suite hangs after the tests print: the Redis client was
not closed — check `closeRateLimiter()` is still called in the
`after()` hook of `rateLimit.test.ts`.
- `import.meta.env` error in the frontend suite: `authApi.ts` reads
`import.meta.env.VITE_API_URL` at import time; tsx maps that to
`process.env`. If your tsx version does not, that is the spot.
- A media validation failure naming an emoji — check the tray list
in `frontend/src/call/protocol.ts` matches
`backend/services/media-service/src/signaling/validation.ts`.
