# Flow — how the tests run

## Media-service: `npm test` in backend/services/media-service

1. `tsx --test tests/validation.test.ts` — tsx transpiles the
TypeScript on the fly, then Node's built-in test runner executes the
`test()` blocks.
2. The tests import only `validation.ts`, which has no socket.io or
mediasoup imports — so no server, no worker, and no network are
needed. Pure functions in, assertions out.
3. `socket.ts` imports the same functions, so the tested code is the
production code path, not a copy.

## Frontend: `npm test` in frontend

1. `tsx --test tests/callSlice.test.ts` — same runner, same
mechanism.
2. The test builds state by dispatching real slice actions through
the real reducer (`joinConnected`, `peerJoined`, `handRaiseReceived`,
`reactionReceived`, …), starting from `callReducer(undefined,
{ type: "@@INIT" })`.
3. No DOM, no React rendering, no socket — the slice is pure Redux,
so the tests stay fast and framework-free.

## AI service: `python -m pytest` in ai/

1. pytest collects `tests/test_api.py`.
2. The test module inserts the `ai/` directory into `sys.path` so
`from service.main import app` works from any cwd.
3. An autouse fixture monkeypatches `service.models.transcribe_audio`
and `service.models.translate_text` with fixed returns — the FastAPI
app calls them through the `models` module, so the patches take
effect for every request in the test.
4. `TestClient(app)` makes in-process HTTP calls: no server process,
no port, no model downloads. The empty-transcript test re-patches
`transcribe_audio` for that one test only.

## Adding a test for the next feature

- TypeScript logic that can be pure: put it in its own module next to
the feature, add a `*.test.ts` in the service's `tests/` directory, and
extend the service's `npm test` script with the new file.
- AI endpoints: add a test function in `tests/test_api.py`, mocking
any new model call the same way.
- Anything that needs a live server, a browser, or two clients stays
a manual check until a heavier harness is justified — note it in
the change's docs instead of pretending the unit tests cover it.
