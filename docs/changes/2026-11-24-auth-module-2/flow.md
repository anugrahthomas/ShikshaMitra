# Auth Module 2 — flow

## The refresh race, before and after

  Before: token expires at 15:00
    | getMe 401s -> POST /refresh (rotates, new token A)
    | getMeetings 401s -> POST /refresh (presents the revoked token)
    |   -> 401 -> loggedOut. The user is kicked out mid-session.
    v
  After: token expires at 15:00
    | getMe 401s -> refreshAccessToken() starts the one in-flight refresh
    | getMeetings 401s -> refreshAccessToken() awaits the same promise
    |   -> both retry with token A. No logout.

## Two-factor login

  POST /login { email, password }
    | password ok, 2FA off -> { user, accessToken } (as before)
    | password ok, 2FA on  -> { twoFactorRequired: true, twoFactorToken }
    v
  Login page shows the code field
    |
  POST /login/2fa { twoFactorToken (5 min, purpose 2fa), code }
    | TOTP matches the encrypted secret, or a backup code matches and
    | is consumed (single-use) -> { user, accessToken } + refresh cookie
    v
  Logged in.

## Two-factor setup

  POST /2fa/setup -> { secret, otpauthUrl, qrDataUrl }
    | the secret is stored AES-encrypted immediately; 2FA stays OFF
    v
  User scans the QR in an authenticator app
    |
  POST /2fa/verify { code } -> TOTP matches -> enabled, backup codes
  returned once (10 codes, only hashes stored).

## Sessions

  Every login / refresh / OAuth login records deviceName (parsed from
  the user-agent), user-agent and IP on the refresh-token row.
    |
  GET /me/sessions -> the user's live rows, current one flagged
    | DELETE /me/sessions/:id -> revoke one (not the current one)
    | POST /me/sessions/revoke-others -> revoke all but the current one

## Suspension

  Teacher: PATCH /admin/users/:id/status { status: "suspended" }
    | status stored; all refresh tokens for that user deleted
    v
  The user cannot log in (403), cannot refresh (403, cookie cleared),
  cannot complete OAuth (403). A live access token keeps working until
  it expires (at most 15 minutes).

## Invitations

  Teacher: POST /admin/invites { email, role }
    | invite row created (token hash only), email sent with the link
    v
  /signup?invite=<token> -> GET /invites/:token/validate
    | valid -> email pre-filled and locked, role shown
    v
  POST /signup { ..., invite: <token> }
    | invite checked again (unused, unexpired, email matches)
    | -> account created verified, with the invited role; invite used

## CSV import

  Teacher: POST /admin/users/import (multipart .csv, max 100 rows)
    | parse name,email,role per row (header optional, quoted commas ok)
    | existing email -> skipped; bad row -> error with line number
    | new row -> account with a random unseen password + verification
    | email; the user sets a real password via Forgot password
    v
  Response: { created, skipped, errors }

## Phone verification

  POST /me/phone/send-code { phone } -> 6-digit code, hashed, 10-min
  expiry; smsProvider().send(phone, code)
    | SMS_PROVIDER=dev -> the code is logged (local testing only)
    | SMS_PROVIDER=twilio -> a real text (TWILIO_* in .env)
    v
  POST /me/phone/verify { code } -> hash matches -> phoneVerified
