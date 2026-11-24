# Working — Vitest migration (5 Nov 2026)

## What it does

npm test in each TypeScript service now runs Vitest instead of the
Node test runner. The tests themselves are the same tests.

## First run (Vitest is not installed yet)

Run npm install once per service, then npm test:

- frontend: npm install, then npm test (32 tests)
- backend/services/gateway: npm install, then npm test (2 tests)
- backend/services/auth-service: npm install, then npm test (8 tests)
- backend/services/email-service: npm install, then npm test (8 tests)
- backend/services/media-service: npm install, then npm test (7 tests)

AI service is unchanged: python -m pytest in ai/ (9 tests).

## Everyday use

- npm test runs the whole suite once and exits (vitest run).
- npx vitest runs in watch mode while you work on a service.
- npx vitest run tests/callSlice.test.ts runs a single file.

## If it does not work

- "vitest: command not found": npm install was not run in that
  service yet.
- A test fails on import: check the import path — backend tests
  import source with .js extensions (Vitest resolves those to the
  .ts sources); frontend tests import with .ts extensions. Both are
  intentional and were already the case under tsx.
- A test that sets an env var before importing a module (auth
  JWT_SECRET, email API key, gateway RATE_LIMIT_POINTS) still works:
  Vitest runs each test file in isolation by default, so per-file
  env setup behaves as before.
- Node version: Vitest 3.2.4 needs Node 18+. All four backend
  services declare engines node >=22.
