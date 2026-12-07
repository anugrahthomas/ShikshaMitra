# Auth Module 2 — fix the nuisances, complete user management

## The audit (what was wrong with auth)

Two real defects, found by reading the whole auth path end to end:

1. **Refresh race logged users out.** The frontend's reauth wrapper (in
   both authApi and meetingsApi) fired its own `/refresh` for every 401.
   When the 15-minute access token expired, two queries 401ing together
   each refreshed: the first rotated the refresh token, the second
   presented the revoked token and dispatched `loggedOut`. With two API
   slices querying on load, this was a matter of time.
2. **`requireAuth` dropped the role.** The auth-service middleware
   attached only `{ id, email }` from the token, so any admin route would
   have had to re-read the user from the DB to know the role.

Both are fixed in this change. Everything else audited clean: the OAuth
complete flow, the reset-password session wipe, the refresh rotation, the
in-memory OAuth state (single-instance limit, documented, unchanged).

## What Module 2 adds

- **Two-factor auth (TOTP).** Setup returns a secret + QR code (otpauth
  URL as a data-URL image); verify enables it and returns 10 single-use
  backup codes. The secret is AES-256-GCM encrypted in the DB (key
  derived from JWT_SECRET). Login for 2FA accounts stops at
  `{ twoFactorRequired, twoFactorToken }` and completes at
  `POST /login/2fa` with a TOTP code or a backup code. Disable needs the
  password, or a TOTP code for OAuth-only accounts.
- **Sessions & devices.** Refresh tokens now record device name
  (parsed from the user-agent), user-agent and IP at issue time.
  Dashboard lists live sessions with the current one flagged; revoke
  one, or log out everywhere else.
- **Account suspension / activation.** Teacher-only admin: user list +
  suspend/reactivate. Suspending revokes every session immediately; the
  access token dies at its next expiry (at most 15 minutes). Suspended
  users cannot log in, refresh, or complete OAuth.
- **Invitation-based registration.** Teachers invite by email as teacher
  or student; the invite email links to `/signup?invite=<token>`.
  A valid invitation pre-fills and locks the email, names the role, and
  the account starts email-verified. Invites last 7 days, single-use.
- **Bulk CSV import.** Teachers upload `name,email,role` (max 100 rows,
  header optional). New users get a verification email and set their
  password via Forgot password; existing emails and bad rows are
  reported, not silently dropped.
- **Phone verification.** Send a 6-digit code by SMS, verify it.
  The SMS provider is a clean interface: `dev` (logs the code — local
  testing only) or Twilio (`SMS_PROVIDER=twilio` + `TWILIO_*`).

## Files changed

Auth-service: prisma/schema.prisma (User status/phone/2FA fields,
RefreshToken device fields, new Invite model), package.json (otplib,
qrcode), .env.example (SMS settings), src/config.ts, src/index.ts
(new routers + multer error handling), src/middleware/requireAuth.ts
(name/role on req.user + requireTeacher), src/services/tokens.ts
(2FA token), src/services/session.ts (meta + list/revoke),
src/services/twoFactor.ts (new), src/services/sms.ts (new),
src/services/device.ts (new), src/store/userStore.ts (new fields +
invites + user list), src/routes/auth.ts (2FA login, suspension,
session meta, invites in signup), src/routes/oauth.ts (suspension +
session meta), src/routes/twoFactor.ts (new), src/routes/sessions.ts
(new), src/routes/phone.ts (new), src/routes/admin.ts (new),
tests/auth.test.ts (fixture + expectations), tests/twoFactor.test.ts
(new), tests/deviceAndImport.test.ts (new), README.md.
Email-service: src/templates.ts (invite template).
Frontend: src/store/authApi.ts (new endpoints + types),
src/store/authSlice.ts (2FA login guard), src/store/refreshToken.ts
(new, shared refresh mutex), src/pages/LoginPage.tsx (2FA step),
src/pages/SignupPage.tsx (invite prefill), src/pages/DashboardPage.tsx
(SecuritySettings + Manage users link), src/components/Auth/
SecuritySettings.tsx (new: 2FA, phone, sessions, connected accounts),
src/pages/AdminUsersPage.tsx (new, /admin/users), src/App.tsx,
tests/authSlice.test.ts (fixture).

## Limits

- Phone verification only sends real texts with Twilio credentials;
  the dev provider logs the code and cannot complete verification in
  production.
- Suspension takes up to 15 minutes to kill a live access token (the
  refresh path is blocked immediately).
- The admin surface is teacher-only for now; dynamic per-institution
  roles and permissions (Module 3) come after the tenancy decision.
- OAuth state is still an in-memory Map (single instance, lost on
  restart) — unchanged.
