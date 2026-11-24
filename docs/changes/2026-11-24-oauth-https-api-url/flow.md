# OAuth empty response — flow

## Before the fix

  Frontend on https://localhost:5173, gateway on https://localhost:3000
  (mkcert TLS both sides)
    |
    | Click "Continue with Google"
    |   OAuthButtons href = API_URL + /api/auth/oauth/google
    |   API_URL = http://localhost:3000 (frontend/.env)
    v
  Browser sends plain HTTP to a TLS port
    |
    | The gateway's HTTPS server cannot parse it — no TLS ClientHello,
    | so it closes the connection without any HTTP response.
    v
  Chrome: "localhost didn't send any data" (ERR_EMPTY_RESPONSE)
  The request never reaches the gateway, the proxy, or the auth-service.

## After the fix

  Click "Continue with Google"
    | href = https://localhost:3000/api/auth/oauth/google
    v
  Gateway (HTTPS) -> rate limit -> apiProxy -> auth-service :4002
    | googleEnabled() -> createOAuthState() -> 302 to Google
    v
  Google consent -> callback at {PUBLIC_BASE_URL}/api/auth/oauth/google/callback
    | exchange code, find-or-create, refresh cookie + access token
    v
  302 -> frontend /auth/callback -> logged in

## The same trap, one layer down

The redirect URI the auth-service sends to Google comes from
PUBLIC_BASE_URL (default http://localhost:3000). The browser now
arrives over https, so the registered redirect URI must be the https
one or Google rejects the callback with redirect_uri_mismatch. The
scheme has to agree at every hop: frontend origin, API_URL, gateway
listener, PUBLIC_BASE_URL, and the URI registered with the provider.
Any one hop on http while the rest are on https breaks the flow —
this time silently, at the TLS layer, before any application code runs.
