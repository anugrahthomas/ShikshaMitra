# OAuth empty response — how to run and check it

## The fix (already applied)

  frontend/.env: VITE_API_URL=https://localhost:3000

## Steps to check it (user runs these)

1. Restart the Vite dev server (frontend). Vite reads .env only at
   startup — without this, nothing changes.
2. Restart the auth-service only if you also change PUBLIC_BASE_URL
   (see step 4).
3. Open https://localhost:5173/login and click "Continue with Google".
   Expect: the Google consent screen. The address bar should show
   https://localhost:3000/api/auth/oauth/google on the way out, not
   http. If you still see "didn't send any data", the Vite server was
   not restarted.
4. If Google answers redirect_uri_mismatch instead: the redirect URI
   is the second half of the same bug. In the auth-service .env set
   PUBLIC_BASE_URL=https://localhost:3000, restart the auth-service,
   and in the Google console make sure the registered redirect URI is
   https://localhost:3000/api/auth/oauth/google/callback — the http
   one from .env.example will not match. Same for GitHub:
   https://localhost:3000/api/auth/oauth/github/callback.
5. After the consent screen, expect: redirect back to the app, logged
   in as the Google account. Dashboard shows the Google link.

## Quick curl check (no browser needed)

  curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" https://localhost:3000/api/auth/oauth/google -k

Expect a 302 to accounts.google.com. A curl to the http URL instead
reproduces the original failure: the connection closes with no
response.
