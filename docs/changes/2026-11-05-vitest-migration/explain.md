# Explain — Vitest migration (5 Nov 2026)

## Why Vitest now

The original runner choice (Node's built-in test runner via tsx) was
picked when the suites were small, pure, and few — the reasoning then
was that Vitest/Jest would be overkill. The user has now chosen
Vitest explicitly, and the choice fits where the project is heading:
the frontend will eventually want component tests (jsdom), Vitest
ships watch mode and per-file filtering out of the box, and the
project already runs Vite in the frontend, so Vitest adds one
devDependency rather than a new toolchain.

## Why 3.2.4 and not the latest

Vitest 5 needs Node 22.12 or newer. The Mac's Node version was not
verified before the migration, so pinning the latest risked a runner
that refuses to start. 3.2.4 runs on Node 18 and up and has

everything these suites use. All four backend services declare
engines node >=22, so moving to v5 later is a one-line bump if the
user wants it — it is not a decision this change needed to make.

## Why no vitest.config

Every suite is a plain node-environment suite in tests/*.test.ts.
Vitest's defaults discover exactly those files, so a config file
would only restate the defaults. If component tests arrive later,
they will want a config (jsdom environment for the frontend, or a
separate include) — that is the moment to add one, not now.

## Why discovery matters

The old npm test scripts listed test files by name. That list drifted
the moment subtitles.test.ts was added for Milestone 2: the file was
written, committed to the suite in the docs, and never ran — five
tests of silent coverage. Vitest's default discovery closes that gap
structurally: any test file placed in tests/ runs. The lesson is the
same one the project already learned with test placement (tests live
in tests/, not beside source): the layout should make the right thing
happen without a second place to update.

## Why tsx stays in the backend

tsx is still the dev runner there (tsx watch in dev scripts), so
removing it would break npm run dev. Only the test scripts changed
runners. In the frontend, tsx existed solely for tests, so it was
removed.

## What did not change

- No test logic, names, counts, or coverage changed.
- No src/ file changed.
- The AI service still uses pytest.
- The standing rules are unchanged: every feature ships with tests,
  and every test lives in its service's tests/ directory.
