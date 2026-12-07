# Polls, Reactions and Engagement — Change

Date: 25 November 2026
Scope: polls, reactions and engagement in the last project — multiple-choice polls, poll timers, quiz-style polls, and teacher-controlled participation (reactions and poll voting toggles), across the media-service and the frontend. No change to chat, whiteboard, breakout rooms, recording, attendance, subtitles, waiting room, or participant management except where a shared file is named below.

## What changed and why

Polls were single-choice, untimed, and always open to every student, and reactions could not be paused. A teacher running a quick check for understanding had no way to let students pick more than one answer, no way to time-box a poll, no way to run a quiz with a revealed answer, and no way to pause reactions or voting while the class settled. This change adds all four, with the server as the authority on every rule and the frontend as the surface that shows them.

## What was built

### Media-service — backend/services/media-service/

- validation.ts: new pure helpers isValidPollOptionIndices, isValidPollDurationSeconds, pollEndsAt, quizPollError, and participationPatchError, plus POLL_DURATION_MIN_SECONDS and POLL_DURATION_MAX_SECONDS (10 and 3600). tallyPollVotes and votersByOption now accept ReadonlyMap of string to number or number array, so they tally both single-choice and multi-choice votes.
- room.ts (mediasoup): PollRecord and PollView gain allowMultiple, isQuiz, correctOptionIndex on the record, and endsAt on the view; the poll timer lives on the Room, mirroring the breakout timer pattern. Room flags reactionsEnabled and pollVotingEnabled, both default true. pollView() now includes isQuiz (coordinator fix, see below).
- socket.ts: create-poll gains optional allowMultiple (boolean, default false), durationSeconds (integer 10-3600), isQuiz (boolean, default false), and correctOptionIndex (required exactly when isQuiz is true). New acked handler set-participation. Broadcast participation-changed. The protocol comment block and README protocol tables were updated.
- README.md: protocol tables updated for the new create-poll options, the set-participation handler, and the participation-changed broadcast.
- tests/polls-engagement.test.ts (new): 23 tests.

### Multiple-choice polls, exact

- create-poll with allowMultiple true accepts votes shaped as pollId plus optionIndices: a non-empty array of distinct in-range indices, else an ack error.
- A re-vote while the poll is open replaces the previous selection. Single-choice is unchanged: a vote shaped as pollId plus optionIndex, and a second vote is still rejected with already voted.
- Votes are normalised internally as Map of string to number array. totalVotes counts voters (people), not options picked, so multi-choice percentages can sum over 100 percent, which is correct.

### Poll timer, exact

- durationSeconds is optional; without it the poll has no timer and the view has no endsAt. endsAt is a millisecond epoch, present only on timed polls, and rides in the join ack via getPollViews(), so late joiners see the same remaining time.
- The server owns the countdown. On expiry it auto-closes the poll and broadcasts the same poll-closed event (poll object) as a manual close. The timer is cleared on manual close and on room close.

### Quiz-style polls, exact

- isQuiz true requires correctOptionIndex; quiz plus allowMultiple is rejected with quiz polls are single-choice only. The correct index is stored on the PollRecord and NEVER in a PollView while the poll is open.
- On close (manual or timer) the closed view gains correctOptionIndex — the reveal. PollView also carries isQuiz as a boolean.
- No scoring, no leaderboard, and no per-voter correctness records. For a non-anonymous quiz the voter names on the correct option already show who got it right; for an anonymous quiz the counts give only the aggregate.

### Teacher-controlled participation, exact

- Room flags reactionsEnabled and pollVotingEnabled, both default true. set-participation takes a patch with reactionsEnabled and/or pollVotingEnabled (at least one present) and is host, co-host, or teacher only — flat moderator, like mute-all, with no rank ordering.
- Broadcast participation-changed carries reactionsEnabled and pollVotingEnabled. The join ack and the waiting-room admitted event both carry participation, so a student admitted later starts with the current flags.
- Enforcement: a STUDENT reaction while reactions are off acks with reactions are disabled; a STUDENT vote while voting is off acks with poll voting is disabled. Moderators are never blocked by either flag.
- Existing votes stand when voting is disabled mid-poll; disabling only blocks new votes.

### Frontend — frontend/

