# Live Classroom Module 6 — waiting room, private chat, polls, breakout rooms, whiteboard, recording, attendance, quality analytics

Module 6 of the LMS roadmap (docs/lms-roadmap.md) is built: the eight remaining Live Classroom features, on top of the roles + host controls, meetings service, chat + file sharing, reactions, hand raise, screen share, subtitles and translated voice that already existed. All state is per-room and in-memory, like the rest of the media-service; nothing here adds a new service.

## 1. Waiting room

Joiners wait until a host or co-host admits them. Rule: the waiting room is ON by default for scheduled meetings (a meetingId was given and the meeting was found), OFF for ad-hoc rooms, unless the room is locked — a locked room sends joiners to waiting instead of rejecting them with "meeting is locked". Two bypasses: the first peer in a room never waits (nobody inside to admit them) and the meeting owner never waits.

Server: a waiting list on the Room (socketId, name, avatarUrl, userId, requestedAt, plus the saved join payload so admission completes the join server-side). Join parks the socket: the ack says waiting, no media is set up, and a socket.use middleware rejects every other handler from a waiting socket with "not admitted yet" (join-room re-ack and leave-room are exempt). Admit completes the normal join (peer added, peer-joined broadcast, full join ack incl. whiteboard strokes and polls, sent as an admitted event). Deny sends not-admitted and disconnects after 100 ms, like removed. Moderators get the waiting list in the join ack and waiting-updated broadcasts. Disconnect removes the waiter; if the meeting ends while people wait they get waiting-closed.

Frontend: a "Waiting to be admitted" screen in CallPage, and a moderator-only Waiting section in ParticipantList with Admit/Deny. The engine awaits admission before setting up devices/transports.

## 2. Private chat

1:1 messages between two peers in the same call, visible only to sender and recipient. Server: acked private-message with toSocketId and text (1-1000 chars, same cleaning as room chat). The relay happens only if both sockets are peers of the same room; otherwise the ack carries an error (not in a room, no target, cannot message yourself, participant not in this room, empty message). The server relays to the recipient and echoes the same event to the sender, so both sides render from one code path. No persistence.

Frontend: DM threads in callSlice keyed by the other peer's socketId (messages, unread count, peerLeft flag, active thread). A Message button on each ParticipantList row with a per-thread unread badge; DirectMessagePanel renders the thread (text only, no file sharing). A departed peer's thread stays visible with a "left the meeting" note and a disabled composer.

## 3. Polls

Host, co-host or teacher creates a poll (question 1-200 chars, 2-5 options of 1-100 chars, single choice, optional anonymous results). All peers vote once; live results broadcast; the creator or any moderator can close the poll and the final results stay visible. Polls are per-room, in-memory, die with the room.

Server: poll state in a Map on the Room (id, question, options, createdBy, anonymous, status, votes keyed by socketId). Acked create-poll / vote-poll / close-poll; broadcasts poll-created / poll-updated / poll-closed to the whole room. A second vote acks an error. Anonymous polls broadcast counts only, never voter identities; non-anonymous polls include per-option voter names. New joiners receive the room's polls (open + closed) in the join ack.

Frontend: PollsPanel (create form for moderators, voting buttons, live result bars with counts and percent, "Your vote" marker, voter names on non-anonymous polls, closed state with final results). Controls has a Polls button with an amber badge showing the open-poll count.

## 4. Breakout rooms

Host creates 1-8 breakout rooms, assigns peers (manual assignment, or auto-split evenly by default), moves peers between rooms, broadcasts a message to all breakouts, and recalls everyone to the main room. Each breakout is its own mediasoup Router room (the existing Room class); the main room is preserved and peers return to it. No time limit in v1.

Server: the session lives on the main Room (breakout id, name, member socketId/name lists); breakout Room instances live in the rooms map and point back via parentRoomId. Breakout room ids are mainId + ":b" + number (e.g. abc123:b1). Host-only acked handlers: create-breakouts, move-to-breakout, broadcast-breakouts, recall-breakouts. The host always stays in the main room (auto-split excludes the host; a manual assignment naming the host is rejected). Moved peers are REMOVED from the main room's peer list (normal leave, peer-left emitted) and re-join the breakout room through the normal join path; the first mover into each breakout becomes that breakout's host. Recall closes the session and every peer returns; main-room close or end-meeting ends all breakouts.

Frontend: BreakoutPanel (room-count stepper, auto-split vs create-with-assignments, per-room roster with move selects, "Still in main room" section, broadcast box, Recall all). Controls has a host-only Breakout button. The engine's switchRoom tears the engine down and starts a fresh engine for the breakout room id; callSlice preserves breakout state through the leave+rejoin. A breakout-broadcast arrives as a chat message.

