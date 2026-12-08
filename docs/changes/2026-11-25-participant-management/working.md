# Participant Management — Working (Runbook)

Date: 25 November 2026
Change: docs/changes/2026-11-25-participant-management/change.md

## What to run first

Run these on the Mac, in the last project. No new dependency was added and no database change was made, so there is no install or migration step for this change.

### Media-service

In backend/services/media-service, run npm test. Expect 230 total: 217 existing plus 13 new.

The 13 new tests are tests/participantManagement.test.ts.

Baseline note: the brief said 206 tests before this change, but a static count of test( across the 18 test files on disk is 217. The expected total is 217 plus 13 equals 230. If you count 206 on the Mac, stop and report it; do not assume the 13 new tests are missing.

The media-service worker verified 230 tests passing on fresh copies. tsc shows 9 errors that also exist on the pre-edit baseline, so zero new type errors; do not chase those 9.

### Frontend

In frontend, run npm test. Expect 276 total: 267 existing plus 9 new.

The 9 new tests are tests/participants.test.ts (6) and the 3 new activityNoticeSet tests in tests/speakerView.test.ts.

Then run npm run build in frontend. This is the merge check over engine, callSlice, CallPage, ParticipantList, participants, and protocol. The frontend TSX in this change was verified by read-back only, not by tsc, so do not skip the build.

### Restart

Restart the media-service. It changed: socket.ts, room.ts, and validation.ts. The frontend is served by its own build or dev server as usual; restart or rebuild it the way you normally do after a frontend change.

## Two-tab checks

Use two browser tabs in the same meeting, signed in as two different people where a role matters. A third tab is needed for the late-joiner check.

1. Search filters the list: open the People panel and type part of the other person name. Only matching rows stay, and the self row always stays visible. Type a name that matches nobody: the panel shows No participants match QUERY, with the self row still visible. Clear the search: the full list returns in the usual order.
2. Moderator mutes one peer: as host, co-host, or teacher, tap Mute on the other person row. Their mic goes off and a notice says BY muted NAME. The other person taps their own mic button once and is unmuted again. The Mute button on their row now shows the disabled Muted label while they are muted.
3. Moderator disables one peer camera: as host, co-host, or teacher, tap Disable camera on the other person row. Their camera goes off, a notice says BY turned off NAME camera, and their row shows the camera-off badge. The other person taps their own camera button once and the camera comes back on. This is the own-camera fix: before it, the toggle could not turn the camera back on. The Disable camera button on their row now shows the disabled Camera off label while their camera is off.
4. Moderator lowers another hand: have the other person raise their hand, then tap Lower hand on their row as a moderator. Their hand goes down in both tabs. The Lower hand button only appears on rows with a raised hand. You cannot lower your own hand from the list; use your own raise-hand toggle.
5. Join and leave notices: have a second person join. A notice says NAME joined. Have them leave. A notice says NAME left. Each notice clears by itself after about 4 seconds, and a newer notice replaces an older one still showing.
6. Activity states show in the rows: have the other person speak, turn their camera off, and share their screen. The People panel row shows a pulsing emerald dot while they speak, a camera-off icon when their camera is off, and a sky Sharing chip while they share. The self row shows the same badges for you.
7. Host and co-host pills: the host row shows an amber host pill and a co-host row shows a sky co-host pill. Teacher and student still show as plain grey text, unchanged.
8. Late joiner sees raised hands: have one person raise their hand, then open a third tab and join the same meeting. The raised hand is already shown in the People panel. Before this change the late joiner saw nothing, because hand state was only broadcast, never stored.
9. Mute-all still works: as a moderator, use Mute all. Everyone mic goes off, and each person unmutes themselves with one tap, as before. Nothing about mute-all changed.
10. Remove and role select still work: as host, the role select and Remove on a row still behave as before, rank-ordered. The moderator button area now shows for any moderator, but role select stays host-only and Remove stays rank-gated.

## If the build or tests fail

### Frontend npm run build fails

Read the first error, not the last. This change touched the shared call files, so the usual suspects are:

- An action used in engine or CallPage but missing from the explicit export list in callSlice.ts. Check that activityNoticeSet is in the export list, right after muteAllNoticeSet.
- A missing or misnamed import among the new or changed files: participants, protocol, engine, callSlice, ParticipantList, CallPage.
- A type mismatch on ParticipantMutedIn, ParticipantVideoDisabledIn, or PeerLeftIn in protocol.ts.

Fix the named file, rebuild, and report the error and the fix. Do not edit a file you have not read.

### Media-service npm test fails

- If a participantManagement test fails on the gate order, re-read checkModeratorTarget in validation.ts: the order is not-moderator, then not-in-room, then self, then null.
- If a test fails on camera versus screen share, re-read isCameraVideoProducer: kind video AND source cam. A screen-share producer is kind video with a different source and must not count.
- If the total is not 230, count test( across the test files before assuming a failure. The expected baseline is 217, not 206; see the baseline note above.
- If an older suite fails, check whether it failed before this change. A failure in an unrelated suite is not evidence this change broke it. tsc shows 9 pre-existing errors on the baseline; those are not new.

### Frontend npm test fails

- If a participants test fails, re-read filterParticipants in participants.ts: trimmed, case-insensitive substring on name; an empty or whitespace-only query returns the list untouched in existing order.
- If an activityNoticeSet test fails, re-read callSlice.ts: activityNotice starts null and is reset by joinStarted and callEnded via initialState; setting it to null clears it.

### The two-tab checks fail

- A moderator button does nothing: check the role. Only a host, co-host, or teacher can lower a hand, mute one person, or disable one camera. A student tapping them gets a server refusal and nothing happens.
- Muting or disabling does nothing and shows no notice: the notice and broadcast only fire when count is greater than 0. The target may already be muted or have their camera off; check their row badges first.
- The camera does not come back on with one tap: check the media-service was restarted after this change. The own-camera fix lives in the frontend producer-paused handler, so also check the frontend was rebuilt and the tabs hard-refreshed.
- No join or leave notice: check both tabs are in the same room, and that the media-service was restarted. The notice clears after about 4 seconds, so a slow look misses it.
- Late joiner sees no raised hand: check the hand was raised after the media-service restart, and that the joiner is in the same still-live room. Hand state lives in memory and dies with the room.
- Search shows nothing at all, not even the self row: report it. The self row is supposed to stay visible for every query.

## Known limits to keep in mind while testing

There is no host switch that stops people unmuting themselves; a muted person always unmutes with one tap. Host disable-chat is not built. No other host controls were built here. A teacher can mute a host mic or camera; that is flat moderation by design, temporary and one-shot, and the host reverses it with one tap. There is no sticky muted or camera-off state on the server. See change.md for the full list.