- src/call/polls.ts (new): pure helpers parsePollDurationMinutes, pollDurationSeconds, formatPollRemaining, voteIncludes, toggleMultiSelection, pollCorrectCount, and buildCreatePollPayload.
- src/call/protocol.ts: PollView gains allowMultiple (boolean), isQuiz (boolean), endsAt (optional number), and correctOptionIndex (optional number); new PollCreateOptions, ParticipationState, ParticipationChangedIn, SetParticipationPatch, and ParticipationAck; JoinAck gains optional participation; poll duration constants 1-60 minutes.
- src/store/callSlice.ts: myVotes is now Record of string to number or number array; new participation state (defaults true/true) plus participationChanged reducer, exported in the action list.
- src/call/engine.ts: createPoll takes question, options, anonymous, and optional options; votePoll takes pollId plus a single index or an array; new setParticipation; participation-changed listener; participation seeded from the join ack (the admitted ack flows through the same joinAck variable, so waiting-room joins are covered); sendReaction gains a 500 ms client-side throttle (the server already enforces the gap).
- src/components/Video/PollsPanel.tsx — rewritten (500 lines): create form gains Allow multiple answers (disabled when Quiz is on), Quiz checkbox plus a correct-answer radio per option, and an optional duration in minutes (1-60); per-card countdown ticking from endsAt; multi-choice checkboxes plus Vote and Update vote; closed-quiz reveal (Correct answer check plus N of M answered correctly); moderator-only Participation section with the two toggles; Voting is paused by the teacher note. Single-choice behaviour is unchanged. A voted multi-choice poll shows results PLUS the checkboxes with Update vote below, so the voter sees tallies while changing their pick.
- src/components/Video/Controls.tsx: reaction button takes reactionsPaused prop, disabled with title Reactions are paused by the teacher; the tray emoji send is guarded too.
- src/pages/CallPage.tsx: wires participation, isStudent, and onSetParticipation into PollsPanel, and reactionsPaused into Controls (student and reactions not enabled).
- tests/polls.test.ts (new): 32 tests.
- tests/callSlice.test.ts: poll helper gains allowMultiple and isQuiz (required PollView fields).

### Emoji set, unchanged

- REACTION_EMOJIS is still exactly the 10 emojis, clap, thumbs up, and heart (the smiling face with hearts) all present; there is no plain red heart — the heart is the smiling face with hearts. Nothing about the emoji set changed in this work.

## Wire contract, exact

- create-poll: question, options, anonymous, plus optional allowMultiple, durationSeconds (10-3600), isQuiz, correctOptionIndex (required exactly when isQuiz is true, never with allowMultiple). Optional fields are omitted, never sent as undefined.
- vote-poll: single-choice sends pollId plus optionIndex; multi-choice sends pollId plus optionIndices. A re-vote replaces the previous selection (multi-choice only; single-choice re-vote is rejected).
- set-participation: patch with optional reactionsEnabled and/or pollVotingEnabled; server acks and broadcasts participation-changed.
- Join ack and admitted event seed participation; both flags default true when absent.
- poll-closed carries the poll view; on a closed quiz poll that view includes correctOptionIndex.

## Cross-check fixes (coordinator, found while merging the two halves)

1. The media PollView initially omitted isQuiz while the frontend type required it, so server-sent polls arrived without it. Fixed by adding isQuiz to the media PollView interface and pollView() in room.ts.
2. Two pre-existing type errors that would fail npm run build (the build typechecks tests): the peer() helper in frontend/tests/callSlice.test.ts returned possibly-undefined — it now throws when the peer is missing, the same fail-loud behaviour for tests. The never-read private analyser field in frontend/src/call/subtitles.ts was removed — the local analyser in start() still drives the level sampling via its closure, behaviour unchanged.

## Files changed

Media-service: src/signaling/validation.ts, src/mediasoup/room.ts, src/signaling/socket.ts, README.md, tests/polls-engagement.test.ts (new).

Frontend: src/call/polls.ts (new), src/call/protocol.ts, src/store/callSlice.ts, src/call/engine.ts, src/components/Video/PollsPanel.tsx, src/components/Video/Controls.tsx, src/pages/CallPage.tsx, tests/polls.test.ts (new), tests/callSlice.test.ts, src/call/subtitles.ts.

## Tests

- Media-service, 23 new: tests/polls-engagement.test.ts. Expected total on the Mac: 261 (238 before plus 23).
- Frontend, 32 new: tests/polls.test.ts. Full frontend suite verified 325 passed, 0 failed (31 files) on the worker VM against fresh copies from the Mac. Was 293; the 32 new tests are all in tests/polls.test.ts.
- Targeted tsc 6.0.2 with the project settings: zero errors in any touched or new frontend file, after the two cross-check fixes above. The frontend worker noted five pre-existing errors elsewhere before those fixes; the two named in the cross-check fixes are now fixed, and npm run build on the Mac is the merge check for the rest.
- No socket-handler tests. The new handlers are covered only through the tested pure cores, the same as every other handler in this service; no socket.io handler harness exists.
- Tests were NOT run on the Mac by anyone. The expected totals (media-service 261, frontend 325) are arithmetic plus VM-verified, not Mac runs. The user runs npm test on the Mac; see working.md.

## Known limits — deliberately left out

- No scoring or leaderboards for quizzes, and no per-voter correctness records. The voter names on the correct option (non-anonymous) and the aggregate counts (anonymous) already answer who got it right.
- No timer re-arm or change handler: there is no way to extend or change a poll duration after creation. Re-creating the poll is the workaround.
- No component or DOM tests (no testing-library in the project). Pure-logic and slice tests only, per the project rule.
- No client-side countdown expiry action: the server is the authority on closing; a client-side close would race the server.
- Disabling voting mid-poll does not remove existing votes, and disabling reactions does not remove reactions already sent.
- Participation toggles are flat moderator (host, co-host, teacher), not rank-ordered. A teacher can pause reactions or voting for the whole room, including the host.
