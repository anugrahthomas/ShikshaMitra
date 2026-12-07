# Live Classroom — roles and host controls (foundation)

## What changed

The first Live Classroom slice: rooms now have roles and host powers.
This is the foundation the rest of the classroom list builds on
(waiting room, breakout rooms, polls, recording, attendance).

## The role model

One role per peer: host, co-host, teacher, student.

- The first person to join a room becomes the host. Joiners ask for
  teacher or student on the join screen (default student); host and
  co-host are assigned, never requested.
- Host: everything — change roles, end the meeting, and all moderation.
- Co-host and teacher: moderate — mute all, remove a participant, lock
  the meeting. They cannot change roles or end the meeting.
- Student: participate only (chat, hand raise, reactions, files).
- If the host leaves, the room promotes the first co-host, else the
  first teacher, else the longest-standing peer — so a room never ends
  up hostless. The promotion is broadcast like any role change.

## Host powers (new socket events, all acked)

- set-role { socketId, role } — host only; role is co-host, teacher or
  student. The host cannot set host, and cannot change their own role.
- mute-all {} — host, co-host or teacher. The server pauses every other
  audio producer directly, so it works even if a client ignores the
  event; clients also get a mute-all notice. A muted peer unmutes with
  one tap (the client pauses its local producer to match).
- remove-participant { socketId } — host, co-host or teacher. The
  target gets a "removed" notice, then is disconnected. The host
  cannot be removed, and nobody can remove themself.
- set-lock { locked } — host, co-host or teacher. A locked room rejects
  new joins with "meeting is locked".
- end-meeting {} — host only. The room gets a "meeting-ended" notice,
  then everyone is disconnected and the room closes (shared files are
  cleaned up with it, as on any room close).

Every handler re-checks the caller's current role from the room, so a
role change mid-call takes effect immediately.

## Participant list (new People panel)

The Controls bar gains a People button. The panel lists everyone with
role badges, hand-raise and muted icons, and — for moderators — the
controls above: Mute all, Lock/Unlock, End meeting (host only), and per
person a role selector (host only) and Remove (moderators, never the
host). Your own role shows in the call header, with a Locked badge
while the meeting is locked. Being removed or having the meeting ended
shows a "Meeting over" screen with a way back home.

## Files changed

Media-service:
- src/signaling/validation.ts: CLASSROOM_ROLES, isClassroomRole,
  isJoinableClassroomRole, canModerate, canManageRoles (pure, tested).
- src/mediasoup/room.ts: role on Peer/PeerInfo, addPeer role, getPeerRole,
  setPeerRole, isLocked/setLocked, pauseAllAudio, host auto-promotion
  in removePeer.
- src/signaling/socket.ts: join-room role + lock check + role in ack,
  role in peer-joined/new-producer, the five host-control handlers.
- tests/roles.test.ts (new): 12 tests as written (unrun).

Frontend:
- src/call/protocol.ts: ClassroomRole, role labels, canModerateRole,
  canManageRoles, role on PeerInfo/JoinAck/ServerProducerInfo, new
  event types.
- src/store/callSlice.ts: role on PeerState; myRole, roomLocked,
  peopleOpen, meetingNotice; ownRoleSet, peerRoleChanged,
  roomLockChanged, peopleOpenChanged, meetingNoticeSet.
- src/call/engine.ts: classroomRole on join, role listeners, host
  control methods + callActions, mute-all mic sync.
- src/components/Video/ParticipantList.tsx (new): the People panel.
- src/components/Video/Controls.tsx: People button.
- src/pages/JoinPage.tsx: teacher/student selector.
- src/pages/CallPage.tsx: passes the role in, People panel, role/lock
  badges, meeting-over screen.
- tests/roles.test.ts (new): 3 tests as written (unrun).
- tests/callSlice.test.ts: 3 role tests added (18 tests in the file as
  written, unrun).

## Limits (known, by design)

- No waiting room yet: the lock is the only admission control.
- A locked room also locks out its own host if they leave and rejoin
  (the promoted host is inside and can unlock).
- No per-participant mute (only mute all) and no host transfer button
  (host passes on leave automatically).
- Roles are per-room and in-memory, like rooms: nothing persists after
  the call ends, and there is no role stored on the user account.