## 5. Whiteboard

Shared canvas: vector strokes broadcast to the room and rendered on every peer's canvas; clear is host/teacher only; all peers can draw by default. Strokes are in-memory per room, capped at 500 (oldest dropped).

Server: stroke list on the Room (id, normalized 0-1 points, color, width, by socketId+name, at). Acked whiteboard-stroke (any admitted peer; validated, stored, broadcast to the room including the sender) and whiteboard-clear (host/co-host/teacher only). New joiners receive the current strokes in the join ack. Colors are a 6-entry hex allowlist (black, red, blue, green, orange, purple); width 1-20; points 2-500 per stroke.

Frontend: Whiteboard component (canvas 960x540 internal, toolbar with 6 color swatches, Thin/Medium/Thick widths, moderator-only Clear, close). Drawing is local immediately (draft stroke) and the completed stroke is sent on pointer-up, never per point. Toggled from Controls (Pen button). No undo in v1.

## 6. Recording + cloud recording

Local-first server-side recording to disk under RECORDINGS_DIR (default ./recordings). Host-only start/stop; a red REC badge shows to everyone; the file is listed for download after the meeting ends.

Server: one PlainTransport + consumer per live producer, RTP to local UDP ports, generated SDP into ffmpeg — one single mixed mp4 per session (first camera video stream, libx264; all audio mixed with amix, AAC). Audio-only and video-only sessions work. ffmpeg availability is checked at start: if it is missing, start-recording acks "recording unavailable: ffmpeg is not installed" — never a fake recording. Recording state lives on the Room (isRecording, startedAt, startedBy); acked host-only start-recording / stop-recording with role re-check; recording-started / recording-stopped broadcasts; the join ack carries recording state. Stopping finalizes the file; room close finalizes best-effort. One recording per room at a time; filenames are room id + UTC timestamp, never user input.

Download: HTTP routes mirroring chatFiles (GET /recordings/:roomId listing, GET /recordings/:id/download). Access rule: the requester must prove they were in the room — a Bearer token whose sub is in the finalized recording's participant-user-id snapshot (works after the meeting ends) or, while the room is live, roomId + socketId of a current peer. Room id alone downloads nothing.

Cloud: a provider interface mirroring the SMS provider pattern (src/signaling/cloudRecording.ts). local is the default (disk). s3 uses the official AWS SDK v3 (PutObjectCommand, forcePathStyle for S3-compatible endpoints), imported lazily so local-only installs never need it. Upload is a separate step after finalize. If S3 creds are absent, upload honestly reports unconfigured (log + cloudStatus unconfigured, file stays local-only); a failed upload sets cloudStatus failed and never loses the local file. New env vars: RECORDINGS_DIR, RECORDING_CLOUD_PROVIDER, S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_ACCESS_KEY, S3_SECRET_KEY. New dependency: @aws-sdk/client-s3 ^3.700.0 in the media-service.

Frontend: red pulsing REC badge in the CallPage header (everyone), host-only record button in Controls, and a Recordings section on each Meetings page row (list with size/date/starter/cloud status + Download). The meeting-over screen links to the Meetings page for scheduled meetings.

## 7. Attendance reports

Join/leave timestamps per peer per meeting (name, userId when signed in, joinedAt, leftAt, duration) tracked in the media-service and persisted when the room closes.

Server: per-peer rows on the Room (addPeer records joinedAt; removePeer sets leftAt and durationMs). A rejoin is a second row; joinCount counts all sessions by the same identity (userId, else display name). Waiting-room peers who were never admitted are not counted. On last-peer-out the media-service builds the report (meetingId code or null, roomId, startedAt, endedAt, attendees, qualitySummary passthrough) and POSTs it to the meetings-service; the report is also kept as a 15-minute in-memory snapshot on the media-service for ad-hoc rooms (GET /api/media/attendance/:roomId, no auth — same trust level as ad-hoc joins).

