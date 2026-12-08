# Working — tests alongside features

## How to run each suite

**Media-service** (reaction / hand-raise validation, no server needed):

```bash
cd backend/services/media-service
npm install   # only if deps are not installed yet
npm test
```

Healthy: 4 tests passing.

**Frontend** (call slice — reactions + hand raise):

```bash
cd frontend
npm install   # picks up the new tsx devDependency
npm test
```

Healthy: 7 tests passing.

**AI service** (API layer, models mocked):

```bash
cd ai
source .venv/bin/activate
pip install -r requirements-test.txt
python -m pytest
```

Healthy: 9 tests passing. These run in seconds and need no model
downloads — the real models are still tested separately with
`python3 scripts/smoke_test.py sample.wav` against the running service.

## What each suite covers

- **Media validation** (`validation.test.ts`): the ten-emoji allowlist
accepts exactly the tray emoji (and rejects lookalikes like 👍🏽 and
❤️), the 500ms gap allows the first reaction and blocks anything
under 500ms, and hand-raise accepts only booleans.
- **Call slice** (`callSlice.test.ts`): reactions append, cap at 20
dropping the oldest, removal by id; hand raise for self, for a peer,
for an unknown peer (added, not dropped), and peer-leave cleanup.
- **AI API** (`test_api.py`): `/health` shape + unloaded flags,
`/languages` pair, `/translate` success / wrong pair (400) / empty
text (422), `/transcribe` success / wrong file type (400),
`/transcribe-translate` success / empty transcript (empty strings,
not an error).

## Rule going forward

Every feature ships with tests in the same change, using these
runners: pytest for the AI service, Node's built-in test runner via
tsx for TypeScript (no new heavy test frameworks). New server-side
logic that can be pure should be extracted into a testable module
like `validation.ts` rather than tested through a running server.

## If a suite fails

- `tsx: command not found` — run `npm install` in that service first.
- `pytest: command not found` — activate the venv and install
`requirements-test.txt`.
- `ModuleNotFoundError: service` in pytest — run from the `ai/`
directory (`python -m pytest`), not from the project root.
- A media validation failure naming an emoji — check the tray list in
`frontend/src/call/protocol.ts` matches `validation.ts`; the two
lists must stay identical.
