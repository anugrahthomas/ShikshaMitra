# Auth audit + OAuth tests — how to run and check it

## Tests (written, unrun — run these first)

  cd backend/services/auth-service
  npm test                    # 21 tests (8 old + 13 new)

## Credential setup (user only — the assistant cannot do this)

1. Google — console.cloud.google.com/apis/credentials, create an OAuth
   client ID, type "Web application", and register this redirect URI:
   http://localhost:3000/api/auth/oauth/google/callback
2. GitHub — github.com/settings/developers, "OAuth Apps", new app, and
   register this callback URL:
   http://localhost:3000/api/auth/oauth/github/callback
3. Put the four values in backend/services/auth-service/.env:
   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GITHUB_CLIENT_ID,
   GITHUB_CLIENT_SECRET. Restart the auth-service.

Until step 3 is done, GET /api/auth/oauth/google returns 503 "google
 oauth not configured" — that is the expected behaviour, not a bug.

## Live check (after credentials)

Services running: frontend :5173, gateway :3000, auth-service :4002,
email-service :4003, MongoDB.

Google signup:
1. Open http://localhost:5173/signup, click "Continue with Google".
2. Expect: Google consent screen, then a redirect back to the app,
   logged in as the Google account. Dashboard shows the Google link.
3. Log out, click "Continue with Google" again. Expect: straight back
   in, same account — no duplicate user created.

GitHub signup:
4. Same flow with "Continue with GitHub". Expect: GitHub authorize,
   then logged in. If the GitHub email is private, the service falls
   back to the verified primary email from /user/emails.

Linking:
5. Sign up with email + password first, verify, log out, then sign in
   with Google using the same email. Expect: one account, Dashboard
   shows both the password login and the Google link (providers.google
   true). No second user is created.

Email verification (needs a mail provider in the email-service):
6. Sign up with email + password. Expect: a verification email arrives;
   the link marks the account verified and the dashboard shows it.

## If it does not work

- 503 on the OAuth button: credentials are missing from .env — see
  the setup steps above.
- Google/GitHub reject the redirect: the redirect URI registered in
  the provider console must match exactly, including the /api/auth
  prefix and the :3000 port.
- "invalid oauth state" on callback: the state is single-use with a
  10-minute expiry — a stale tab or a double-click on the button can
  trigger it. Start the flow again from the login page.
- Callback lands on /login: the auth-service could not exchange the
  code (bad client secret, or the code expired). Check the
  auth-service logs for the exchange error line.
