# Change — Vitest migration (5 Nov 2026)

## What changed

All TypeScript tests moved from Node's built-in test runner (run via
tsx) to Vitest. User decision, replacing the earlier standing choice
of "no new test frameworks". The AI service is untouched — pytest
stays, per the user's instruction.

- Every service's npm test script is now vitest run.
- Vitest 3.2.4 added as a devDependency in all five TypeScript
  packages (frontend + gateway, auth-service, email-service,
  media-service). Version 3.2.4 was chosen deliberately: it runs on
  Node 18+, while Vitest 5 needs Node 22.12+ and the Mac's Node
  version was unverified at migration time. (All four backend
  services declare engines node >=22, so a later bump to v5 is
  possible; the frontend declares no engines field.)
- 13 test files converted, 57 tests total. Same test names, same
  order, same coverage — only the runner import and assertion calls
  changed (see flow.md for the mapping).
- Frontend: tsx removed from devDependencies — no other frontend
  script used it; it was added only for the old test runner.
- Backend services: tsx kept — dev scripts still use tsx watch.
- No vitest.config file anywhere: Vitest's defaults (tests/*.test.ts,
  node environment) cover every suite. No component tests exist, so
  no jsdom environment is needed.
- No src/ file changed. No test added or removed.

## Test counts (unchanged, now all discovered)

- Gateway: 2. Auth-service: 8. Email-service: 8. Media-service: 7.
  Frontend: 32. Total 57 TypeScript tests. AI service: 9 pytest
  tests, untouched.

## Finding during the migration

The old frontend test script listed only 6 of the 7 test files —
subtitles.test.ts (5 rmsLevel tests, written for Milestone 2) never
ran under the old runner. Vitest discovers every tests/*.test.ts by
default, so the frontend suite is now the full 32 tests, not the 27
that were running before. No test was added; written coverage is now
actually exercised.

## Verification status

Nothing was run on the Mac by the assistant: no npm install, no test
run, no build. Files were written and read back; three files were
spot-checked by the parent (frontend subtitles.test.ts,
frontend/package.json, gateway rateLimit.test.ts). Vitest is not
installed yet — the user must run npm install in each service before
npm test works (see working.md). The first green run is the user's.

## Interruption

The first attempt at this migration was blocked because the Mac went
offline mid-task (last seen 12:13 UTC); both halves reported blocked
with no files changed, and the work was re-dispatched unchanged once
the Mac was back online.
