# Account role — how to run and check it

## Steps (user runs these)

1. Regenerate the Prisma client for the new field, then restart the
   auth-service and the frontend:
     cd backend/services/auth-service && npx prisma generate && npm run dev
     cd frontend && npm run dev
   Expect: prisma generate succeeds; both services start with no errors.
   The media-service needs no restart for this change.
2. Run the tests:
     cd backend/services/auth-service && npm test
     cd frontend && npm test
   Expect: auth-service profile suite 2 tests pass, auth suite still
   passes with the role included; frontend authSlice suite passes with
   the teacher fixture.
3. Set the role: log in, open the Dashboard, set "Join meetings as"
   to Teacher, save.
   Expect: "Profile saved." and the select still shows Teacher after a
   reload.
4. Two-tab check: join a room in tab A with the teacher account.
   Expect: tab A shows a Teacher badge in the header (and Host, as
   first joiner). Join the same room in tab B as a student account or
   guest.
   Expect: tab B shows no badge; People in tab A lists tab B as Student.
5. Change the role back to Student in the Dashboard, rejoin.
   Expect: the header badge is gone and the account joins as a student.
