# Audit fixes — flow

## The four cross-service contracts (how the halves meet)

  Auth-service                      Gateway
    | app.set("trust proxy", 1)       | appends X-Forwarded-For on
    | req.ip is now the real client IP  | every proxied request
    v                               v
  Strict limiter (20/15min) is per real IP again, not one shared
  bucket. Session IPs recorded are the client's, not the gateway's.

  Auth-service OAuth                 Frontend callback
    | 302 to /auth/callback            | reads location.hash
    |   #accessToken=<token>             | (never the query string)
    | suspended -> /login?error=         | awaits getMe before
    |   account_suspended                | navigating; shows a
    | exchange failure ->                | failure state on error
    |   /login?error=oauth_failed         |
    v                                v
  The bearer token never appears in a URL query string, so it never
  lands in browser history, server logs, or referrers.

  Media-service chat upload          Frontend sendChatFile
    | Authorization: Bearer <token>    | sends the token when
    |   -> verify JWT, sub is the      | logged in (from store
    |   uploader; token user must be   | state, same source as
    |   a peer of the room             | the RTK Query baseQuery)
    | no token (guest) -> socketId     |
    |   in-room check (as before)      |
    v                                v
  Logged-in uploads are attributed to the account, not to a
  client-supplied socket id. Guests keep the old check.

  Auth-service role endpoint         Frontend AdminUsersPage
    | PATCH /admin/users/:id/role      | per-user role select
    |   teacher-only, self-change      | calls setUserRole
    |   blocked, returns { user }      | (invalidates AdminUsers)
    v                                v
  The Dashboard "Join meetings as" select is gone (read-only role
  text instead) — the admin page is now the only place roles change.

## Join flow after BE-B4 / BE-B5 / BE-B6 / BE-G16

  Client emits join-room { roomId, meetingId?, role? (ignored) }
    |
  Token verified -> role = token role (teacher/student); no token ->
  student. First peer is host, unless the meeting owner joins.
    |
  meetingId present?
    | yes -> must equal roomId, else "meetingId must match roomId"
    |   fetch meeting: 404 -> ad-hoc rules (unknown code)
    |   network/5xx/timeout -> "meetings-service unavailable"
    |   cancelled -> "this meeting was cancelled"
    |   scheduled + now < startAt -> "this meeting has not started"
    |   scheduled + no token -> "this meeting requires sign-in"
    |   owner joins -> demote current host, promote owner,
    |     broadcast role-changed
    v
  Join proceeds with the derived role.

## Refresh-token reuse detection (R3)

  POST /refresh { revoked/rotated token }
    |
  Token hash not among live tokens -> look in RevokedRefreshToken
    | hit -> the token was already rotated: revoke the WHOLE family
    |   (all refresh tokens for that user), log a warning, 401
    | miss -> plain 401 (unknown or expired token)
    v
  A stolen token replayed in parallel with the legitimate user now
  burns every session instead of silently working.

## Recurrence fast-forward (BE-B7)

  expandRecurrence(startAt, rule, from, to)
    |
  index = firstIndexAtOrAfter(from)   <- arithmetic for daily/weekly,
    |                                  stepping for monthly
  collect occurrences from that index until count / until / to /
  or 200 RETURNED occurrences
    v
  A daily series started 300 days ago returns indices 300+ instead
  of exhausting the cap on indices 0-199 and returning nothing.

## Rate limiting, per mount (gateway nit)

  Before: one 120/min/IP limiter fronted /api/media, /api/auth,
  /api/email, /api/meetings — media traffic could starve auth.
  After: one limiter instance per mount (media, auth, email,
  meetings, default), each with its own store namespace.
