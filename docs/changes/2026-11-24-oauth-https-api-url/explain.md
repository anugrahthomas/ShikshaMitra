# OAuth empty response — explained

## Why "didn't send any data" and not a normal error

Every other failure in this flow produces an HTTP status: 503 when
credentials are missing, 502 when the auth-service is down, 400 when
the redirect URI mismatches. "Didn't send any data" means no HTTP
response existed at all — the TCP connection was accepted and then
closed. That is the signature of a protocol mismatch at the TLS
layer: plain HTTP spoken to an HTTPS port (or the reverse). Once the
symptom is read that way, the suspect list shrinks to one thing — the
scheme of the URL — and the frontend .env gave it away in one line:
VITE_MEDIA_URL was https while VITE_API_URL was http, against the
same :3000 gateway.

## Why the two URLs drifted apart

The media URL was updated to https when the LAN TLS fix landed (calls
need wss through the gateway, so the media path had to move first).
The API URL was never updated in the same pass — login and signup
still worked at the time, or were not re-tested after the TLS change,
so the stale http value sat unnoticed until the OAuth button exposed
it. OAuth exposes it first because it navigates the whole page to the
URL, where the failure is a blank browser error; the same wrong scheme
in a fetch call fails quietly in the console instead.

## Why the fix is in the frontend .env, not the gateway

The gateway serving HTTPS is correct and intentional — the frontend
is HTTPS, and the gateway config itself says TLS is needed so
browsers do not block API calls as mixed content. Downgrading the
gateway to HTTP would break the media path that already works. The
wrong value was the client's: one env line pointing at the right host
and port with the wrong scheme.

## The lesson for the next provider

Whenever a new external callback is added (or the dev URL changes),
check the scheme at all five hops: the page origin, the API base URL,
the gateway listener, PUBLIC_BASE_URL, and the URI registered with
the provider. They must all agree. A mismatch at the first hop fails
silently with no data; a mismatch at the last hop fails loudly with
redirect_uri_mismatch. Both are the same bug in different clothes.
