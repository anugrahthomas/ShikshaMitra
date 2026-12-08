# Meetings-service (:4005)

Instant, scheduled and recurring meetings for the Live Classroom.
Owns the Meeting record; the media-service owns the live room, and the
room id for a scheduled meeting is the meeting code.

## Setup

```sh
cp .env.example .env   # JWT_SECRET must match the auth-service
npm install
npx prisma generate
npm run dev
```

Mongo runs on the same server as the auth-service database, in its own
database `lastmeetings` (see `DATABASE_URL`). Production uses a Docker
image for Mongo, same as the auth-service.

## API (all under /api/meetings, via the gateway on :3000)

| Route | Auth | What it does |
| --- | --- | --- |
| GET /health | — | liveness |
| GET / | Bearer | list meetings with occurrences in [from, to]; `mine=true` for my own, `status=scheduled\|cancelled\|all` (default all) |
| GET /:code | — | public detail (link page + media-service host lookup) |
| POST / | Bearer + teacher | create (instant or scheduled) |
| PATCH /:code | Bearer + teacher + owner | edit title/description/times/timezone/password/recurrence |
| DELETE /:code | Bearer + teacher + owner | cancel (soft delete) |
| POST /:code/duplicate | Bearer + teacher + owner | copy with a fresh code |
| POST /:code/verify-password | — | check the meeting password before joining (10 attempts / 15 min per IP + code, then 429) |

## Model

- **code** — 10 URL-safe chars, unique. The room id and the last part of
  the shareable link (`/m/<code>`). 57^10 combinations (57-char alphabet:
  lowercase 25 + uppercase 24 + digits 8): guessing a live code is not
  feasible.
- **type** — `instant` (starts now, no end) or `scheduled`.
- **status** — `scheduled` or `cancelled`. Cancel keeps the record so it
  still shows in the past list.
- **startAt / endAt** — UTC instants. **timezone** is the creator's IANA
  zone, kept for display; times are shown in each viewer's local zone.
- **passwordHash** — bcrypt hash of the optional meeting password.
- **recurrence** — JSON `{ freq: daily|weekly|monthly, interval, count?, until? }`.
  Occurrences are expanded on read, never stored as rows.

## Design notes and limits

- **Teacher-only management.** Creating, editing, cancelling and
  duplicating need a Bearer token whose `role` claim is `teacher`
  (the claim rides on the auth-service access token; a teacher's token
  picks it up on the next silent refresh). Students can list and join.
  Any signed-in user can list meetings — there is no enrolment concept
  yet; the link and the optional password gate joining.
- **Host by owner.** When a meeting is joined with its `meetingId`, the
  media-service asks this service for the meeting and makes the owner
  the host even if a student joined first (the current host is demoted
  to their account role). A cancelled meeting refuses new joins, as does
  a scheduled meeting that has not started yet. An unknown code falls
  back to first-joiner-is-host; if this service is unreachable the
  media-service refuses the join instead of falling back.
- **Listing takes the newest 500 rows** (re-sorted ascending in memory)
  so old meetings cannot crowd the newest ones out, and `status` keeps
  cancelled meetings out of upcoming queries.
- **Recurrence fast-forwards** to the first occurrence at or after the
  window, so a daily series that started over 200 days ago still shows
  its upcoming occurrences; the 200 cap applies to returned occurrences.
- **Passwords gate the join flow, not the SFU.** The link page verifies
  the password before sending the user into the room. The room code
  itself is the real secret; anyone who already knows the direct room
  URL can still join, same as today's ad-hoc room codes.
- **Recurrence is UTC-stepped.** Daily adds 24h, weekly 7 days, monthly
  calendar months (Jan 31 recurs on Feb 28). Across a daylight-saving
  change the local wall-clock time shifts by an hour.
- **Edit/cancel apply to the whole series.** There is no per-occurrence
  edit or cancel yet.
- **until is an instant, inclusive.** A date picked in the UI is sent
  as the end of that day so occurrences on the day itself are included.
- **Verify-password is rate-limited in-service** (10 attempts / 15 min
  per IP + code, then 429), because direct access to :4005 bypasses the
  gateway's rate limiter; the code is unguessable, so the password is a
  second gate, not the only one.
- **Instant meetings** cannot carry `endAt` or `recurrence` (rejected at
  create time), and PATCH rejects moving `startAt` into the past or
  setting a 1–3-char password (empty clears it, 4+ sets it).
