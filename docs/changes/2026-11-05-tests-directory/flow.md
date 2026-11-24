# Flow — where tests live and how they run

## Layout

```
last/
├── ai/tests/                          # pytest (test_api.py)
├── backend/services/
│   ├── gateway/tests/                 # rateLimit.test.ts
│   ├── auth-service/tests/            # tokens.test.ts, auth.test.ts
│   ├── email-service/tests/           # templates.test.ts, mailer.test.ts
│   └── media-service/tests/           # validation.test.ts
└── frontend/tests/                    # callSlice, authSlice, authApi,
                                        # streams, protocol, cn
```

Each service's `npm test` script lists its `tests/` files explicitly
(`tsx --test tests/<name>.test.ts ...`). There is no glob and no
root-level test runner — run the suite in the service you changed.

## How a test reaches the code

Tests import the module under test with a path relative to `tests/`:

- Backend (NodeNext, `.js` extensions): `../src/services/tokens.js`,
`../src/middleware/rateLimit.js`, `../src/signaling/validation.js`.
- Frontend (bundler resolution, `.ts` extensions):
`../src/store/callSlice.ts`, `../src/call/streams.ts`,
`../src/lib/cn.ts`.

The `src/` side never imports from `tests/` — the dependency runs
one way only.

## What the move changed mechanically

1. New `tests/` directory created in each of the five TypeScript
services (the AI service already had one).
2. Each `*.test.ts` was re-created under `tests/` with its imports
rewritten to the `../src/...` form, and the old copy beside the
source file was deleted. No test body changed.
3. Each `package.json` `test` script was repointed at `tests/`.

## Adding a test for the next feature

1. Write `<name>.test.ts` in the feature's service `tests/`
directory, importing from `../src/...`.
2. Add the file to that service's `npm test` script (or, for the AI
service, drop it in `ai/tests/` — pytest collects it).
3. Do not put test files under `src/` — they will not be found by
`npm test` and will be moved in the next cleanup.
