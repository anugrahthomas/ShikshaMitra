# Flow — how the backend and frontend suites run

## All suites: `tsx --test` (Node's built-in runner)

Every suite is a `*.test.ts` file run by `tsx --test` from the
service's own `npm test` script. tsx transpiles the TypeScript on the
fly; Node's runner executes the `test()` blocks in file order. No
server, browser, or database is started by any suite.

## Gateway: `tests/rateLimit.test.ts`

1. The file sets `process.env.RATE_LIMIT_POINTS = "2"` before
importing the module — config reads env at import time, and dotenv
does not override a variable that is already set.
2. The first test calls the middleware with no limiter initialised:
the module-level `limiter` is null, so `next()` is called.
3. The second test calls `initRateLimiter()`. No Redis is running,
so the ping fails and the limiter falls back to in-memory (this is
the production fallback path, not a mock).
4. The handler is called three times for one IP: the first two
consume the 2 points and call `next()`; the third hits
`RateLimiterRes` and gets 429 + `Retry-After` + the error body.
5. An `after()` hook calls `closeRateLimiter()` so the retrying
Redis client is disconnected and the process can exit.

## Auth-service: `tests/tokens.test.ts` + `tests/auth.test.ts`

1. Each file sets `process.env.JWT_SECRET` to a 32+ char test secret
before dynamically importing the module under test — the auth
config throws otherwise.
2. Token tests use the real `jsonwebtoken` sign/verify through the
service's own functions; the foreign-secret and bare-payload cases
sign directly with `jsonwebtoken`.
3. `publicUser` tests import the whole `routes/auth.ts` module
(its import chain — Prisma client construction, limiter closures —
has no side effects at import time) and call the exported pure
function with a hand-built `User` object.

## Email-service: `tests/templates.test.ts` + `tests/mailer.test.ts`

1. Template tests statically import the pure `templates` map and
assert on subjects, text, and HTML for all four templates.
2. Mailer tests set `process.env.EMAIL_SERVICE_API_KEY` before
dynamically importing `mailer.ts` (its config throws without one),
then assert on the uninitialised state: `sendMail` throws and
`providerStatus()` reports nothing. `initMailer()` is never called,
so no transport is ever created.

## Frontend: five new `*.test.ts` files

1. `authSlice.test.ts` builds state by dispatching the slice's real
actions through the real reducer, starting from
`authReducer(undefined, { type: "@@INIT" })`.
2. `authApi.test.ts` calls the pure `apiErrorMessage` helper with
shaped and unshaped errors. (Importing the module reads
`import.meta.env.VITE_API_URL`; tsx maps it to `process.env`.)
3. `streams.test.ts` drives the module-level `streamRegistry` with
fake `MediaStream` objects (only `getTracks`/`stop` are used),
clearing the registry between tests.
4. `protocol.test.ts` asserts the emoji list equals the server's
allowlist exactly.
5. `cn.test.ts` asserts the classnames helper's joining and
falsy-dropping.

## Adding a test for the next feature

- Keep it in the same style: a `*.test.ts` in the service's `tests/`
directory, run by the service's `npm test` (extend the file list in `package.json`).
- Anything needing MongoDB, SMTP, a running service, or a browser
stays a manual/integration check until a harness for it exists —
note it in the change's docs instead of pretending unit tests
cover it.
