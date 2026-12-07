# Audit fixes — how to run and check them

## Steps (user runs these, in order)

1. **Auth-service schema first — before restarting anything.**
   The new `RevokedRefreshToken` model (refresh-reuse detection, R3)
   means the Prisma client must be regenerated BEFORE the
   auth-service restarts — until then, refresh/logout/revoke paths
   will 500 with `prisma.revokedRefreshToken` undefined.
     cd backend/services/auth-service && npx prisma generate && npx prisma db push
   Expect: client regenerates, db push creates the new collection +
   indexes (emailVerificationTokenHash, passwordResetTokenHash,
   phoneVerificationCodeHash, googleId, githubId).
2. **Environment values to set or check** (in the real `.env` files,
   not the examples):
   - auth-service `.env`: set a real `EMAIL_SERVICE_API_KEY` (must
     match the email-service's key; the example now carries a
     placeholder that must be replaced). Copy `TOTP_ENCRYPTION_KEY`
     from `.env.example` ONLY if no user has 2FA enabled yet —
     setting it after 2FA is enabled under the legacy key breaks
     those users' TOTP secrets (they must re-run setup); there is no
     migration. If anyone already uses 2FA, leave it unset (legacy
     key + a startup warning).
   - gateway `.env`: set BOTH `TLS_KEY_PATH` and `TLS_CERT_PATH`, or
     NEITHER — exactly one now throws at startup. Set
     `CORS_ORIGIN=https://localhost:5173`.
   - media-service `.env`: set `CORS_ORIGIN=https://localhost:5173`
     to match the updated example.
   - email-service `.env`: a typo'd non-empty `EMAIL_API_PROVIDER`
     now throws at startup instead of silently disabling the
     provider — check the value.
3. **Install + test, per service** (no new dependencies were added
   anywhere, except nothing — the magic-byte sniff is manual and
   `@dnd-kit/react` was REMOVED from the frontend, so `npm install`
   in `frontend/` prunes it from the lockfile):
     cd backend/services/auth-service && npm test
     cd backend/services/email-service && npm test
     cd backend/services/gateway && npm test
     cd backend/services/media-service && npm test
     cd backend/services/meetings-service && npm test
     cd frontend && npm install && npm test && npm run build
     cd ai && python -m pytest
   Expect: all suites green. Note the frontend build now typechecks
   `tests/` too — if it surfaces a pre-existing test type error, that
   needs a follow-up. No suite has been run by the assistant.
4. **Restart everything** (or `npm run dev:all` from the root — it now
   also starts the AI service via `dev:ai`).

## Checks that matter (two-tab / end-to-end)

- **Invite email end to end:** as a teacher, invite an email as
  Teacher. Expect: the invite email arrives naming you as the inviter
  and the teacher role (previously nothing arrived at all).
- **Self-promotion closed:** as a student, try PATCH /me with
  `{"role": "teacher"}` (or the old Dashboard select, which is
  gone). Expect: the role does not change. As a teacher, change a
  user's role from Manage users. Expect: it changes; changing your
  own role is refused.
- **Owner is host:** student joins a scheduled meeting link first,
  then the teacher joins. Expect: the teacher becomes host (the
  student is demoted), with a role change shown in the room.
- **Mute-all state:** host mutes all in a two-tab call. Expect: the
  muted peer's mic button now shows off, and a short "muted everyone"
  notice appears.
- **Backup codes visible:** enable 2FA. Expect: the 10 backup codes
  (now `xxxxx-xxxxx`) are shown once after verifying.
- **Admin page:** open /admin/users logged out. Expect: redirect to
  /login, not a blank page.
- **Rate limiting:** the strict limiter is now per real client IP
  (trust proxy + X-Forwarded-For) — 20 logins from one machine no
  longer lock everyone else out.
- **Old recurring meeting:** a daily class started over 200 days ago
  still appears in Upcoming with future occurrences.
- **Scheduled meeting early join:** opening a meeting link before its
  start time is refused with "this meeting has not started yet".
- **Meetings-service down:** joining a scheduled meeting while the
  meetings-service is stopped is refused ("meetings-service
  unavailable") instead of silently admitting ad-hoc — deliberate.
