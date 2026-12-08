# Participant Management — Flow

Date: 25 November 2026
This file traces a hand raise, a moderator lower-hand, an individual mute, a camera disable, a join and leave notice, and a search end to end. File names are given without code formatting so they can be searched as written.

## Raising a hand, and a late joiner seeing it

1. The user taps their raise-hand toggle. The frontend emits hand-raise with raised true or false. The toggle is self-only; there is no way to raise someone else hand.
2. In the media-service, socket.ts receives hand-raise. Validation is unchanged, and there is no role check: anyone in the room may raise their own hand.
3. The handler now stores the state with setHandRaised in room.ts, on the Peer record. handRaised defaults to false, and setHandRaised returns false when the socket is not in the room.
4. The server broadcasts hand-raise with socketId, name, raised, and at to the room, exactly as before. Other tabs update the amber Hand icon on that row.
5. A late joiner asks to join the room. getPeerList now returns handRaised for every peer, so the join ack carries it, and the frontend shows the raised hand immediately. Before this change the join ack carried no hand state, because hands were only broadcast and never stored, so a late joiner saw nothing.

## A moderator lowers a hand

1. A moderator opens the People panel in ParticipantList.tsx. The Lower hand button appears only on a row whose p.handRaised is true. There is no Lower hand button on the moderator own row for their own hand; they use their own toggle.
2. Tapping it calls callActions.lowerHand, which in engine.ts emits lower-hand with socketId and waits for the server ack.
3. In the media-service, socket.ts handles lower-hand. The gate runs in order: the caller must be in a room; the caller must be a moderator, checked with canModerate re-read from the room; the target must be in the room; the target must not be the caller. The first failing check decides the ack error: only moderators can lower a hand, participant not in this room, or cannot lower your own hand. There is no rank check: a teacher may lower a host hand.
4. On success the server calls setHandRaised with raised false and broadcasts hand-raise with socketId, name, raised false, and at, reusing the same broadcast shape as a self lower. Every tab clears the Hand icon on that row. The ack is ok true.

## A moderator mutes one participant

1. A moderator opens the People panel. The Mute button appears on a peer row when that peer is not already muted, shown by p.audioMuted being false. When the peer is already muted the button is replaced by a disabled Muted label.
2. Tapping it calls callActions.muteParticipant, which in engine.ts emits mute-participant with socketId and waits for the ack.
3. In socket.ts the handler runs the same gate as lower-hand, using the shared pure helper checkModeratorTarget in validation.ts: in a room, then moderator, then target in room, then self rejected. No rank check.
4. On success the server calls pausePeerProducers in room.ts with audio. It pauses only the target unpaused audio producers and returns the count paused.
5. The ack is ok true plus count. When count is greater than 0 the server broadcasts participant-muted with by, socketId, name, and count. When count is 0, because the target was already muted, there is no broadcast and no notice.
6. In the frontend, engine.ts listens for participant-muted and calls setActivityNotice, which dispatches activityNoticeSet with BY muted NAME. CallPage shows the notice in the amber banner above VideoGrid. The timer held on the engine clears any previous notice first, then clears this one after 4 seconds.
7. The target is muted by a one-shot pause only. Nothing is recorded on the server. The target taps their own mic button once; the existing resume-producer path unpauses the producer, and they are unmuted. The audio path in the producer-paused handler already handled the own audio producer, so no fix was needed here.

## A moderator disables one participant camera

1. A moderator opens the People panel. The Disable camera button appears on a peer row when that peer camera is not already off, shown by p.camMuted being false. When the camera is already off the button is replaced by a disabled Camera off label.
2. Tapping it calls callActions.disableParticipantVideo, which in engine.ts emits disable-participant-video with socketId and waits for the ack.
3. The gate is the same checkModeratorTarget order as the mute: in a room, moderator, target in room, self rejected. No rank check.
4. On success the server calls pausePeerProducers with video. It pauses only camera video producers, decided by isCameraVideoProducer in validation.ts: kind video AND source cam. A screen-share producer is never paused, so a person sharing their screen keeps sharing.
5. The ack is ok true plus count. When count is greater than 0 the server broadcasts participant-video-disabled with by, socketId, name, and count. When count is 0 there is no broadcast and no notice.
6. In the frontend, engine.ts listens for participant-video-disabled and sets the notice BY turned off NAME camera, shown in the same amber banner with the same 4 second auto-clear.
7. The target re-enables their camera with one tap on their own camera toggle. This is the own-camera fix: before it, the producer-paused handler only checked the own audio producer and fell through to a producerMeta lookup that only holds remote producers, so a moderator-disabled own camera dispatched nothing. Now the handler mirrors the audio path exactly: when the paused or resumed producer is the local video producer, it pauses or resumes it and dispatches camChanged with on false or on true, so the toggle works again.

## Join and leave notices

1. A person joins the room. The server sends peer-joined to the room, and the frontend already had that event. engine.ts now also calls setActivityNotice with NAME joined, where the name comes from the peer-joined payload.
2. A person leaves. The server sends peer-left, which now carries the name, resolved from the room before the peer is removed. engine.ts calls setActivityNotice with NAME left. The name fallback order is: the server name first, then the stored peer name resolved before dispatching peerLeft, then the literal A participant, so the notice never renders undefined.
3. The notice is stored in callSlice.ts as activityNotice, set by activityNoticeSet. It starts null and is reset by joinStarted and callEnded through initialState.
4. CallPage renders the notice in the muteAllNotice slot, same amber styling, mb-2, above VideoGrid. The engine holds the timer: clearTimeout before each new notice, so a newer notice replaces an older one still showing, and the notice clears after 4 seconds. The timer is cleared in leave, so no notice outlives the call.

## Searching the participant list

1. The user types in the search input under the People panel header in ParticipantList.tsx.
2. The list is filtered by filterParticipants in participants.ts, a pure helper: the query is trimmed, then matched as a case-insensitive substring on the peer name.
3. An empty or whitespace-only query returns the list untouched, in existing order. A query matching nobody shows the empty state No participants match QUERY, using the trimmed query. The self row always stays visible, whatever the query.
4. Filtering is client-side only. Nothing is sent to the server, and the room list itself is unchanged.

## Activity badges in the rows

1. Speaking, camera, mic, hand, and sharing state arrive through the existing peer updates and the stored hand state. ParticipantList renders them per row: a speaking pulsing emerald dot, a VideoOff icon for camera off, a sky Sharing chip with MonitorUp, and the existing amber Hand and MicOff icons.
2. The self row gets the same badges, driven by selfSpeaking, selfCamOn, selfMicOn, selfHandRaised, and selfSharing props passed from CallPage. Before this change the self row showed none of them.
3. Role pills render per row: host amber, co-host sky, teacher and student as plain grey text, matching the labels that were already there.
