# Change — tests live in tests/ directories (5 Nov 2026)

## What changed

All TypeScript test files moved out of `src/` into one `tests/`
directory per service. No test was added, removed, or changed in
behaviour — only the location and the import paths to the code under
test. The AI service already had `ai/tests/`; it is unchanged.

## The move (12 files)

| From | To |
| ---- | -- |
| `backend/services/gateway/src/middleware/rateLimit.test.ts` | `backend/services/gateway/tests/rateLimit.test.ts` |
| `backend/services/auth-service/src/services/tokens.test.ts` | `backend/services/auth-service/tests/tokens.test.ts` |
| `backend/services/auth-service/src/routes/auth.test.ts` | `backend/services/auth-service/tests/auth.test.ts` |
| `backend/services/email-service/src/templates.test.ts` | `backend/services/email-service/tests/templates.test.ts` |
| `backend/services/email-service/src/mailer.test.ts` | `backend/services/email-service/tests/mailer.test.ts` |
| `backend/services/media-service/src/signaling/validation.test.ts` | `backend/services/media-service/tests/validation.test.ts` |
| `frontend/src/store/callSlice.test.ts` | `frontend/tests/callSlice.test.ts` |
| `frontend/src/store/authSlice.test.ts` | `frontend/tests/authSlice.test.ts` |
| `frontend/src/store/authApi.test.ts` | `frontend/tests/authApi.test.ts` |
| `frontend/src/call/streams.test.ts` | `frontend/tests/streams.test.ts` |
| `frontend/src/call/protocol.test.ts` | `frontend/tests/protocol.test.ts` |
| `frontend/src/lib/cn.test.ts` | `frontend/tests/cn.test.ts` |

Every moved file's imports were updated from beside-the-source paths
(`./tokens.js`, `../middleware/rateLimit.js`) to `tests/`-relative
paths (`../src/services/tokens.js`, `../src/middleware/rateLimit.js`).
The old files were deleted — no duplicates remain.

## Scripts updated

Each service's `npm test` now points at its `tests/` directory:

- gateway: `tsx --test tests/rateLimit.test.ts`
- auth-service: `tsx --test tests/tokens.test.ts tests/auth.test.ts`
- email-service: `tsx --test tests/templates.test.ts tests/mailer.test.ts`
- media-service: `tsx --test tests/validation.test.ts`
- frontend: `tsx --test tests/callSlice.test.ts tests/authSlice.test.ts tests/authApi.test.ts tests/streams.test.ts tests/protocol.test.ts tests/cn.test.ts`

`npm test` commands are unchanged — only the file paths inside them.

## What did not change

- No `tsconfig.json` was touched. The backend configs include only
`src` (with `rootDir: "src"`), and the frontend app config includes
only `src`, so `npm run build` does not typecheck `tests/` — the
suites are run by tsx, which strips types without checking them.
That was already true in practice for the test files' dynamic
imports; it is now explicit. See explain.md.
- The two earlier test docs (`2026-11-05-tests-alongside-features`,
`2026-11-05-backend-frontend-tests`) had their file paths updated
to the new locations.

## Verification status

- Files written/moved/deleted on the Mac by the assistant;
nothing installed or run (files-only access). The user runs the
five suites (see working.md). Expected counts are unchanged:
gateway 2, auth-service 8, email-service 8, media-service 4,
frontend 23, AI 9 (pytest).
