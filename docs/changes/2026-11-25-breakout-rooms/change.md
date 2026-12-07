# Breakout Rooms — Change

Date: 25 November 2026
Scope: breakout rooms in the last project — rename, duration with a server-owned countdown, close-all, single-peer return to main, and host visit. No change to waiting-room, polls, whiteboard, recording, attendance, subtitles, or chat except where a shared file is named below.

## What was already there

The v1 breakout build already worked end to end: the host creates multiple breakout rooms (1-8, host-only), with auto-split done server-side (the host is excluded, and the even split sizes differ by at most 1) or manual assignment at creation (per-peer selects, host assignment rejected). The host can move people between rooms (host-only, leave plus re-join, the host cannot move themself), broadcast to all rooms (1000-character cap, rendered as a chat message), and recall everyone with the Recall everyone to the main room button. The session lives on the main Room only; room ids are mainId:bN; each breakout is a separate Room with its own Router; a moved peer's first join makes them host of that breakout Room.

What v1 could not do: rename a room after creation, put any time limit on a session, end the session without recalling everyone first, send one person back to main without recalling everyone, or let the host step into a breakout room to check on it. This change adds all five.

## What was built

### 1. Rename

- New host-only event rename-breakout with breakoutIndex and name, acked with ok and session. The name is trimmed, 1-40 characters.
- cleanBreakoutRoomName in media-service validation.ts is the server rule; the frontend mirrors it in normalizeBreakoutName in src/call/breakouts.ts.
- Room.renameBreakoutRoom updates the stored name; the updated session goes out via breakout-updated with session to the main room AND every breakout room, so every tab sees the new name wherever it is.
- Panel: each room has a Rename button that turns into an inline input. Enter saves, Escape cancels, 40-character max.

### 2. Duration — server-owned countdown

- create-breakouts gains an optional durationMinutes, 1-180; absent means no limit. Two pure helpers in validation.ts: isValidBreakoutDuration and breakoutEndsAt(durationMinutes, now).
- The session view is now rooms plus endsAt, a number or null. The SERVER owns the countdown: the timer handle lives on the main Room and is cleared on every session-end path (recall, close-all, end-meeting, main-room close), so no timer can outlive its session.
- On expiry the server recalls exactly like a manual recall, with reason time-up.
- New host-only event set-breakout-duration with minutes: 1-180 re-arms the timer, 0 clears the limit. It broadcasts the updated session.
- Frontend: a Time limit (minutes, optional) input on the create form; a ticking countdown in the panel via formatBreakoutRemaining — 12:34 left, less than a minute left, time is up, or null when unlimited — plus a compact amber remaining-time chip in the CallPage header; a change-duration input with Set and Clear while a session is running; on reason time-up the existing activityNotice banner says Breakout time is up — everyone is back in the main room.
- The old No time limit in v1 footer is gone.

### 3. Close all

- New host-only event close-breakouts with no payload, acked with ok.
- It reuses the recall core (breakout-recalled, reason host) and then immediately closes and deletes the breakout Room instances: room.close(), removed from the rooms map, chat files cleaned. Nobody is disconnected and the meeting is not ended.
- Panel: a Close all rooms button beside Recall everyone, with a one-line hint explaining the difference: recall brings everyone back and leaves the session to end on the server's own path; close-all ends the session right away.

### 4. Single-peer return to main

- New host-only event move-to-main with socketId, acked with ok and session. The roster is updated first, then the target gets breakout-moved with roomId set to the main room id, breakoutIndex null, and session.
- Pure core classifyMoveToMainTarget: a peer who is in the roster or physically in a breakout room is ok; a peer already in main is already-in-main; a peer elsewhere is not-in-breakout.
- Frontend: a Main room option in each member's move select. breakoutMoved and BreakoutMovedIn accept breakoutIndex as a number or null. switchRoom re-applies the session with a null index; previously a null-index move would have left a stale myBreakoutIndex.

### 5. Host visit — park and adopt

This is the delicate part of the change. The host must be able to step into a breakout room without the main room thinking the host left: if the main room treated it as a leave, promotion would run and someone else would become host of main, and if the host was alone in main the room would close. The design avoids both by parking the host, not removing them.

- New host-only event visit-breakout with breakoutIndex, acked with ok and session. A second visit while one is in progress is rejected.
- The host is added to the target room's roster and a visitingHost marker with socketId and breakoutIndex is set on the main room.
- In leaveRoom the visit is recognised before removePeer: Room.parkPeer() tears the host's media down but KEEPS the peer record (role host, open attendance row), so no promotion runs and the main room never closes, even when the host was alone in main.
- On joining the breakout via the normal join path, the host is recognised by identity match against the parked record and gets their account role, never host of the breakout, even arriving first in an empty one.
- Return is the host's own move-to-main. The marker is cleared and the parked record is adopted onto the fresh socket in join-room via adoptParkedPeer, restoring them as host — including skipping the duplicate-session check, the waiting room, and the owner-demotion guard.
- Edge cases handled: disconnect while visiting cleans the parked record (promotion runs normally; main closes like any last-peer leave if it empties); recall, close, or expiry while visiting returns the host too; end-meeting clears the timer and the marker and its breakout sweep disconnects the visitor; a 30 second transit timer covers the host dying between rooms (treated as disconnected mid-visit, promotion runs).
- Frontend: a per-room Visit button (Visiting, disabled on the room being visited). visitingBreakout, a boolean in callSlice, is set from the visit true flag on inbound breakout-moved, cleared on breakoutIndex null, breakoutRecalled, and callEnded, and preserved across moves by joinStarted. While visiting, the panel shows You are visiting Breakout N plus Return to main room, and CallPage shows a Visiting chip plus return button near the room-name badge. Role untouched, moderation untouched.

