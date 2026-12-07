# Meeting creation & scheduling — flow

## Creating

  Teacher: Meetings page -> New meeting (or Join page -> Instant meeting)
    | form: title, description, start/end, timezone, password, recurrence
    v
  POST /api/meetings (Bearer, role teacher)
    | meetings-service validates (zod), hashes the password, generates
    | the 10-char code, stores the Meeting (Mongo, lastmeetings)
    v
  Response: { meeting, link: <frontend>/m/<code> }
    | teacher shares the link

## Joining

  Anyone with the link: /m/<code>
    | GET /api/meetings/:code (public) -> title, time, hasPassword
    v
  Password set? -> verify-password -> wrong: 401, right: unlock
    | no password -> straight to Join
    v
  /room/<code> with state { name, meetingId: code }
    | CallPage reads the account role, engine sends join-room
    | { roomId: code, meetingId: code, token, role }
    v
  Media-service: fetchMeeting(code) at the meetings-service
    | cancelled -> "this meeting was cancelled"
    | no token -> "this meeting requires sign-in"
    | token sub == ownerId -> host (even if others are already in)
    | else -> asked role (teacher/student), first joiner host only
    | when the lookup fails -> ad-hoc rules (first joiner host)
    v
  Room id == meeting code, so the same link works for every occurrence
  of a recurring class.

## Listing (Meetings page)

  GET /api/meetings?from&to (Bearer, any signed-in user)
    | the service expands each meeting's recurrence into occurrences
    | inside the window and returns meetings with occurrences
    v
  Frontend flattens to rows, splits Upcoming (start >= now, not
  cancelled) / Past (start < now, or cancelled), groups by local day
  for the month-grid dots; clicking a day filters the list.

## Managing (owner only)

  Edit    PATCH /:code -> title/description/times/timezone/password/recurrence
  Cancel  DELETE /:code -> status cancelled (record kept for Past)
  Copy    POST /:code/duplicate -> fresh code, " (copy)" title
  All three check ownerId == token sub; create additionally needs the
  teacher role claim.
