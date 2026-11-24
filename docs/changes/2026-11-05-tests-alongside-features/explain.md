# Explain — why the tests are shaped this way

## The rule

"Also write test along with features" is now a standing rule for
`last`, alongside the four-doc rule: every feature ships with tests in
the same change, and the three features built earlier today (emoji
reactions, hand raise, AI service Milestone 1) got theirs retroactively
because they shipped without any. The point is not coverage for its
own sake — it is that these features were previously verified only by
hand in two tabs, and a later refactor (say, changing the throttle or
the reaction cap) would silently break them with no signal.

## Why Node's built-in runner + tsx, not Vitest/Jest

The user did not ask for a test framework, and the project has none.
Vitest or Jest would each add a config file, a framework, and (for the
frontend) a DOM environment — heavy machinery for what is currently a
few dozen assertions on pure functions. Node's built-in runner
(`node:test` + `node:assert/strict`) needs nothing new on the
media-service side — `tsx` was already a devDependency there — and
one small devDependency (`tsx`, the same version the backend uses) on
the frontend side. If a feature later needs DOM/component tests, that
is the moment to add Vitest; it should not be paid for in advance.

## Why extract validation.ts instead of testing socket.ts directly

The reaction and hand-raise handlers live inside `attachSignaling`,
which needs a socket.io server and a mediasoup WorkerManager to
construct — spinning all that up for a unit test would make the test
slow, flaky, and dependent on native code. The validation (allowlist,
throttle window, boolean check) is the part with real edge cases —
lookalike emoji, the exact 500ms boundary, non-boolean payloads — and
it is pure, so it moved into its own module with no behaviour change:
`socket.ts` calls the same checks and returns the same errors. The
socket round trip itself (one client reacting, another seeing it)
remains a manual two-tab check, and the docs say so rather than
claiming the unit tests cover it.

## Why the call-slice tests dispatch real actions

Testing the reducer through its real actions (not by calling internal
helpers) means the tests exercise the same code path the engine uses:
state shape, the 20-reaction cap, the own-vs-peer hand-raise split,
and the unknown-peer case. The unknown-peer case matters because the
server echoes `hand-raise` to the whole room including the sender, and
an event arriving before `peer-joined` would otherwise vanish — the
test pins the "add the peer" behaviour.

## Why the AI tests mock the models

The point of `test_api.py` is the HTTP layer: routing, validation,
status codes, and response shapes. Loading Whisper and the translator
in a unit test would make the suite take minutes, download ~375 MB,
and fail on machines without the models — and it would test the
libraries, not our code. The mocks return a fixed transcript and a
fixed Hindi string, so the tests run in seconds. Real model behaviour
is still covered, deliberately separately, by `smoke_test.py` against
the running service with a real recording.

## What this does not claim

No test here proves a call works end to end, a reaction floats over
the right tile, or Whisper transcribes accurately. Those need the
two-tab manual check, the browser, and a real recording respectively —
all still listed as open verification in the change docs. The unit
tests exist so that the logic underneath those manual checks stops
regressing silently.
