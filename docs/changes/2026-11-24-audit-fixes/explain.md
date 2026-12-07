# Audit fixes — explained

## Why the client must never decide its own role

Two blockers had the same root cause: the server trusted the client
about who the user is. PATCH /me let any student write `role:
"teacher"` into their own account, and the media-service let any
socket — including a guest with no token at all — join a room as
`teacher` and mute, remove, and lock people. Both are fixed the same
way: the role comes from the verified JWT, and only a teacher (via an
admin-only route) can change someone else's role. The Dashboard select
that let users pick their own role is gone for the same reason — it was
the same hole with a nicer UI. The tradeoff is honest: a brand-new
empty system has no teacher to promote the first one, so the first
account's role is a bootstrap question for the user, not something the
code silently decides.

## Why the token moved from the query string to the fragment

The OAuth callback put the bearer token in the URL query string
(`?accessToken=...`). Query strings are logged by servers and proxies,
kept in browser history, and sent as referrers to any third-party
resource the page loads. A fragment (`#accessToken=...`) is never sent
to a server at all — it stays in the browser, and the callback page
reads it from `location.hash`. Same redirect, same token, no new flow.

## Why refresh-token reuse now burns the whole family

Rotation alone does not detect theft: if an attacker copies a refresh
token, both the attacker and the legitimate user can keep refreshing in
parallel, each rotation silently invalidating the other's token. The
fix keeps revoked token hashes (new `RevokedRefreshToken` collection)
so a replayed token is recognisable — and the response is to revoke
every session for that user, not just the one token. That is the
standard answer to token theft: the legitimate user gets logged out
everywhere and notices, instead of the attacker quietly persisting.
The cost is a schema change, which is why `prisma generate` + `db
push` must run before the auth-service restarts.

## Why the meeting lookup now fails closed

The old code treated every lookup failure the same — 404, 500,
timeout, connection refused all meant "fall back to ad-hoc rules".
That made a meetings-service outage invisible: cancelled meetings
became joinable and scheduled meetings joinable without sign-in. The
fix distinguishes the two cases. A 404 means the code does not exist,
so ad-hoc rules are correct. Anything else means "I cannot tell you
whether this meeting is cancelled", and the only safe answer is to
refuse. The visible cost is real: while the meetings-service is down,
scheduled meetings cannot be joined at all. That is the point — a loud
failure beats a silent wrong admission.

## Why email verification is documented, not enforced

The audit found `emailVerified` is never checked anywhere, so
verification is cosmetic. Gating on it now would be the wrong fix:
mail delivery was itself broken until this change (empty API key,
invite template missing), so enforcement would lock out legitimate
users for an infrastructure reason. The README now says plainly that
verification is cosmetic and enforcement is a follow-up once mail is
proven reliable. The same section notes the two account-existence
leaks (signup 409, login's "use OAuth login" message) so they are a
conscious choice, not an oversight.

## Why the TOTP key moved off JWT_SECRET

The 2FA secret was encrypted with a key derived from JWT_SECRET, so
rotating the JWT secret — a routine incident response — would silently
brick every user's authenticator setup. The new `TOTP_ENCRYPTION_KEY`
is a dedicated, documented non-rotatable secret. Existing users stay on
the legacy key until they re-run setup, which is why adopting the new
key is a deliberate step in the runbook, not an automatic switch.

## Why the recurrence cap counts returned rows, not iterations

The old expansion walked from occurrence 0 and stopped after 200
iterations. For a daily series that is fine for the first 200 days and
then the meeting silently disappears from every list — the worst kind
of bug, because the data is still there and the UI just stops showing
it. Fast-forwarding to the first occurrence in the requested window
keeps the cap as a bound on work and output, not on the age of the
series.

## Why the frontend build never caught the parameter properties

Vite's dev server transpiles with esbuild, which strips types without
checking them, so `constructor(private opts ...)` worked fine in dev
for months. `npm run build` runs `tsc -b` first, and
`erasableSyntaxOnly` rejects parameter properties because they are not
 erasable syntax. The fix removes the syntax instead of the flag, and
the build now also typechecks `tests/`, so the next such drift fails
loudly instead of hiding until release.