Persistence: new AttendanceReport model in the meetings-service (separate model keyed by unique meetingCode; attendees + qualitySummary as JSON). POST /api/meetings/:code/attendance is internal-key only (x-internal-api-key header, shared INTERNAL_API_KEY env var, min 32 chars, same value in both services' .env files; unset on either side means the POST is refused/skipped and the snapshot is the only copy). GET /api/meetings/:code/attendance is teacher-only (any teacher). A failed persist never blocks the room closing. A later run of a recurring meeting overwrites the earlier run's report (one row per meeting code).

Frontend: per-row Attendance button on the Meetings page (teachers only) expanding to the attendee list (name, joined-left times, duration, "joined N times") + Download CSV (built client-side). Ad-hoc rooms get a Download attendance (CSV) button on the meeting-over screen, fetching the media-service snapshot.

## 8. Quality analytics

Per-peer stats sampled on a 5s interval; a stats panel in the call UI; a short summary attached to the attendance report at meeting end. Client sampling only — the server does not run a second sampling pipeline.

Client: the engine samples producer getStats (own outbound) + send-transport getStats + per-peer consumer getStats every 5s while in a call (skipped while the tab is hidden; first tick per target is baseline-only). Derived per peer: bitrate kbps (byte deltas), packet loss percent, jitter ms, RTT ms. RTT comes from the send transport's remote-candidate-pair (own row only — consumers carry no RTT, so peer rows show a dash rather than a faked value). Latest sample per peer lives in callSlice; history is kept in-engine for averages (720 samples per peer cap, 1 hour). Everyone sees the same table (stats are not sensitive in a classroom). The header shows a ConnectionQualityBadge (signal bars + Excellent/Good/Fair/Poor) next to "Connected"; tapping it opens StatsPanel, which shows the own row first, then each peer. (Follow-up the same evening: the earlier Controls Gauge toggle was removed — quality lives in the header only.)

End-of-meeting summary: on leave (and before end-meeting) the client sends a quality-report event with its computed per-peer averages; the server validates, stores one view per sender, and merges at room close (a peer's own outbound view wins over observers' inbound views; a peer who never reported still appears from the first observer). The merged summary is written into the room's attendance record as qualitySummary and flows into the persisted report through the attendance passthrough. Sampling is in-memory only; no persistence except that summary.

## Files changed (overview)

Media-service: src/signaling/waiting.ts (new), src/signaling/attendance.ts (new), src/signaling/cloudRecording.ts (new), src/signaling/recordings.ts (new), src/mediasoup/recording.ts (new), src/mediasoup/room.ts (waiting list, polls, whiteboard strokes, breakout session, recording state, attendance rows, quality reports), src/signaling/socket.ts (all eight features' handlers + room-close finalization), src/signaling/validation.ts (validators + pure helpers for all eight), src/config.ts + .env.example (RECORDINGS_DIR, S3 vars, INTERNAL_API_KEY), src/index.ts (attendance + recordings routes), package.json (@aws-sdk/client-s3).
Meetings-service: prisma/schema.prisma (AttendanceReport), src/validation.ts (attendanceReportSchema), src/store/meetingStore.ts (save/find attendance), src/routes/meetings.ts (POST + GET attendance), src/auth.ts (requireInternalKey), src/config.ts + .env.example (INTERNAL_API_KEY).
Frontend: src/components/Video/ParticipantList.tsx (waiting section, DM buttons), src/components/Video/PollsPanel.tsx (new), src/components/Video/BreakoutPanel.tsx (new), src/components/Video/StatsPanel.tsx (new), src/components/Whiteboard/Whiteboard.tsx (new), src/components/Chat/DirectMessagePanel.tsx (new), src/call/protocol.ts (all eight features' types), src/call/engine.ts (methods + listeners for all eight), src/call/recordings.ts (new), src/call/quality.ts (new), src/meetings/attendance.ts (new), src/store/callSlice.ts (waiting, DMs, polls, breakout, whiteboard, recording, quality state), src/store/meetingsApi.ts (getAttendance + recordings via recordings.ts), src/pages/CallPage.tsx (waiting screen, REC badge, stats panel, DM panel, attendance CSV, breakout/whiteboard/polls wiring), src/pages/MeetingsPage.tsx (attendance + recordings per row), src/components/Video/Controls.tsx (Polls, Breakout, Whiteboard, Record buttons; the Stats button was removed in the header-badge follow-up).

## Tests added (as written, unrun — except quality, see below)

Media-service (90 new): waiting 9, privateChat 8, polls 10, whiteboard 9, breakouts 19, recording 20, attendance 8, quality 7. Meetings-service (8 new): attendance 8. Frontend (68 new): waiting 4, directMessages 9, callSlice polls 5, whiteboard 6, breakouts 8, recording 4, attendance 10, quality 15, qualitySlice 7. Total 166 new tests.

One exception: the quality worker verified its 29 new tests (frontend quality 15 + qualitySlice 7 + media quality 7) pass — 29/29 on its own VM against exact copies of the Mac files, plus tsc --noEmit --strict clean on its files. Everything else is as-written and unrun.

## Cross-cutting fixes made during the build

- The quality worker found a smart closing quote (U+201D) in CallPage.tsx line 236 ("Preparing attendance…" in the attendance CSV button) that broke parsing of the entire frontend file. Fixed to a straight quote by the coordinator during the build.
- The recording worker fixed a real bug spotted while verifying: Recorder.stop() resolved undefined on both branches of its exit-vs-timeout race; it now resolves true/false so SIGKILL only fires on the 5s timeout.
