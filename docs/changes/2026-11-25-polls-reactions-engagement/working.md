# Polls, Reactions and Engagement — how it works

## Multi-choice voting

- A poll with allowMultiple renders checkboxes instead of one-tap buttons. The draft selection lives in PollCard state, pre-filled from myVotes and synced when the stored vote changes.
- Vote sends optionIndices; Update vote (shown after voting, under the results) sends the new array and replaces the old selection server-side. myVotes stores the array.
- Percentages stay count divided by totalVotes, where totalVotes counts people — so multi-choice percentages can sum over 100 percent, which is correct.
- Single-choice is unchanged: one tap on an option button, results-only view after voting, no second vote in the UI. The server still rejects a second single-choice vote with already voted.
- Server-side, votes are normalised internally as Map of string to number array. tallyPollVotes and votersByOption accept ReadonlyMap of string to number or number array, so the same tally code serves both shapes. isValidPollOptionIndices is the pure guard: non-empty, distinct, in-range, else an ack error.

## Poll timer

- The create form takes an optional duration in minutes (1-60, blank means no limit) and converts it to durationSeconds (minutes times 60) for create-poll. parsePollDurationMinutes and pollDurationSeconds are the pure helpers; isValidPollDurationSeconds (10-3600) is the server-side guard and pollEndsAt computes endsAt from now plus durationSeconds.
- A card with endsAt shows Time remaining: M:SS left (or less than a minute left, or time is up). The panel runs one 1-second interval while any open poll has a time limit, mirroring BreakoutPanel; the countdown derives from endsAt in the view, so late joiners see the same remaining time.
- On expiry the server closes the poll; the existing poll-closed listener swaps the card to Closed. No client expiry handling exists — the timer lives on the Room server-side, mirroring the breakout timer pattern, and is cleared on manual close and on room close.

## Quiz polls

- The create form has a Quiz checkbox. When on, a radio next to each option input picks the correct answer, and the multiple-answers checkbox is disabled (a quiz is single-choice only). The correct index is mapped from the form inputs to the non-empty options actually sent.
- quizPollError is the server-side guard: correctOptionIndex is required exactly when isQuiz is true, and quiz plus allowMultiple is rejected with quiz polls are single-choice only. buildCreatePollPayload is the client-side mirror: it throws on quiz plus allowMultiple, quiz without a correct option, or durationSeconds outside 10-3600. The engine calls it before emitting create-poll, so a bad combination never reaches the server.
- While open, a quiz card shows only a Quiz label — the server never sends correctOptionIndex in an open view, and the panel adds a second guard so a future server change cannot leak the answer into an open card. After close, the correct option is marked with a check and Correct answer, and a line reads N of M answered correctly (N equals counts at correctOptionIndex, M equals totalVotes). pollCorrectCount returns null unless the poll is closed, is a quiz, and carries correctOptionIndex.
- For non-anonymous quizzes, the per-option voter names already show who picked the correct option. For anonymous quizzes only the aggregate counts exist.

## Teacher-controlled participation

- Redux holds participation: reactionsEnabled and pollVotingEnabled, both true by default. The join ack seeds it (the admitted ack flows through the same joinAck variable, so waiting-room joins are covered), and the participation-changed broadcast updates it live. joinStarted resets participation to true/true via initialState.
- PollsPanel shows a moderator-only Participation section (only when canCreate) with Allow reactions and Allow poll voting checkboxes calling set-participation through the same run, busy, and error path as create and close, so a rejected change surfaces in the panel error line.
- When voting is paused and the user is a student, vote controls in PollsPanel are disabled and the card shows Voting is paused by the teacher. When reactions are paused and the user is a student, the Controls reaction button is disabled with the title Reactions are paused by the teacher. Moderators are never blocked by either toggle — the block is computed as student AND flag off at the point of use, not stored as a role-dependent value.
- Server-side, set-participation is host, co-host, or teacher only (flat moderator), requires at least one flag present (participationPatchError), and broadcasts participation-changed with both flags. A STUDENT reaction while reactions are off acks with reactions are disabled; a STUDENT vote while voting is off acks with poll voting is disabled. Existing votes stand when voting is disabled mid-poll.

## Reaction throttle

- engine.sendReaction records the last sent timestamp and ignores a send within 500 ms of the previous one. The server enforces the same gap; this stops the tray spamming it. The timestamp updates before the emit, so a failed send still counts as a send for throttling.

## User runbook (run on the Mac — nothing was run, installed, or built there by the assistant)

### 1. Media-service tests, then restart the media-service

- In backend/services/media-service, run npm test. Expect 261 tests passing (238 before plus 23 new in tests/polls-engagement.test.ts).
- The media-service changed (room.ts, socket.ts, validation.ts), so restart it after the tests pass, before the two-tab checks. A stale running media-service will not have the new handlers, and create-poll with the new options will fail.

### 2. Frontend tests, then build

- In frontend, run npm test. Expect 325 tests passing (293 before plus 32 new in tests/polls.test.ts). This was verified 325 of 325 on the worker VM against fresh copies from the Mac, but it has not been run on the Mac.
- Then run npm run build in frontend. This is the merge check: the build typechecks tests, and it catches the two pre-existing type errors the coordinator fixed (the peer() helper in tests/callSlice.test.ts and the unused analyser field in src/call/subtitles.ts) if either fix did not land.

### 3. Two-tab checks (two browser tabs in the same meeting, one teacher or host, one student)

- Multi-choice voting: the teacher creates a poll with Allow multiple answers on. The student ticks two options and presses Vote, sees results plus the checkboxes, changes the selection, and presses Update vote. The tallies update and totalVotes still counts the student once.
- Poll timer: the teacher creates a poll with a 1-minute duration. Both tabs see the countdown tick from endsAt. At expiry the poll auto-closes on both tabs with no manual close.
- Quiz reveal: the teacher creates a quiz poll with a correct answer. While open, neither tab sees the answer. After close, both tabs see the Correct answer mark and N of M answered correctly. For a non-anonymous quiz, the teacher sees the voter names on the correct option and can tell who got it right.
- Anonymous quiz: the teacher creates an anonymous quiz poll. After close, both tabs see only the aggregate N of M line — no voter names anywhere.
- Reactions paused: the teacher unticks Allow reactions. The student reaction button is disabled with the title Reactions are paused by the teacher, and a reaction sent anyway is rejected. The teacher re-ticks it and the student can react again.
- Voting paused: the teacher unticks Allow poll voting. The student vote controls are disabled and the card shows Voting is paused by the teacher. The teacher re-ticks it and the student can vote again. Votes cast before the pause are still counted.
- Single-choice sanity: a plain poll with no options ticked still behaves as before — one tap to vote, results-only view after voting, no second vote.
