# Explain — why the backend and frontend tests are shaped this way

## The gap this closes

The first tests change (same day) covered only the three features
built that morning. The gateway, auth-service, and email-service had
no tests at all, and the frontend had only the call slice — the auth
slice, the stream registry, and the small helpers were unverified.
This change brings the same treatment to the rest of the pure logic
in both tiers: 34 new tests, same runners, no new frameworks.

## Why only pure logic, and why that is enough for now

Every test here runs without MongoDB, Redis, SMTP, a browser, or a
running service. That is a deliberate line: the services were built
so their riskiest logic is pure or nearly pure — JWT sign/verify,
`publicUser`, template rendering, the registry, the reducers — and
testing that logic is cheap and deterministic. The parts that need
live infrastructure (refresh-token sessions against Prisma, mail
failover across real providers, gateway proxying, the call engine
against mediasoup) are listed as still untested rather than faked
with mocks that would mostly test the mocks.

## Why the gateway needed a code change

`rateLimit.ts` created its Redis client inside `initRateLimiter`
and never kept a handle to it. In production that is harmless (the
process runs forever), but in a test the failed client retries
forever and the process never exits — `npm test` would hang after
printing green. The fix is a small `closeRateLimiter()` plus
disconnecting the client when init falls back to memory. It is also
the right seam for graceful shutdown later, so it is production
code, not test-only scaffolding.

## Why the tests set secrets in the file

Both the auth and email configs throw at import time without their
secrets (`JWT_SECRET` ≥ 32 chars, `EMAIL_SERVICE_API_KEY`). The
tests set test-only values in `process.env` before importing the
module under test, and dotenv does not override variables that are
already set — so the tests work whether or not the service's real
`.env` exists, and they never read or print a real secret. The
values are throwaway strings that exist only in the test files.

## Why `publicUser` is tested but the auth routes are not

`publicUser` is the one pure function in the auth routes, and it
guards a real security boundary: what leaves the API must never
contain password hashes or token material. The test pins the exact
output shape, including the nulls for missing avatar/phone, so a
later field addition to `User` cannot silently leak into responses.
The route handlers themselves need a database and an email client,
so they stay manual/integration territory. The zod schemas are also
untested for the same reason — they are not exported, and testing
them through HTTP would need the full stack.

## Why the mailer failover is not tested

The failover loop is the most valuable thing in `mailer.ts`, but
its provider list is module-private and built from real transports
at startup. Testing the order would need either a seam in the
module or a stub SMTP server. Rather than reshape the mailer around
the test, this change covers what is observable without providers
(the throw, the status) and records the failover gap explicitly.
When the mailer is next changed, adding a provider-injection seam
is the right moment to test the chain.

## Frontend: why these five files

`authSlice` and `apiErrorMessage` are the auth tier's pure logic —
the same reducer-through-real-actions pattern as the call slice.
`streams.ts` is the one place where non-serialisable state lives
outside Redux, and its notify/clear contract is easy to break
silently (a missed emit means a frozen tile). `protocol.ts` pins
the emoji list that must match the server allowlist exactly — the
two lists are a known drift risk. `cn.ts` is trivial, but it is
imported everywhere, so three lines of test buy a cheap guard. What
is deliberately not here: components, pages, and the engine — those
need a DOM/mediasoup harness, and the two-tab manual check remains
their verification.
