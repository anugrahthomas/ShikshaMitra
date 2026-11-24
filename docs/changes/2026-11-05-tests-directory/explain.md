# Explain — why tests live in tests/

## The problem

The first test files landed beside the code they test
(`src/signaling/validation.test.ts`, `src/store/callSlice.test.ts`,
…), because that is the fastest place to put a first test. Once
there were twelve of them across five services, the layout was hard
to read: test files mixed into every source directory, no single
place to see what is covered, and every `npm test` script listing
paths from all over the tree. The user's rule now is simple: tests
live in `tests/`, per service, like the AI service already did.

## Why per-service tests/ at the service root

It matches the two existing precedents in this project family: the
AI service's `ai/tests/` (pytest) and the Nexa ERP API's
`apps/api/tests/`. One directory per service keeps each suite
runnable on its own (`cd <service> && npm test`) with no root
runner to maintain, and the file name still says what is covered
(`tokens.test.ts`, `streams.test.ts`). A single repo-wide tests
folder would have mixed five services' tests together and broken
that per-service run.

## Why the tsconfigs were not touched

The backend configs include only `src` with `rootDir: "src"`, and
the frontend app config includes only `src`. Adding `tests/` to
those includes would either break the build (`rootDir` would reject
files outside `src`) or need a separate tsconfig per service. The
trade-off was judged not worth it: the suites are run by tsx, which
strips types without typechecking, and the test files were written
to be type-clean. The honest consequence is recorded here and in
change.md: `npm run build` does not typecheck `tests/`. If that
ever matters, nothing more is needed; if a test ever fails in a way
that smells like a type error, running `npx tsc --noEmit` over the
`tests/` directory is the check.

## Why a move, not a copy

The old files were deleted after the new copies were written, so
there is exactly one copy of each test. Duplicates would have been
worse than the scattered layout: two copies drift, and the stale
one under `src/` would still be typechecked by `npm run build`
while the live one under `tests/` would not — a confusing split.
The delete was permanent (the Mac file tool reports it as such),
but every deleted file had an identical new copy in `tests/` first,
with its imports fixed.

## What this does not change

No test body changed, no coverage changed, and no runner changed.
The counts are the same as before the move (gateway 2, auth 8,
email 8, media 4, frontend 23, AI 9). The earlier docs
(`2026-11-05-tests-alongside-features` and
`2026-11-05-backend-frontend-tests`) had their file paths updated
to the new locations so they stay accurate.
