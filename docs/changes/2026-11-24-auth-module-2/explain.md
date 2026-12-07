# Auth Module 2 — explained

## Why the refresh needed a mutex

Refresh-token rotation is safe only if exactly one refresh happens per
token. The old code let every 401ing query refresh on its own, so two
queries expiring together raced: the winner rotated the token, the loser
presented a dead token and the app logged the user out. The fix is one
shared in-flight promise (`src/store/refreshToken.ts`): the first 401
starts the refresh, every concurrent 401 awaits the same one, and all of
them retry with the new token. It lives in its own module because both
API slices need it, and it reads the API URL from the environment itself
— importing it from authApi would be a cycle that crashes on the
uninitialized binding.

## Why 2FA is a two-step login, not a second password field

The password step and the code step must be separable: after the
password passes, the server hands back a short-lived token (5 minutes,
`purpose: "2fa"`) that proves only that the password was right. The
code step exchanges it for a real login. That keeps the password out of
the second request and gives the 2FA token a narrow, expiring purpose —
it can never be used as an access token. Backup codes are the recovery
path: ten codes, hashed, each consumed on use, so a leaked code is
useless after the first login.

## Why the TOTP secret is encrypted

A TOTP secret in plain text in the database is a standing credential:
anyone who reads the users collection can generate codes forever. The
secret is AES-256-GCM encrypted with a key derived from JWT_SECRET, so
a database read alone yields nothing usable. The tradeoff is honest:
rotating JWT_SECRET invalidates stored secrets (users re-run setup),
which is the correct behaviour for a key compromise anyway.

## Why suspension revokes sessions but not the access token

Access tokens are stateless — the server cannot reach into a browser
and kill one. Revoking every refresh token is the immediate lockout:
the user cannot mint a new access token, and the live one dies within
15 minutes. The alternative (a database check on every authenticated
request) would trade away the whole point of a stateless token. For a
classroom product, a 15-minute tail on a suspended account is the right
trade.

## Why invitations start verified

An invitation link is sent to the inbox it names, so opening it proves
control of that email address — the same thing email verification
proves. Making the invited account verified from the start removes a
redundant step, and the invite itself is single-use with a 7-day
expiry, so a forwarded link cannot be reused.

## Why imported users get a random unseen password

Bulk import must never put a known password in a CSV or an email.
Each imported account gets a random password nobody knows, a
verification email, and the normal Forgot-password flow to set a real
one. The import report names every skipped and failed row, so nothing
fails silently.

## Why phone verification has two providers

Real SMS needs paid credentials (Twilio) that do not exist yet. The
provider interface keeps the sending code identical either way: the
`dev` provider logs the code so the flow can be tested end to end
locally, and switching to Twilio is one env var plus three secrets.
The dev provider is deliberately loud about being dev-only, and the
send-code route fails closed (502) when the configured provider
cannot send.
