# Participant Management — Change

Date: 25 November 2026
Scope: participant management in the last project — the People panel, search, host and co-host indicators, raise and lower hand, individual mute, camera disable, join and leave notices, and activity indicators. No change to waiting-room, polls, whiteboard, breakout rooms, recording, attendance, subtitles, or chat except where a shared file is named below.

## What changed and why

The participant list already worked, but moderators had only blunt tools: mute everyone at once, or remove someone. There was no way to quiet one person, turn off one camera, or lower one raised hand. The list itself could not be searched, showed nothing about who was speaking or sharing, and nobody was told when someone joined or left. A raised hand was also only broadcast, never stored, so anyone joining late saw no raised hands at all. This change adds the missing per-person controls and the missing signals, without adding a host switch that stops people unmuting themselves.

## Audit findings, per item

1. Live participant list — existed. ParticipantList, the People panel: self row first, alphabetical peers, role labels as plain grey text, hand and mic icons, DM button; moderator bar with Mute all, Lock and Unlock, End meeting host-only; waiting Admit, Deny, and Admit-all. Gaps found: no search, no speaking, camera, or sharing state in the rows, no per-row moderator buttons beyond role select and Remove.
2. Search — was missing. No way to find a person by name in a large meeting.
3. Host and co-host indicators — existed in the list-view rows. Gaps found: the People panel did not show them as pills; host was amber and co-host sky only in the tile view.
4. Teacher and student labels — existed as plain grey text in the People panel. Unchanged.
5. Raise hand — existed. Self toggle only. Gap found: hand state was broadcast-only, not stored on the server, so late joiners saw nothing and a reconnect lost it.
6. Lower hand, moderator — was missing. A moderator could not lower another person hand; only the person themselves could lower it.
7. Mute all — existed. Server pauses audio producers plus broadcast; a muted peer unmutes with one tap. Unchanged.
8. Mute individual — was missing. No per-participant mute; the only mute was mute-all.
9. Allow unmute — existed for mute-all: a muted peer unmutes with one tap. Kept for the new individual mute too: the new mute is one-shot, never sticky, so the target always unmutes themselves with one tap.
10. Disable video and audio — no per-participant disable existed. Mute-all covered audio only, for everyone at once. A moderator could not turn off one person camera.
11. Remove participant — existed, rank-ordered: the remover must strictly outrank the target. Unchanged.
12. Assign co-host — existed, host-only role select. Unchanged.
13. Join and leave notifications — were missing. Nobody was told when someone joined or left; the only signal was the list itself changing.
14. Activity status — partially existed. The list-view rows already showed speaking state, but the People panel showed no speaking, camera, or sharing state at all.

## What was built

### Media-service — backend/services/media-service/

- validation.ts: new pure helpers checkModeratorTarget and isCameraVideoProducer, plus the ModeratorTargetGate type. checkModeratorTarget returns not-moderator, not-in-room, self, or null, checked in that order. isCameraVideoProducer is true only when the producer kind is video AND the source is cam, so screen share is never treated as a camera.
- room.ts (mediasoup): handRaised boolean, default false, on Peer and PeerInfo; getPeerList returns it, so the join ack now carries raised hands. New setHandRaised(socketId, raised) returning boolean, and pausePeerProducers(targetSocketId, audio or video) returning a Promise of the number paused. pauseAllAudio was refactored to share a private pauseProducers helper; behaviour is identical.
- socket.ts: hand-raise now stores state via setHandRaised; validation, broadcast shape, and no-role-check are unchanged. New acked handlers lower-hand, mute-participant, and disable-participant-video. peer-left now carries the name, resolved from the room before removal. The protocol comment block was updated.
- README.md: the client-to-server table gained set-role, mute-all, lower-hand, mute-participant, disable-participant-video, remove-participant, set-lock, and end-meeting; the server-to-client table gained participant-muted and participant-video-disabled, and fixed peer-left to socketId plus name and role-changed to socketId plus name plus role. Prose added on hand state and one-shot semantics.
- tests/participantManagement.test.ts (new): 13 tests.

### Events, exact

- hand-raise with raised stores the state and broadcasts hand-raise with socketId, name, raised, and at, unchanged from before.
- lower-hand with socketId: ack ok true; errors only moderators can lower a hand, participant not in this room, cannot lower your own hand. Broadcasts hand-raise with socketId, name, raised false, and at.
- mute-participant with socketId: ack ok true plus count; pauses the target unpaused audio producers; broadcasts participant-muted with by, socketId, name, and count only when count is greater than 0.
- disable-participant-video with socketId: ack ok true plus count; pauses only camera video producers, source cam — screen share is never touched; broadcasts participant-video-disabled with by, socketId, name, and count only when count is greater than 0.
- Gate order for all three new handlers: in a room, then moderator (canModerate, re-read from the room), then target in room, then self rejected.
- No rank check on any of the three new handlers. Moderation is flat, like mute-all — deliberate. See the flat-moderator decision below.
- One-shot pauses only, no sticky state. The target unmutes or re-enables their camera via the existing resume-producer path. There is no server record that they were muted or had their camera disabled.

### The flat-moderator decision

The three new moderator actions use canModerate only, with no rank ordering. That matches mute-all, which is also flat. The consequence is deliberate and must be understood: a teacher can mute a host mic or turn off a host camera. It is temporary and one-shot, and the host reverses it with one tap. Rank ordering still applies where it always did: remove-participant and the role select. Do not tighten the three new handlers to rank order without a new decision.

### Frontend — frontend/

