# Waiting Room & Access Control — admit all, host-first, password at the SFU, duplicate sessions, rank-ordered removal

Audit-then-build change. The user listed 11 access-control items; a read-only audit verified each one against the code first. Seven were already present and were NOT rebuilt; four were genuinely missing and were built; the audit also found one gap inside an item marked present (removal was not actually rank-ordered) and that was fixed too.

## The 11 items: verdicts

Already present (verified in code, not rebuilt):

1. Waiting room before joining — on for scheduled meetings, off for ad-hoc unless locked; first peer + owner bypass; waiting sockets blocked by a socket.use choke point.
2. Host approval to admit participants — per-peer Admit/Deny in ParticipantList, waiting list on the Room, admit completes the join server-side.
3. Reject participants — deny disconnects with a not-admitted notice.
4. Remove participants — moderator remove-participant, host cannot be removed. Caveat found by the audit: rank-ordering was NOT enforced (a teacher could remove a co-host). Fixed in this change, see below.
5. Meeting lock/unlock — set-lock, moderators only. Locked rooms send joiners to the waiting room rather than rejecting them.
6. Password-protected meetings, link level — bcrypt passwordHash, POST /:code/verify-password, MeetingLinkPage unlock flow.
7. Role-based classroom access — ClassroomRole host/co-host/teacher/student, powers by role, teacher-only management endpoints, account role from the auth-service token.
8. Scheduled meetings require sign-in — join-room refuses with "this meeting requires sign-in" when no valid token is present.

Built in this change (verified missing first):

9. Admit all participants — new acked handler admit-all-waiting (host/co-host only), admits every waiting peer through the same admit path as the single admit; "Admit all (N)" button in the ParticipantList Waiting section.
10. Restrict joining before host — new per-meeting requireHostFirst flag (default true for scheduled, false for instant), checkbox in the meeting form. When on and the owner is not in the room, non-owners park in the waiting room with reason "host" — the first-peer bypass does not apply — and are auto-admitted when the owner joins. The join ack carries waitingReason ("host" or "admission"); the waiting screen shows "Waiting for the host to join" for "host".
11. Password enforcement at the SFU — POST /:code/verify-password now returns a short-lived join token (JWT, purpose "meeting-join", subject = the meeting code, 10-minute expiry, signed with the shared JWT_SECRET) on a correct password. The media-service verifies it on join-room when the meeting has a password and refuses without a valid token ("this meeting is password protected"). The direct-URL bypass is closed: when meetingId is absent but roomId itself looks like a meeting code (10 chars, meeting alphabet), the same meeting lookup and enforcement runs as if meetingId had been given. The join token flows from MeetingLinkPage through navigate state to CallPage into the join-room payload as joinToken.
12. Prevent duplicate sessions — new per-meeting preventDuplicates flag (default true for scheduled, false for instant), checkbox in the meeting form. When on and the joiner is signed in, the join is refused if a peer or a waiting socket with the same userId is already in the room ("already in this meeting from another device"). Guests cannot be deduped (no userId). A rejoin after a real disconnect still works.

Also fixed (audit-found gap):

13. Rank-ordered removal — remove-participant now requires the remover's rank to strictly exceed the target's (host 3, co-host 2, teacher 1, student 0). Host immunity follows automatically. The ParticipantList Remove button follows the same rule.

## Files changed

Meetings-service: prisma/schema.prisma (requireHostFirst, preventDuplicates, both Boolean @default(true)); src/validation.ts (both flags optional on create/update schemas); src/store/meetingStore.ts (conditional defaults — scheduled true, instant false — toPublic includes both, duplicateMeeting copies both); src/services/joinTokens.ts (new — signMeetingJoinToken / verifyMeetingJoinToken); src/routes/meetings.ts (verify-password returns joinToken on a correct password).

Media-service: src/auth.ts (verifyMeetingJoinToken, meetingJoinAllowed gate); src/signaling/validation.ts (canAdmitAllWaiting, CLASSROOM_ROLE_RANKS / classroomRoleRank / canRemoveParticipant, shouldWaitForHost / resolveWaitingReason, isMeetingCode / resolveMeetingId, isDuplicateJoin); src/signaling/waiting.ts (WaitingReason "host" | "admission", waitingWithReason, isUserIdWaiting); src/mediasoup/room.ts (waiting entries carry reason, hasPeerWithUserId with optional exclusion, room closes when fully empty of peers and waiters); src/signaling/socket.ts (admit-all-waiting handler + shared admitOneWaiting helper, rank-ordered remove-participant, host-first parking + owner-join auto-admit, fetchMeeting extended with hasPassword/requireHostFirst/preventDuplicates, unified meeting resolution via resolveMeetingId, password gate, duplicate check); README.md (roles, scheduled meetings, waiting room, protocol tables).

Frontend: src/call/protocol.ts (AdmitAllWaitingAck, canAdmitAllWaitingRole, WaitingReason, JoinAck.waitingReason, JoinRoomPayload + buildJoinRoomPayload, rank helpers); src/call/engine.ts (admitAllWaiting, joinToken through StartCallOpts into the join-room payload, waitingReason into waitingStatusChanged); src/store/callSlice.ts (waitingReason state); src/store/meetingsApi.ts (both flags + joinToken on verifyPassword); src/meetings/meetingForm.ts (new — MeetingFormInput + buildCreateMeetingInput / buildUpdateMeetingInput, extracted so payloads are unit-testable); src/pages/MeetingsPage.tsx (both checkboxes, FormState extends MeetingFormInput); src/pages/CallPage.tsx (waitingReason copy, onAdmitAll wiring, joinToken through startCall); src/pages/MeetingLinkPage.tsx (stores joinToken in component state only, passes it in navigate state); src/components/Video/ParticipantList.tsx (Admit all button, rank-gated Remove button).

## Tests added (as written, unrun)

142 new tests. Media-service 75: roles 6 (rank + admit-all predicates), waiting 4 (admit-all loop), hostFirst 19, auth 13 (join-token verification + gate), validation 7 (isMeetingCode / resolveMeetingId), meetingJoin 7 (roomId path decision core), preventDuplicates 19. Meetings-service 38: requireHostFirst 12, preventDuplicates 14, joinTokens 8, verifyPassword 4. Frontend 29: roles 5, waiting 6 (reason state) + 1 (admit-all needs no new state), meetingForm 10 + 3, joinRoomPayload 4. See working.md for the runbook — nothing here has been run on the Mac.

## Known limits

- The join token is bound to the meeting code only and is shareable within its 10-minute life; that is inherent to a shared meeting password. No user-binding was invented.
- Joining a password meeting by typing its room code on the Join page now fails with "this meeting is password protected" — the user must go through the meeting link page (/m/<code>) and unlock it first. No password prompt was built on the Join page.
- The 10-char roomId heuristic distinguishes generated codes only: a user-typed 10-char ad-hoc code triggers a meeting lookup, and a 404 falls back to ad-hoc rules, so nothing breaks — but length is not a security boundary.
- Guests cannot be deduped (no userId to match on). No fingerprinting was invented.
- Old meetings-service rows predate both flags and read as true through the media-service defaults (scheduled behaviour).
- Socket-handler behaviour is covered through pure decision cores only — there is no socket.io test harness in this codebase, same as admit-waiting/deny-waiting. The two-tab live checks in working.md are the end-to-end gate.
