# Live Classroom Module 6 — how to run and check it

## Steps (user runs these)

1. Install ffmpeg (recording needs it — without it, start-recording honestly fails):
     brew install ffmpeg
   Expect: ffmpeg -version prints a version. The Homebrew build includes libx264 + AAC, which the recorder uses.
2. Install the new media-service dependency:
     cd backend/services/media-service && npm install
   Expect: @aws-sdk/client-s3 installs. (It is imported lazily, so local-only recording works even if this step is skipped — but install it anyway so the file is consistent.)
3. Regenerate the meetings-service Prisma client and create the AttendanceReport collection:
     cd backend/services/meetings-service && npx prisma generate && npx prisma db push
   Expect: client generated; the AttendanceReport collection is created. Do this BEFORE restarting the meetings-service.
4. Set the shared internal key in BOTH services (same value in both files):
     backend/services/media-service/.env: INTERNAL_API_KEY=<a random string, at least 32 chars>
     backend/services/meetings-service/.env: INTERNAL_API_KEY=<the same value>
   Expect: attendance reports persist after a room closes. If the key is unset on either side, the persist is skipped (logged) and only the 15-minute snapshot exists.
5. Optional — cloud recording only. In the media-service .env:
     RECORDING_CLOUD_PROVIDER=s3
     S3_ENDPOINT=https://... (your S3-compatible endpoint)
     S3_BUCKET=<bucket>
     S3_REGION=<region>
     S3_ACCESS_KEY=<key>
     S3_SECRET_KEY=<secret>
   Expect: after a recording finalizes, it uploads to the bucket. If any S3 var is missing, upload reports unconfigured and the file stays local-only — that is the honest behaviour, not a bug.
6. Restart everything:
     npm run dev:all
   Expect: all services start; the media-service serves on :4001, meetings on :4005. No new env vars are needed for anything else (RECORDINGS_DIR defaults to ./recordings, RECORDING_CLOUD_PROVIDER defaults to local).
7. Run the tests:
     cd backend/services/media-service && npm test
     cd backend/services/meetings-service && npm test
     cd frontend && npm test && npm run build
   Expect: media-service 90 new tests (waiting 9, privateChat 8, polls 10, whiteboard 9, breakouts 19, recording 20, attendance 8, quality 7); meetings-service 8 new (attendance); frontend 68 new (waiting 4, directMessages 9, polls 5 in callSlice, whiteboard 6, breakouts 8, recording 4, attendance 10, quality 15, qualitySlice 7). The frontend build typechecks, so it is the real merge check for the eight workers' combined edits.

## Two-tab checks (one per feature)

1. Waiting room: host in a scheduled meeting (or a locked ad-hoc room); second tab joins and sees "Waiting to be admitted"; host admits from People -> Waiting -> Admit and the second tab joins with media. Deny shows "You were not admitted" and disconnects the tab.
2. Private chat: in a call, open People -> Message on a peer; send both ways; the unread badge shows on the Message button and clears when the thread is opened. The peer leaves: the thread stays with a "left the meeting" note and a disabled composer.
3. Polls: host creates a poll (try anonymous and non-anonymous); second tab votes once (a second vote errors); live tallies update on both tabs; host closes and final results stay visible; a third tab joining later sees both polls.
4. Breakout rooms: host creates 2 breakouts with auto-split; the moved tab lands in its breakout room with working audio/video; host sends a broadcast (it arrives as a chat message); host moves someone between rooms from the panel; Recall all brings everyone back to the main room.
5. Whiteboard: open the whiteboard from Controls (Pen) in both tabs; draw in one tab and watch the stroke appear in the other; try all six colors and widths; a student cannot clear it, a teacher/host can.
6. Recording: host starts recording (red REC badge on both tabs); speak for 20 seconds; host stops; end the room; open the Meetings page, expand the meeting's Recordings, download the mp4 and play it. Without ffmpeg installed, starting honestly fails with "recording unavailable: ffmpeg is not installed" — install it (step 1) and retry.
7. Attendance: run a short meeting with two tabs, end it, open the Meetings page and the meeting's Attendance button: both attendees listed with joined/left times and durations; Download CSV works. For an ad-hoc room, the meeting-over screen offers Download attendance (CSV) for 15 minutes after close.
8. Quality: open the stats panel (Gauge) in a call; own bitrate/loss/jitter/RTT show, per-peer rows fill in after a few seconds; end the meeting and check the attendance report carries a qualitySummary.
