# Breakout Rooms — Working (Runbook)

Date: 25 November 2026
Change: docs/changes/2026-11-25-breakout-rooms/change.md

## What to run first

Run these on the Mac, in the last project. No new dependency was added and no database change was made, so there is no install or migration step for this change.

### Media-service

In backend/services/media-service, run npm test. Expect 238 total: 230 existing plus 8 new.

The 8 new tests are in tests/breakouts.test.ts: cleanBreakoutRoomName 1, isValidBreakoutDuration 1, breakoutEndsAt 1, isSameBreakoutIdentity 1, classifyMoveToMainTarget 4.

The media-service worker verified 27 of 27 in that file on its VM. tsc --noResolve shows only the pre-existing error set, identical to baseline; do not chase those errors.

Then restart the media-service. It changed: validation.ts, room.ts, and socket.ts.

### Frontend

In frontend, run npm test. Expect 293 total: 276 existing plus 17 new.

The 17 new tests are in tests/breakouts.test.ts: 5 countdown, 3 duration-parse, 3 name-normalize, and 6 visit and return reducer transitions.

Then run npm run build in frontend. This is the merge check over breakouts.ts, protocol.ts, callSlice.ts, engine.ts, BreakoutPanel.tsx, and CallPage.tsx. The frontend TSX in this change was verified by read-back only, not by tsc on the Mac, so do not skip the build.

The frontend worker verified 25 of 25 in that file on its VM, and tsc --strict --noEmit is clean for the changed files.

### Restart

Restart the media-service after the test run. The frontend is served by its own build or dev server as usual; restart or rebuild it the way you normally do after a frontend change.

## Two-tab checks

Use two browser tabs in the same meeting, signed in as two different people, one of them the host. A third tab helps for the broadcast and close-all checks. All checks assume breakout rooms were created first, from the host tab.

1. Rename shows in all tabs: as host, tap Rename on a room, type a new name, press Enter. The new name appears in the panel in every tab, including tabs that are inside a breakout room. Press Escape while editing instead: the name is unchanged.
2. Duration counts down and auto-recalls on expiry: as host, create rooms with a 1-minute time limit (use a 1-minute duration for this check, not a real meeting length). The panel shows a ticking countdown and the CallPage header shows a compact amber remaining-time chip. Wait for expiry: everyone is returned to the main room and the banner says Breakout time is up — everyone is back in the main room. While a session is running, try the change-duration input: Set re-arms the timer, Clear removes the limit and the countdown disappears.
3. Host visits a room and returns without a second host being promoted in main: as host, tap Visit on a room. You join that breakout room; the panel says You are visiting Breakout N and CallPage shows a Visiting chip with a return button. While visiting, open the People panel in the main room from the other tab and check there is no new host badge on anyone: nobody was promoted while you were away. Then tap Return to main room (or the chip button). You are back in main as host again, with the host badge. The Visit button on the room you visited is disabled while you are in it.
4. Manual assign moves a named participant to a chosen room: as host, use the per-peer select on the create form to assign the other person to a specific room, then create. They land in that room, not in the auto-split result. A host cannot be assigned to a room; the host select rejects it.
5. A single peer returns to main from the room select: while the other person is in a breakout room, as host choose Main room in their move select. Only that person comes back to main; everyone else stays where they are.
6. Broadcast reaches all rooms: as host, send a broadcast. It appears as a chat message in the main room and in every breakout room.
7. Close-all returns everyone and ends the session: as host, tap Close all rooms. Everyone is back in the main room and the session is over: the panel no longer shows rooms, and the rooms cannot be re-entered. Compare with Recall everyone, which brings everyone back but leaves the session to end on the server's own path.
8. Move between rooms still works: as host, move the other person from one breakout room to another with the move select. They arrive in the new room and their old room no longer lists them. This is the relink fix: before it, a moved peer rejoined on a fresh socket id and the roster went stale.

## If the build or tests fail

### Frontend npm run build fails

Read the first error, not the last. This change touched the shared call files, so the usual suspects are:

- An action used in engine or CallPage but missing from the explicit export list in callSlice.ts. Check that the visitingBreakout reducers are exported.
- A missing or misnamed import among the new or changed files: breakouts, protocol, engine, callSlice, BreakoutPanel, CallPage.
- A type mismatch on BreakoutMovedIn or BreakoutRecalledIn in protocol.ts, especially breakoutIndex as a number or null, and BreakoutSession with endsAt as a number or null.

Fix the named file, rebuild, and report the error and the fix. Do not edit a file you have not read.

### Media-service npm test fails

- If a classifyMoveToMainTarget test fails, re-read it in room.ts: in-roster or physically in a breakout room is ok; in main is already-in-main; elsewhere is not-in-breakout.
- If a breakoutEndsAt test fails, re-read it in validation.ts: it adds durationMinutes to the given now, or to the current time when now is absent.
- If a cleanBreakoutRoomName test fails, re-read it: trim, then 1 to 40 characters.
- If the total is not 238, count test( across the test files before assuming a failure. The expected baseline is 230, the total after participant management.
- If an older suite fails, check whether it failed before this change. A failure in an unrelated suite is not evidence this change broke it.

### Frontend npm test fails

- If a countdown test fails, re-read formatBreakoutRemaining in breakouts.ts: 12:34 left, less than a minute left, time is up, or null when unlimited.
- If a duration-parse test fails, re-read parseBreakoutDurationMinutes: it accepts 1 to 180 and rejects anything else, including 0, which means clear, not a duration.
- If a visit reducer test fails, re-read callSlice.ts: visitingBreakout is set from the visit true flag on inbound breakout-moved, cleared on breakoutIndex null, breakoutRecalled, and callEnded, and preserved across moves by joinStarted.

### The two-tab checks fail

- Rename does nothing: check the role. Only the host can rename. A rename with a name longer than 40 characters or only whitespace is rejected by the server rule.
- No countdown shows: check the session was created with a duration. A session created without one is unlimited and shows no countdown; use the change-duration input to add one.
- The host is not host after returning from a visit: check the return was quick. If a visit or return takes over 30 seconds, the transit timer treats the host as disconnected and promotion runs; they rejoin main as a regular peer. Report it if it happens inside 30 seconds.
- A second host badge appears in main while the host is visiting: report it. The park design exists precisely to prevent this; the parked record keeps the host role and the open attendance row, and no promotion should run.
- Host controls do nothing while visiting: that is by design. Recall, rename, set-duration, close, and broadcast are host controls in the main room; while visiting, the host's current room is the breakout, where their role is their account role. Return to main first; move-to-main self-return is the only host action available from inside a breakout.
- A moved peer still shows in their old room: check the media-service was restarted after this change. The relink fix lives in room.ts.
- Close-all leaves rooms listed in the panel: check the media-service was restarted. Close-all deletes the Room instances after recalling; a stale panel means the frontend was not rebuilt or the tabs were not hard-refreshed.

## Known limits to keep in mind while testing

One duration covers the whole session; there are no per-room durations and no extension control. Re-setting the duration to a new value re-arms the timer and is the closest thing to an extension. Host controls do not work while visiting; return to main first. If a visiting host takes over 30 seconds to arrive or return, the transit timer treats them as disconnected. Room.getBreakoutEndsAt() and Room.isParked() are unused public API, kept for symmetry. The frontend movePeerToMain ack handling is deliberately lenient: it applies ack.session only if present. See change.md for the full list.