### Supporting server work

- Room.relinkBreakoutMember: a moved peer rejoins on a fresh socket id, so the v1 roster went stale after any move. Joining a breakout now relinks the roster entry by display name, only when exactly one member of that room matches. A same-name collision means no relink; move-to-main still works via the peer's current room as fallback.
- breakout-updated from the new handlers goes to main plus every breakout room. Existing handlers keep their original scope.
- README.md protocol tables updated for every new and changed event, including the corrected breakout-broadcast payload (socketId, name, text, at — previously listed as text, by, at) and breakout-recalled (mainRoomId — previously listed as session).

### Protocol contract, both sides agree

- BreakoutSession: rooms plus endsAt, a number or null.
- BreakoutMovedIn: roomId, breakoutIndex as a number or null, optional breakoutName, session, optional visit.
- BreakoutRecalledIn: mainRoomId, optional reason time-up or host.
- Constants: BREAKOUT_NAME_MAX_LENGTH is 40, BREAKOUT_DURATION_MIN and MAX_MINUTES are 1 and 180.
- Engine methods, all in callActions: renameBreakout, setBreakoutDuration, closeBreakouts, movePeerToMain, visitBreakout, returnToMain (via move-to-main with the own socketId).

## Files changed

Media-service: src/signaling/validation.ts, src/mediasoup/room.ts, src/signaling/socket.ts, tests/breakouts.test.ts, README.md.

Frontend: src/call/breakouts.ts (new — formatBreakoutRemaining, parseBreakoutDurationMinutes, normalizeBreakoutName), src/call/protocol.ts, src/store/callSlice.ts, src/call/engine.ts, src/components/Video/BreakoutPanel.tsx (304 to 538 lines), src/pages/CallPage.tsx, tests/breakouts.test.ts.

## Tests

- Media-service, 8 new in tests/breakouts.test.ts: cleanBreakoutRoomName 1, isValidBreakoutDuration 1, breakoutEndsAt 1, isSameBreakoutIdentity 1, classifyMoveToMainTarget 4. File total 27; expected media-service total 238 (was 230).
- Frontend, 17 new in tests/breakouts.test.ts: helpers 5 countdown plus 3 duration-parse plus 3 name-normalize; reducers 6 visit and return transitions, including joinStarted preservation and callEnded and breakoutRecalled clearing. File total 25; expected frontend total 293 (was 276).
- The media worker verified 27 of 27 on its VM; tsc --noResolve shows only the pre-existing error set, identical to baseline.
- The frontend worker verified 25 of 25 on its VM; tsc --strict --noEmit is clean for the changed files.
- No socket-handler tests. No socket.io handler harness exists; pure cores only, same as every other handler in this project. No component or DOM tests; no testing-library in the project.
- Tests as written are unrun on the Mac. See working.md for the user runbook.

## Known limits — deliberately left out

- One duration for the whole session. No per-room durations, no extension control in v1. A host can re-set the duration to a new value, which re-arms the timer; that is the closest thing to an extension.
- Host controls (recall, rename, set-duration, close, broadcast) do not work while visiting: the host's current room is the breakout, where their role is their account role. They must return to main first; move-to-main self-return is the only host action available from inside a breakout.
- If a visiting host takes over 30 seconds to arrive or return after a visit or recall, the transit timer treats them as disconnected (promotion runs; they rejoin main as a regular peer).
- Room.getBreakoutEndsAt() and Room.isParked() are currently unused public API, kept for symmetry; harmless.
- The frontend movePeerToMain ack handling is deliberately lenient: it applies ack.session only if present.

## Follow-up (25 Nov 2026): two participant-management tests broke on the Mac run

The user's first media-service run after this change was 259/261: both failures were the Room hand state tests in tests/participantManagement.test.ts, crashing in getPeerList at `this.parkedPeerIds.has(socketId)` — parkedPeerIds is undefined. Root cause is a test-setup gap, not a product bug: getPeerList now filters parked peers (this change), and parkedPeerIds is a class field initialised by the Room constructor, but the participant test builds a bare Object.create(Room.prototype) instance, so the constructor never runs and the field is missing. In production every Room is built through Room.create(), so the set always exists. Fix (one line, test only): the test's bareRoom helper now seeds `parkedPeerIds = new Set()`, alongside the id, peers, attendanceRows and io it already seeded. Lesson for future changes: any new constructor-initialised field a Room method reads must also be seeded in the bare-instance test helpers (participantManagement.test.ts and roomChatHistory.test.ts).
