# Breakout Rooms — Flow

Date: 25 November 2026
This file traces a rename, a duration expiry, a close-all, a single-peer return to main, and a host visit end to end. File names are given without code formatting so they can be searched as written.

## Renaming a room

1. The host taps Rename on a room in BreakoutPanel.tsx. The button turns into an inline input, pre-filled with the current name, 40-character max.
2. Enter calls callActions.renameBreakout, which in engine.ts emits rename-breakout with breakoutIndex and name and waits for the server ack. Escape cancels and restores the button; nothing is sent.
3. In the media-service, socket.ts handles rename-breakout. The gate is host-only. The name is cleaned with cleanBreakoutRoomName in validation.ts: trimmed, 1 to 40 characters. The frontend mirrors the rule with normalizeBreakoutName in src/call/breakouts.ts so an invalid name is caught before it is sent.
4. On success the server calls Room.renameBreakoutRoom, which updates the stored name, and acks with ok true and the updated session.
5. The server broadcasts breakout-updated with session to the main room AND every breakout room. Every tab re-renders the room name wherever it is shown. Existing handlers keep their original broadcast scope; only the new handlers broadcast to main plus every breakout room.

## A duration counting down and expiring

1. The host creates rooms with a time limit in the create form in BreakoutPanel.tsx: the Time limit (minutes, optional) input is parsed by parseBreakoutDurationMinutes in src/call/breakouts.ts, which accepts 1 to 180 and rejects anything else. A blank input means no limit.
2. The frontend emits create-breakouts with durationMinutes. In the media-service, socket.ts validates it with isValidBreakoutDuration, and breakoutEndsAt(durationMinutes, now) computes the expiry as now plus the duration. The session view is now rooms plus endsAt, a number or null.
3. The server stores the timer handle on the main Room. The handle is cleared on every session-end path: recall, close-all, end-meeting, and main-room close, so no timer can outlive its session.
4. In the frontend, the panel shows a ticking countdown via formatBreakoutRemaining: 12:34 left, less than a minute left, time is up, or null when unlimited. CallPage.tsx shows a compact amber remaining-time chip in the header. While a session is running, the change-duration input with Set and Clear calls callActions.setBreakoutDuration, which emits set-breakout-duration with minutes: 1 to 180 re-arms the timer, 0 clears the limit, and the updated session is broadcast.
5. On expiry the server recalls exactly like a manual recall, with reason time-up. Every peer gets breakout-recalled with mainRoomId and reason time-up, and returns to main. In the frontend, engine.ts sees reason time-up and sets the existing activityNotice to Breakout time is up — everyone is back in the main room, shown in the amber banner. The old No time limit in v1 footer is gone.

## Closing all rooms

1. The host taps Close all rooms in BreakoutPanel.tsx, beside Recall everyone. The panel carries a one-line hint explaining the difference: recall brings everyone back and leaves the session to end on the server's own path; close-all ends the session right away.
2. Tapping it calls callActions.closeBreakouts, which in engine.ts emits close-breakouts with no payload and waits for the ack.
3. In the media-service, socket.ts handles close-breakouts. The gate is host-only. The handler reuses the recall core: every peer gets breakout-recalled with reason host and returns to main.
4. Immediately after the recall, the server closes and deletes the breakout Room instances: room.close(), removed from the rooms map, chat files cleaned. Nobody is disconnected and the meeting is not ended. The ack is ok true.
5. The session is gone, so the panel no longer shows rooms and the rooms cannot be re-entered. A later create-breakouts starts a fresh session.

## One peer returning to main

1. The host opens the move select for a member in BreakoutPanel.tsx and chooses Main room. The select calls callActions.movePeerToMain, which in engine.ts emits move-to-main with socketId and waits for the ack.
2. In the media-service, socket.ts handles move-to-main. The gate is host-only. The target is classified by the pure core classifyMoveToMainTarget in room.ts: a peer who is in the roster or physically in a breakout room is ok; a peer already in main is already-in-main; a peer elsewhere is not-in-breakout.
3. The roster is updated first, then the target gets breakout-moved with roomId set to the main room id, breakoutIndex null, and session. The ack is ok true plus session.
4. In the frontend, breakoutMoved and BreakoutMovedIn accept breakoutIndex as a number or null. switchRoom re-applies the session with a null index, so the peer's myBreakoutIndex is cleared; previously a null-index move would have left a stale myBreakoutIndex. Only that peer moves; everyone else stays where they are.
5. The relink fix matters here too. A moved peer rejoins on a fresh socket id, so the v1 roster went stale after any move. Room.relinkBreakoutMember relinks the roster entry by display name when joining a breakout, but only when exactly one member of that room matches. A same-name collision means no relink; move-to-main still works via the peer's current room as fallback.

## A host visiting a breakout room

1. The host taps Visit on a room in BreakoutPanel.tsx. The button calls callActions.visitBreakout, which in engine.ts emits visit-breakout with breakoutIndex and waits for the ack. A second visit while one is in progress is rejected by the server. The button on the room being visited shows Visiting and is disabled.
2. In the media-service, socket.ts handles visit-breakout. The gate is host-only. The host is added to the target room's roster and a visitingHost marker with socketId and breakoutIndex is set on the main room.
3. The host then leaves the main room through the normal leave path. In leaveRoom the visit is recognised before removePeer: Room.parkPeer() tears the host's media down but KEEPS the peer record, role host, with the attendance row still open. Because the peer record is never removed, no promotion runs and the main room never closes, even when the host was alone in main. This is the whole point of parking: a leave would have promoted someone else and possibly closed the room.
4. The host joins the breakout through the normal join path. They are recognised by identity match against the parked record and get their account role, never host of the breakout, even arriving first in an empty one.
5. In the frontend, the inbound breakout-moved carries visit true, and callSlice sets visitingBreakout true. The panel shows You are visiting Breakout N plus Return to main room, and CallPage shows a Visiting chip plus return button near the room-name badge. joinStarted preserves visitingBreakout across moves. Role is untouched and moderation is untouched.
6. Return is the host's own move-to-main: callActions.returnToMain emits move-to-main with the own socketId. The marker is cleared and the parked record is adopted onto the fresh socket in join-room via adoptParkedPeer, restoring them as host, including skipping the duplicate-session check, the waiting room, and the owner-demotion guard. visitingBreakout is cleared when breakoutIndex null arrives.
7. The visit also ends by recall, close, or expiry: recall, close-all, and the duration timer all return the host too, and visitingBreakout is cleared on breakoutRecalled and callEnded.
8. Failure paths: if the host disconnects while visiting, the parked record is cleaned up, promotion runs normally, and main closes like any last-peer leave if it empties. End-meeting clears the timer and the marker, and its breakout sweep disconnects the visitor. A 30 second transit timer covers the host dying between rooms: they are treated as disconnected mid-visit and promotion runs.
9. While visiting, host controls do not work: recall, rename, set-duration, close, and broadcast are host controls in the main room, and the host's current room is the breakout, where their role is their account role. They must return to main first; move-to-main self-return is the only host action available from inside a breakout.
