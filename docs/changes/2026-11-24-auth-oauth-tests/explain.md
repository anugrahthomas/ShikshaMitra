# Auth audit + OAuth tests — explained

## Why the audit found so little to build

Auth was built in October as a complete vertical — backend, frontend,
and docs in one pass — and then left alone while the sprint moved to
calls and AI. Nothing regressed since; the 5 Nov work never touched
it. The audit read every file in the flow rather than assuming the
October handover was accurate, and the handover held: routes, store,
session handling, frontend pages, and env docs all agree with each
other. The only genuine gap was test coverage — OAuth was the one auth
surface with no tests, and the user's rule is that every feature ships
with tests.

## Why the OAuth tests stub fetch instead of hitting the providers

The exchange functions are thin wrappers over three HTTP calls (token,
profile, and for GitHub, emails). Testing them against the real
providers would need real credentials, real user consent, and network
access in the test run — slow, flaky, and credential-bound. Stubbing
fetch per test keeps the suite fast and deterministic while still
proving the logic that can actually break: the call order, the
endpoints hit, the fallback to the verified primary email, and the
failure modes (bad code, missing identity, no verified email). The
live check in working.md is the other half — it proves the real
providers accept the redirect URIs and the codes, which no unit test
can.

## Why link-by-email, and what it trusts

When an OAuth login arrives for an email that already has a password
account, the provider id is attached to that account instead of
creating a second one. That is the right behaviour for a single-user
app — one person, one account — but it trusts the provider's email
verification: Google's email_verified flag, and GitHub's verified
emails list. An unverified email from either provider never links or
creates an account. The one asymmetry is deliberate: Google returns
email_verified in the profile, GitHub returns it per email, so the
GitHub path filters for verified and prefers primary.

## Why the access token travels in the redirect URL

After the callback, the service redirects to the frontend with the
access token as a query param, and the callback page immediately
replaces the history entry so the token never lingers in the address
bar. It is short-lived (15 minutes) and the refresh token — the
long-lived credential — travels only in the httpOnly cookie. The
cleaner alternative would be a same-site cookie for the access token
too, but the token-in-URL handoff is the standard shape for an OAuth
callback into an SPA, and the exposure window is one redirect.
