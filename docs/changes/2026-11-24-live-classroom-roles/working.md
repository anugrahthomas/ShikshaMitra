# Live Classroom roles — how to run and check it

## Steps (user runs these)

1. Restart the media-service and the frontend (no new dependency):
     cd backend/services/media-service && npm run dev
     cd frontend && npm run dev
   Expect: both start with no errors.
2. Run the tests:
     cd backend/services/media-service && npm test
     cd frontend && npm test
   Expect: media-service roles suite 12 tests pass; frontend roles
   suite 3 tests pass and callSlice 18 tests pass.
3. Two-tab role check: open a room in tab A (first joiner).
   Expect: tab A shows a Host badge in the header. Join the same room
   in tab B as a student.
   Expect: tab B shows no badge; tab A's People panel lists the
   student with a Student badge.
4. Host powers check (tab A, People panel):
   - Change tab B to Teacher from the role selector.
     Expect: tab B's header gains a Teacher badge.
   - Unmute in tab B, then Mute all in tab A.
     Expect: tab B's mic flips to muted; one tap in tab B unmutes.
   - Lock the meeting in tab A, then try a third tab.
     Expect: the third tab fails to join with "meeting is locked".
     Unlock, and the third tab joins.
   - Remove tab B from tab A.
     Expect: tab B shows the "Meeting over — removed" screen.
   - Rejoin tab B, then End meeting in tab A.
     Expect: both tabs show the "Meeting over" screen.
5. Host-leaves check: host in tab A leaves while tab B (teacher) and
   tab C (student) stay.
   Expect: tab B is promoted to host (Teacher badge becomes Host) and
   tab C sees the role change in People.
6. Negative checks: as a student in tab B, open People.
   Expect: no Mute all / Lock / End meeting buttons and no role
   selector or Remove on any row.