- src/call/participants.ts (new): filterParticipants(peers, query). Trimmed, case-insensitive substring match on name. An empty or whitespace-only query returns the list untouched, in existing order. It knows nothing about self; the caller keeps the self row first.
- src/call/protocol.ts: new ParticipantMutedIn with by, socketId, name, and count; ParticipantVideoDisabledIn with by, socketId, name, and count; PeerLeftIn with socketId and optional name.
- src/store/callSlice.ts: new activityNotice, string or null, initial null, reset by joinStarted and callEnded via initialState; new activityNoticeSet reducer, added to the explicit action export list right after muteAllNoticeSet.
- src/call/engine.ts: new lowerHand, muteParticipant, and disableParticipantVideo methods plus callActions entries. peer-joined, peer-left, participant-muted, and participant-video-disabled listeners set the activity notice. New setActivityNotice helper with the timer held on the engine: clearTimeout before each new notice, 4 second auto-clear, timer cleared in leave. Notices: NAME joined, NAME left, BY muted NAME, BY turned off NAME camera. Own-camera fix in the producer-paused handler, see below.
- src/components/Video/ParticipantList.tsx: full rewrite. Search input under the header. Activity badges per row: speaking pulsing emerald dot, VideoOff icon for camera off, sky Sharing chip with MonitorUp, existing amber Hand and MicOff icons. Badges appear on the self row too, driven by selfSpeaking, selfCamOn, selfMicOn, selfHandRaised, and selfSharing props from CallPage. Role pills: host amber, co-host sky, teacher and student plain grey text. Moderator per-row buttons: Lower hand only when p.handRaised, Mute when not p.audioMuted else a disabled Muted label, Disable camera when not p.camMuted else a disabled Camera off label.
- src/pages/CallPage.tsx: activity-notice banner in the muteAllNotice slot, same amber styling, mb-2, above VideoGrid. Passes the three new callbacks plus the self state props.
- tests/participants.test.ts (new, 6 tests); tests/speakerView.test.ts gained 3 activityNoticeSet tests: set, clear with null, replace.

### Own-camera fix

The producer-paused handler only checked the own AUDIO producer and fell through to a producerMeta lookup that only holds remote producers, so a moderator-disabled own camera dispatched nothing and the camera toggle could not turn it back on. Fixed with the exact mirror of the audio path: when the paused or resumed producer is the local video producer, pause or resume it and dispatch camChanged with on false or on true, so one tap on the camera toggle turns it back on. The audio path already covers the new individual mute, so no audio fix was needed.

### Deviations from the brief

1. The per-row moderator area was previously rendered only when canRemoveParticipantRole passed. It now renders for any moderator, with the role select (host-only) and Remove (rank-gated) kept under their original conditions.
2. peer-left name fallback: server name first, then the stored peer name resolved before dispatching peerLeft, then the literal A participant, so the notice never renders undefined.
3. Search empty state uses the trimmed query: No participants match QUERY. The self row always stays visible, even when the query matches nobody else.

## Files changed

Media-service: validation.ts, room.ts, socket.ts, README.md, tests/participantManagement.test.ts (new).

Frontend: src/call/participants.ts (new), src/call/protocol.ts, src/store/callSlice.ts, src/call/engine.ts, src/components/Video/ParticipantList.tsx, src/pages/CallPage.tsx, tests/participants.test.ts (new), tests/speakerView.test.ts.

## Tests

- Media-service, 13 new: tests/participantManagement.test.ts — checkModeratorTarget gate matrix, isCameraVideoProducer camera versus screen share, setHandRaised store and return, pausePeerProducers audio, video, and camera-only behaviour.
- Frontend, 9 new: tests/participants.test.ts, 6 — filterParticipants empty query, whitespace query, case-insensitive match, no-match, trimmed query, order preserved; tests/speakerView.test.ts, 3 — activityNoticeSet set, clear with null, replace.
- Media-service worker verified 230 tests passing on fresh copies. tsc shows 9 errors that also exist on the pre-edit baseline, so zero new type errors.
- Expected totals on the Mac: media-service npm test 230 total; frontend npm test 276 total (267 before plus 9 new).
- Baseline discrepancy, recorded: the brief said 206 media-service tests before this change, but a static count of test( across the 18 test files on disk is 217. The new expected total is 217 plus 13 equals 230. The 206 figure in the meeting-chat docs is stale by the same count.
- No socket-handler tests. The new handlers are covered only through the tested pure cores, checkModeratorTarget, isCameraVideoProducer, setHandRaised, and pausePeerProducers, the same as every other handler in this service; no socket.io handler harness exists.
- Frontend TSX was verified by read-back only, not by tsc, and is unrun on the Mac. npm run build in frontend is the merge check.

## Known limits — deliberately left out

- Host disallow-unmute toggle: not built. Participants must be able to unmute themselves; the one-shot design depends on it. Future host-management work.
- Host disable-chat: deferred in the earlier chat build, still deferred. Future host-management work.
- No other host controls were built here. The future host-management build will cover every control, for example the host choosing who appears in the main tile in list view and who may share their screen.
- Flat moderator on lower-hand, mute-participant, and disable-participant-video: a teacher can mute a host mic or camera. Temporary, one-shot, reversible by the target with one tap. See the flat-moderator decision above.
- One-shot only: there is no sticky muted or camera-off state on the server. A peer who re-enables stays enabled until a moderator acts again.
- The notice only fires when count is greater than 0 for mute and camera disable, so muting someone who is already muted shows no notice and sends no broadcast.
- Activity badges in the People panel are driven by the same peer state as the tiles; a peer whose client never reports speaking state shows no speaking dot.
- Direct-message file sharing and the other meeting-chat limits are unchanged; see the meeting-chat change doc. Nothing about direct messages changed here.
