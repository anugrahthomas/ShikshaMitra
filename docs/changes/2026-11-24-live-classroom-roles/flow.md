# Live Classroom roles — flow

## Joining with a role

  Join screen: pick Teacher or Student (default Student)
    | navigate to /room/<code> with { name, classroomRole }
    v
  engine.join() -> join-room { roomId, name, avatarUrl, token, role }
    | locked room? -> ack { ok: false, error: "meeting is locked" }
    | first peer in the room -> role = "host", else the asked role
    v
  ack { routerRtpCapabilities, producers, peers[], role }
    | ownRoleSet(role) -> header badge; peers arrive with roles
    | peer-joined broadcast carries the role for everyone else
    v
  Call page: video tiles as before, People button in Controls.

## Changing a role (host only)

  People panel row -> role select -> engine.setParticipantRole
    | emitAck set-role { socketId, role }
    | server: caller must be host; role must be co-host/teacher/student;
    |   target must be a peer, not the caller, never host itself
    v
  room.setPeerRole -> io.to(room).emit role-changed { socketId, name, role }
    | every client: peerRoleChanged -> the badge in People flips;
    |   if it is me, myRole flips and the moderator buttons appear/vanish

## Mute all (host, co-host, teacher)

  People panel -> Mute all -> emitAck mute-all {}
    | server: caller must moderate; room.pauseAllAudio(caller)
    |   pauses every other audio producer, emits producer-paused each
    v
  Every client: producer-paused -> peerAudioMuted (tiles flip to muted)
    | own producer: the client also pauses its local producer object
    |   and flips its mic button, so one tap unmutes afterwards
    | mute-all { by, count } is broadcast as a notice for later use

## Remove a participant (host, co-host, teacher)

  People panel -> Remove -> emitAck remove-participant { socketId }
    | server: caller must moderate; target must be a peer, not the
    |   caller, never the host; target socket must be connected
    v
  io.to(target).emit removed { by } -> target leaves and shows the
  "Meeting over" screen; 100ms later the target socket disconnects
    | leaveRoom runs on disconnect: peer-left to the room, transports
    |   closed, room closes when empty (files cleaned up with it)

## Lock / unlock (host, co-host, teacher)

  People panel -> Lock meeting -> emitAck set-lock { locked }
    | room.setLocked(locked); meeting-locked { locked } to the room
    v
  Every client: roomLockChanged -> Locked badge in the header.
  A locked room rejects join-room before the room is even created.

## End meeting (host only)

  People panel -> End meeting -> emitAck end-meeting {}
    | meeting-ended { by } to the room; 100ms later every socket in
    |   the room is disconnected (the ack may never arrive — the
    |   client does not wait for it)
    v
  Every client: meeting-ended -> leave() -> "Meeting over" screen.
  The last disconnect closes the room and cleans up its files.

## Host leaves

  leaveRoom -> room.removePeer
    | leaving peer was host and peers remain: promote the first
    |   co-host, else the first teacher, else the longest-standing peer
    | role-changed { socketId, name, role: "host" } to the room
    v
  The new host's People panel gains the host controls immediately.
