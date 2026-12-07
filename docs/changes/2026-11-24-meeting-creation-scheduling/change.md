# Meeting creation & scheduling

## What changed

Meetings are now first-class: a teacher creates them, students join
from a link, and the room knows who the host is.

- **Instant meeting creation.** "Instant meeting" (Join page, teachers
  only; also on the Meetings page) creates a meeting that starts now
  and opens its shareable link page.
- **Scheduled meetings.** Title, description, start/end times, a
  timezone, an optional password. Listed on the Meetings page.
- **Recurring classes.** Daily, weekly or monthly, every N, ending never,
  after N occurrences, or on a date. Occurrences are expanded on read;
  editing or cancelling applies to the whole series.
- **Unique meeting IDs.** A 10-char code (58-char alphabet, no lookalike
  characters) is generated per meeting, unique in the DB. It is the room
  id and the last part of the link.
- **Secure meeting links.** `/m/<code>` — the code is unguessable, and an
  optional password adds a second gate on the link page.
- **Meeting calendar.** A month grid with dots on days that have
  meetings; click a day to filter. Upcoming and Past tabs.
- **Edit and cancel.** Owners edit (title, description, times, timezone,
  password, recurrence) and cancel (soft delete — the record stays in
  the past list). A cancelled meeting refuses new joins.
- **Duplicate.** Copies a meeting with a fresh code and " (copy)" in the
  title, and opens the edit form so the times can be adjusted.
- **Teacher-specific management.** Create, edit, cancel and duplicate
  need a teacher account, enforced server-side from the role claim on
  the access token. Students see the list and join.

## New service: meetings-service (:4005)

Owns the Meeting record (Prisma + Mongo, database `lastmeetings`).
Routes under /api/meetings via the gateway: list, public detail,
create, update, cancel, duplicate, verify-password. See its README.

## Supporting changes

- **Auth-service:** the access token now carries `name` and `role`
  claims (teachers get the claim on their next silent refresh; older
  tokens read as student). All sign sites pass the full User, so no
  call-site change was needed.
- **Gateway:** `/api/meetings` proxies to the meetings-service.
- **Media-service:** `join-room` accepts `meetingId`. When given, the
  meetings-service is asked for the meeting: cancelled refuses the
  join, scheduled requires sign-in, and the owner is host even if a
  student joined first. Lookup failure falls back to ad-hoc rules.
- **Frontend:** Meetings page (/meetings), link page (/m/:code),
  meetingsApi (RTK Query, same silent-refresh pattern as authApi),
  date helpers in src/meetings/dates.ts. Join page gains an instant
  meeting button for teachers and a link to Meetings.

## Files changed

Auth-service: src/services/tokens.ts, tests/tokens.test.ts.
Gateway: src/config.ts, src/index.ts. Root: package.json (dev/test
scripts for the new service).
Media-service: src/config.ts, src/signaling/socket.ts, README.md.
Meetings-service (new): package.json, tsconfig.json, .env.example,
prisma/schema.prisma, README.md, src/config.ts, src/logger.ts,
src/db.ts, src/auth.ts, src/index.ts, src/validation.ts,
src/services/codes.ts, src/services/recurrence.ts,
src/store/meetingStore.ts, src/routes/meetings.ts,
tests/recurrence.test.ts, tests/validation.test.ts.
Frontend: src/store/meetingsApi.ts, src/store/index.ts, src/App.tsx,
src/meetings/dates.ts, src/pages/MeetingsPage.tsx,
src/pages/MeetingLinkPage.tsx, src/pages/JoinPage.tsx,
src/pages/CallPage.tsx, src/call/engine.ts,
tests/meetingsDates.test.ts.

## Limits

- Passwords gate the join flow, not the SFU: anyone who already knows
  the direct room URL can join, same as ad-hoc room codes today.
- Recurrence steps are fixed UTC steps; across a daylight-saving change
  the local wall-clock time shifts by an hour.
- Edit/cancel apply to the whole series; no per-occurrence edit.
- Any signed-in user can list meetings — there is no enrolment yet;
  the link and the optional password gate joining.
- No email invites or calendar (.ics) export yet.
