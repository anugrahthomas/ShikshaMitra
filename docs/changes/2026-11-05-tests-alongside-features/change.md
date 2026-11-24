# Change — tests alongside features (5 Nov 2026)

## What changed

Standing rule from the user (5 Nov 2026): "also write test along with
features". Every feature in `last` now ships with tests. The three
features built earlier the same day shipped without tests, so this
change adds them retroactively:

- **Emoji reactions + hand raise — media-service:** the allowlist,
500ms throttle, and boolean check were inline in `socket.ts` and
untestable without a running server. They are now pure functions in a
new `src/signaling/validation.ts`, used by `socket.ts`, and covered by
`tests/validation.test.ts` (4 tests, Node's built-in runner).
- **Emoji reactions + hand raise — frontend:** new
`tests/callSlice.test.ts` (7 tests) covering the Redux reducers:
reaction append, the 20-item cap, reaction removal, own hand, peer
hand, unknown-peer add, and peer-leave cleanup. Runs with the
built-in runner via tsx; `tsx` added as a frontend devDependency and
an `npm test` script added.
- **AI service Milestone 1:** new `ai/tests/test_api.py` (9 tests,
pytest) covering `/health`, `/languages`, `/translate` success +
rejection of other pairs + empty text, `/transcribe` success +
unsupported type, and `/transcribe-translate` success + empty
transcript. The Whisper/translation models are mocked, so the suite
runs in seconds with no downloads. New `ai/requirements-test.txt`
(pytest + httpx).

## Files created / changed

Created:

- `backend/services/media-service/src/signaling/validation.ts`
- `backend/services/media-service/tests/validation.test.ts`
- `frontend/tests/callSlice.test.ts`
- `ai/tests/test_api.py`, `ai/requirements-test.txt`

Changed:

- `backend/services/media-service/src/signaling/socket.ts` — uses the
validation module; no behaviour change (same errors, same broadcast).
- `backend/services/media-service/package.json` — `npm test` script.
- `frontend/package.json` — `tsx` devDependency + `npm test` script.
- `backend/services/media-service/README.md` — Tests section.
- `ai/README.md` — pytest step in the Test section.

## What is still not tested

- The socket.io round trip itself (a reaction emitted by one client
arriving at another) — needs a running mediasoup worker + two
clients; covered for now by the two-tab manual check.
- The Controls tray / ReactionOverlay rendering — the tested reducers
are the logic; component behaviour is still verified by hand.
- Real Whisper/translation output — the pytest suite mocks the models
on purpose; real-model behaviour is covered by `ai/scripts/smoke_test.py`
against the running service.

## Verification status

- Files written on the Mac; nothing installed or run by the assistant
(files-only access). The user runs the three suites (see working.md).
- Expected: media 4 passing, frontend 7 passing, AI 9 passing.
