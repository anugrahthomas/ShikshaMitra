# Meeting creation & scheduling — how to run and check it

## Steps (user runs these)

1. Install and set up the new service:
     cd backend/services/meetings-service && npm install && npx prisma generate
   Expect: install succeeds; prisma generate writes the client.
   Copy .env.example to .env and set JWT_SECRET to the same value as
   the auth-service (the service refuses to start without it).
2. Restart everything (or run the new dev:all, which now includes it):
     npm run dev:all
   Expect: the meetings-service logs "listening on :4005"; the gateway
   logs normally; the auth-service restarts pick up the new token claims.
   The media-service restart picks up the meeting lookup.
3. Run the tests:
     cd backend/services/meetings-service && npm test
     cd backend/services/auth-service && npm test
     cd frontend && npm test
   Expect: meetings-service recurrence 8 + validation 12 tests pass;
   auth-service tokens suite passes with name/role in the payload;
   frontend meetingsDates 7 tests pass.
4. As a teacher account: open /meetings, create a meeting for 10 minutes
   from now with a password, and a weekly recurring one.
   Expect: both appear in Upcoming and on the calendar (dots on the days).
5. Copy the link of the password meeting, open it in a second tab.
   Expect: the link page shows the title and time; a wrong password is
   rejected; the right one unlocks Join.
6. Join the meeting in tab A (teacher), then in tab B (student account).
   Expect: tab A is host (People shows Host), tab B joins as student —
   even though the student joined after the host this time, try it the
   other way round too: student first, teacher second — the teacher
   still becomes host.
7. Cancel the meeting from the Meetings page, then try the link again.
   Expect: the link page says it was cancelled, and joining is refused.
8. Duplicate the recurring meeting.
   Expect: a copy appears with " (copy)" in the title and a new link;
   the edit form opens so the times can be changed.
