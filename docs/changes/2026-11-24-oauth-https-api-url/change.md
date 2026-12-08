# OAuth empty response — VITE_API_URL was http, gateway is https

## The bug

Clicking "Continue with Google" navigated to
http://localhost:3000/api/auth/oauth/google and Chrome reported
"localhost didn't send any data" (ERR_EMPTY_RESPONSE) — no Google
consent screen, no error page, nothing.

## Root cause

The gateway serves HTTPS on :3000 (mkcert TLS, shared with the Vite
dev server). The frontend .env had the two gateway URLs split across
schemes:

- VITE_MEDIA_URL=https://localhost:3000 (correct — calls worked)
- VITE_API_URL=http://localhost:3000 (wrong)

The OAuth buttons link to API_URL, so the click sent a plain-HTTP
request at a TLS port. A TLS server cannot parse plain HTTP: it closes
the connection without any HTTP response, and Chrome reports that as
"didn't send any data". The same breakage affected every auth API call
(login, signup, /me) — they all use the same API_URL — but the OAuth
button is where it showed up as a full-page error instead of a failed
fetch.

## The fix (one line)

- frontend/.env: VITE_API_URL=http://localhost:3000 changed to
  VITE_API_URL=https://localhost:3000. Verified by reading the file
  back. No code changed; no service changed.

## Still to do (user steps, not code)

- Restart the Vite dev server. Vite reads .env only at startup, so
  the fix does nothing until then.
- The redirect URI has the same http/https trap one layer down: the
  auth-service builds it from PUBLIC_BASE_URL, which defaults to
  http://localhost:3000. Set PUBLIC_BASE_URL=https://localhost:3000 in
  the auth-service .env and restart the auth-service, and make sure
  the URI registered in the Google/GitHub consoles is the https one:
  https://localhost:3000/api/auth/oauth/google/callback (and the github
  equivalent). If the registered URI is the http one, Google rejects
  the callback with redirect_uri_mismatch after this fix.

## Follow-up (same day, after the first fix)

The user got past Google consent, and the callback came back to
http://localhost:3000/api/auth/oauth/google/callback and died with the
same ERR_EMPTY_RESPONSE. That URL proves PUBLIC_BASE_URL is still http
in the real .env: the auth-service builds the redirect URI from it,
Google sends the user back to the http address, and the browser again
speaks plain HTTP to the TLS gateway. Same trap, second hop. The fix
is the same shape: PUBLIC_BASE_URL=https://localhost:3000 in the
auth-service .env (plus FRONTEND_URL=https://localhost:5173, the
post-login redirect target, which would fail the same way one step
later), restart the auth-service, and register the https redirect URI
in the Google and GitHub consoles. The .env.example was also fixed:
PUBLIC_BASE_URL, FRONTEND_URL, CORS_ORIGIN, and both redirect-URI
comments were all still http — the example itself was telling the user
to register the wrong URI. The pasted callback URL is dead now: the
code is single-use and minutes-lived, so the flow must start fresh
from the login page.
