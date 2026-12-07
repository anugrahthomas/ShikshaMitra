# Flow — Waiting Room & Access Control

## Admit all

Host/co-host clicks "Admit all (N)" in ParticipantList -> callActions.admitAllWaiting() -> engine emits admit-all-waiting -> socket.ts handler re-checks the caller's current role (canAdmitAllWaiting: host/co-host only) -> snapshots room.getWaitingList() -> each waiter goes through the shared admitOneWaiting helper (takeWaiting + addPeer + socket join + peer-joined + waiting-updated + full admitted event) -> ack { ok: true, admitted: count }. A waiter who left mid-loop is skipped, not counted. Empty waiting room acks admitted 0. Each admission broadcasts waiting-updated, so callSlice.waitingList shrinks through the existing reducer — no new state.

## Rank-ordered removal

Moderator clicks Remove in ParticipantList (button renders only when canRemoveParticipantRole(myRole, targetRole)) -> engine emits remove-participant { socketId } -> handler re-checks ownRole() from the room -> canRemoveParticipant(callerRole, targetRole): caller must be a moderator AND strictly outrank the target (host 3, co-host 2, teacher 1, student 0) -> target gets removed { by } and its socket disconnects after 100 ms. Self-removal and not-in-room are rejected first, as before.

## Host-first join

Student opens a scheduled meeting link -> MeetingLinkPage -> CallPage startCall -> join-room { meetingId } -> fetchMeeting returns the meeting with requireHostFirst -> join-room checks: cancelled? sign-in? started? duplicate? password? -> then resolveWaitingReason: requireHostFirst is true, joiner is not the owner, owner is not a peer -> park in the waiting room with reason "host" (the first-peer bypass does not apply) -> ack { ok: true, waiting: true, waitingReason: "host" } -> CallPage shows "Waiting for the host to join". Owner joins -> role resolution makes them host (demoting any first-joiner host) -> every waiter with reason "host" is auto-admitted through admitOneWaiting -> waiting-updated broadcasts -> admission waiters stay parked. Later joiners (owner present) resolve to reason "admission" and wait for a moderator.

## Password join token

Teacher sets a password on a scheduled meeting (MeetingsPage form). Student opens /m/<code> -> MeetingLinkPage shows the password field -> unlock calls POST /:code/verify-password -> meetings-service checks the bcrypt hash -> correct: returns { ok: true, joinToken } (JWT signed with the shared JWT_SECRET, purpose "meeting-join", subject = the meeting code, 10-minute expiry) -> MeetingLinkPage stores it in component state only -> Join passes it in navigate state -> CallPage passes it to startCall -> engine includes joinToken in the join-room payload -> socket.ts resolves the meeting (via meetingId, or via roomId when it looks like a meeting code) -> fetchMeeting reports hasPassword true -> meetingJoinAllowed verifies the token (signature, purpose, subject) -> valid: join proceeds; missing/invalid/wrong-code: ack { ok: false, error: "this meeting is password protected" }. The password check runs after cancelled/sign-in/not-started/duplicate and before waiting-room parking, so a refused joiner never parks and never consumes a waiting slot. Direct /room/<code> joins carry no token and fail the same way.

## Duplicate sessions

Signed-in student joins a scheduled meeting -> join-room resolves the meeting -> after cancelled/sign-in/not-started, before the password gate and waiting-room parking: isDuplicateJoin checks meeting.preventDuplicates, the joiner's userId, room.hasPeerWithUserId(userId, ownSocketId) and isUserIdWaiting(waitingList, userId, ownSocketId) -> duplicate: ack { ok: false, error: "already in this meeting from another device" } -> engine rejects -> joinFailed -> CallPage "Could not join the call" screen shows the message. Same-socket re-emits are excluded by socketId, so the re-join-while-waiting re-ack still works; after a real disconnect the old entry is gone and a rejoin succeeds. Guests (no userId) and ad-hoc rooms (no meeting, no flag) skip the check entirely.

## Meeting flags, end to end

MeetingsPage form checkboxes ("Require the host to join first", "Prevent duplicate sessions", both checked by default for scheduled meetings) -> meetingForm.ts builders put them in the create/update payloads -> meetings-service validation accepts optional booleans -> store resolves scheduled true / instant false when omitted, passes explicit values through -> toPublic returns them -> media-service fetchMeeting reads them (absent/non-boolean reads as true, the scheduled default for old rows) -> join-room enforces them. Instant meetings are created one-click with no flag sent, so the server default (false) applies.
