# Classroom role comes from the account

## What changed

The teacher/student selector on the join screen is gone. The role is
now part of the account: a teacher account joins as teacher, everyone
else as student, with no choice to make at join time. Guests (no
account) join as student.

## Account role

- New `role` field on the auth-service User: "teacher" or "student",
  default "student". Stored in Mongo via the Prisma schema; rows
  created before this change read back as student.
- `publicUser` (and therefore /me, login, signup responses) now
  includes the role, so the frontend always knows it.
- PATCH /me accepts `role` (teacher/student only; anything else is a
  400). The Dashboard profile form has a "Join meetings as" select
  that saves with the rest of the profile.
- The media-service join flow is unchanged: it still takes teacher or
  student on join-room, and the first joiner still becomes host. The
  only change is where the value comes from — the account, read from
  the store at join time, instead of a dropdown.

## Files changed

Auth-service:
- prisma/schema.prisma: `role String @default("student")` on User.
  Needs `npx prisma generate` after the change (runbook step 1).
- src/store/userStore.ts: `role` on the User interface, carried through
  in toUser (old rows default to student), accepted in updateUser.
- src/routes/auth.ts: publicUser includes the role.
- src/routes/profile.ts: profileSchema accepts role (exported for the
  test); PATCH /me writes it.
- tests/auth.test.ts: role in the publicUser fixture and expectations.
- tests/profile.test.ts (new): 2 tests as written (unrun) — role
  accepted, non-teacher/student rejected.

Frontend:
- src/store/authApi.ts: `role` on the User type; updateMe accepts it.
- src/pages/DashboardPage.tsx: "Join meetings as" select in the
  Profile section, saved with the profile.
- src/pages/JoinPage.tsx: the role selector is removed; join sends
  only the name again.
- src/pages/CallPage.tsx: classroomRole is read from the logged-in
  account (`store.getState().auth.user?.role ?? "student"`) at join.
- tests/authSlice.test.ts: fixture user is a teacher; the role is
  asserted to flow through setCredentials.

## Limits

- The role is set in the Dashboard profile only; the signup form does
  not ask for it yet, so a new teacher account starts as student until
  changed in the profile.
- The account role decides the join role, but the in-call host is
  still the first joiner: a teacher who joins second is a teacher,
  not the host. The host can promote them to co-host from People.
