# Working — Waiting Room & Access Control

Runbook for this change. Nothing here has been run on the Mac yet — every test below is written but unrun, and the combined tree has not been compiled since the four builders edited the same shared files.

## 1. Database (meetings-service) — do this FIRST, before restarting it

The Meeting model gained two fields (requireHostFirst, preventDuplicates). The generated Prisma client must pick them up or the service will not typecheck.

Run in backend/services/meetings-service:

npx prisma generate && npx prisma db push

Healthy output: Prisma Client generated, and db push reports the changes applied (Mongo is schemaless, so this is a client + index sync, not a table migration). If db push reports no changes, that is fine — the fields are new on the model and the client generation is the part that matters.

No new env vars, no new dependencies, no other service needs prisma work.

## 2. Restart everything

Restart the meetings-service, the media-service, and the frontend (dev:all from the project root covers all services). No new dependency was added by this change, so no npm install is needed anywhere.

## 3. Tests and build

Run npm test in the meetings-service (38 new tests), the media-service (75 new), and the frontend (29 new), plus npm run build in the frontend. The frontend build is the real merge check: four builders edited socket.ts, validation.ts, protocol.ts, engine.ts, callSlice.ts, CallPage.tsx, MeetingsPage.tsx and ParticipantList.tsx in sequence, and the combined tree was never compiled. If the build fails, paste the error — it is most likely a small merge conflict in a shared file.

Note: the media-service and meetings-service test files that import config pin a test JWT_SECRET themselves, so the suites do not depend on the machine .env.

## 4. Two-tab checks (one per feature)

Admit all: as a teacher, create a scheduled meeting and open its link in two student tabs so both wait. In the host tab, the Waiting section shows both names plus "Admit all (2)". Click it: both students join at once. Then repeat with a teacher account as the waiting-room moderator: the "Admit all" button must NOT render (teachers can still admit one by one).

Rank-ordered removal: in a room with a host, a co-host and a teacher, the teacher must see no Remove button on the co-host row (only on student rows); the co-host must see no Remove button on another co-host; the host can remove anyone except themselves.

Host-first: as a teacher, create a scheduled meeting ("Require the host to join first" is checked by default). Join as a student first: the screen says "Waiting for the host to join". Now join as the teacher (owner): the student is auto-admitted without any click. Then have a second student join after the host is in: they wait for admission ("Waiting to be admitted") and are NOT auto-admitted. Uncheck the box on a second meeting and confirm a student joining first becomes host as before.

Password at the SFU: as a teacher, create a scheduled meeting with a password. Copy the meeting code, open a fresh tab, and join directly via /room/<code> with no link page: the join must fail with "this meeting is password protected". Now open the link /m/<code>, unlock with the password, and join: it works. Also confirm the 10-minute token expiry is not a problem for a normal join (unlock then join promptly); a stale token fails the same way as no token.

Duplicate sessions: as a teacher, create a scheduled meeting ("Prevent duplicate sessions" is checked by default). Join as a student in tab A, then try to join the same meeting as the same student account in tab B: tab B must fail with "already in this meeting from another device". Close tab A completely, then join again from tab B: it works. Repeat as a guest (no account): guests are not deduped, so two guest tabs with the same name both join — that is the documented limit. Uncheck the box on a second meeting and confirm the same account can join twice.

## 5. What to do if something fails

- prisma generate errors: paste the output; the schema change is two Boolean fields with @default(true), nothing else.
- A join that should succeed fails with "meetings-service unavailable": the meetings-service is down or unreachable from the media-service — the fail-closed rule is working as designed; restart the meetings-service.
- A password join fails right after unlocking: the join token is issued on unlock and lives 10 minutes; re-unlock from the link page. Do not paste the token anywhere — it is a live credential for 10 minutes.
