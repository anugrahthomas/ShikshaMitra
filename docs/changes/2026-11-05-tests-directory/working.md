# Working — tests live in tests/ directories

## Rule

Every test lives in its service's `tests/` directory, never beside
the source file it tests:

- `backend/services/gateway/tests/`
- `backend/services/auth-service/tests/`
- `backend/services/email-service/tests/`
- `backend/services/media-service/tests/`
- `frontend/tests/`
- `ai/tests/` (pytest; already there)

New tests go in the matching `tests/` directory, named after the
module they cover (`tokens.test.ts`, `callSlice.test.ts`, …), and get
added to that service's `npm test` script (or `pytest` collection).

## How to run each suite (unchanged commands)

```bash
cd backend/services/gateway && npm test        # 2 passing
cd backend/services/auth-service && npm test   # 8 passing
cd backend/services/email-service && npm test  # 8 passing
cd backend/services/media-service && npm test  # 4 passing
cd frontend && npm test                        # 23 passing
cd ai && python -m pytest                      # 9 passing
```

## If a suite cannot find a file

- `Cannot find module '../src/...'` — the test's import still points
at its old beside-the-source location. From `tests/`, imports reach
the code as `../src/<path>.js` (backend) or `../src/<path>.ts`
(frontend).
- `npm test` reports 0 tests or "file not found" — check the
`test` script in that service's `package.json` points at `tests/`.
- A stale `*.test.ts` still sitting under `src/` is a leftover from
before the move: delete it (the `tests/` copy is the live one).
