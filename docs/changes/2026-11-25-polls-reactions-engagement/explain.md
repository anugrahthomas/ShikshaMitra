# Polls, Reactions and Engagement — why it is built this way

## Why votes are normalised to arrays server-side

Single-choice and multi-choice votes arrive in different shapes, but tallying, voter lists, and the stored record should not branch on shape everywhere. Normalising both into Map of string to number array means one tally path serves both, and totalVotes is always the number of keys — people, not picks. The union type on the client (number or number array in myVotes) mirrors the same idea: the client must remember which shape it cast per poll, and voteIncludes hides the union from the panel.

## Why a new polls.ts helper module

The breakout work already set the pattern: pure helpers in src/call, unit-tested in tests, shared by the panel and the engine so client guards match the server rules exactly. Duration parsing, countdown formatting, correct-count math, and the create-poll payload builder all live there for the same reason — they are testable without a DOM or a socket, and the panel and engine cannot drift apart on the rules. The media-service mirrors it with pure helpers in validation.ts for the same reason.

## Why the server owns the poll timer

A countdown in any one client would close the poll for that client only, or race the others. The timer lives on the Room, mirroring the breakout timer pattern, so expiry closes the poll once for everyone and broadcasts the same poll-closed event a manual close sends. endsAt in the view is the single source of truth for the display; the client only renders the remaining time from it, and late joiners see the same countdown because endsAt rides in the join ack.

## Why the countdown lives in the panel, not Redux

The remaining time is derived state: endsAt is already in the PollView, and a 1-second tick only needs to re-render. Putting a ticking clock in Redux would churn the store every second for every client. The panel-level interval mirrors BreakoutPanel exactly, including cleanup when the last timed poll closes.

## Why the quiz answer is only read on a closed poll

pollCorrectCount returns null unless the poll is closed, is a quiz, and carries correctOptionIndex. The server never sends the answer while the poll is open, and the panel adds a second guard so a future server change cannot leak the answer into an open card through this UI. Storing the answer on the record but omitting it from the open view is what makes the reveal a server guarantee, not a UI promise.

## Why a quiz is single-choice only

A correct answer is one option index. Allowing multiple picks would make correct ambiguous — is a voter correct when they picked the right option plus a wrong one, or only when they picked exactly it? Rather than invent that rule, quiz plus allowMultiple is rejected outright, on both sides: quizPollError on the server and buildCreatePollPayload on the client. The form disables the multiple-answers checkbox while Quiz is on, so the combination is hard to reach by accident.

## Why participation is two flags, not a mode

Reactions and voting pause independently — a teacher may want reactions off during a test while polls stay open, or the reverse. Partial patches and a partial reducer payload keep the flag not mentioned. Moderators are never blocked because the block is computed as student AND flag off at the point of use (Controls, PollsPanel), not stored as a role-dependent value.

## Why the participation toggles live in PollsPanel

Poll voting is the thing being paused, and the panel is the moderator-only surface that already exists for poll controls. A separate panel would add a new entry point for two checkboxes. The toggles call setParticipation through the same run, busy, and error path as create and close, so a rejected change surfaces in the panel error line. The reaction toggle sits beside it because the two pauses are one teacher decision, even though reactions themselves live in Controls.

## Why the reaction throttle is in the engine, not the tray

The tray is one caller; the engine is the single choke point for every reaction send. A 500 ms ignore window there covers the tray, any future caller, and double taps, and it mirrors the server-side gap without duplicating the number in the UI.

## Why the cross-check fixes were needed

The two halves were built in parallel against a shared contract, and two mismatches only showed up at merge time. The media PollView omitted isQuiz while the frontend type required it, so server-sent polls arrived without the flag the panel reads — fixed by adding isQuiz to the media PollView interface and pollView() in room.ts, rather than making the frontend tolerate its absence, because the view should carry what the record stores. The two pre-existing type errors (the peer() helper in tests/callSlice.test.ts and the unused analyser field in src/call/subtitles.ts) would fail npm run build because the build typechecks tests; fixing them at merge time keeps the build green instead of recording them as known failures.

## What was not done, and why

- No scoring or leaderboards: a quiz here is a check for understanding, not an exam. The reveal plus voter names (non-anonymous) or aggregate counts (anonymous) already answers who got it right, and scoring rules (partial credit, timing) would be a new product decision.
- No per-voter correctness records: same reason — the existing voter-name lists on the correct option already answer who got it right for non-anonymous quizzes; a second list would duplicate data.
- No timer re-arm or duration change after creation: extending a live poll would need a new handler and a new broadcast, and the server timer would have to be re-armed safely. Re-creating the poll is the workaround until that is asked for.
- No component tests: the project has no testing-library, and the established rule is pure-logic plus slice tests only.
- No client-side countdown expiry action: the server is the authority on closing; a client-side close would race the server and could show a poll closed that the server still counts as open.
- No removal of existing votes when voting is paused: the pause is about new participation, not rewriting history. Votes cast before the pause stay counted.
- PollsPanel was rewritten rather than patched: the card needed per-poll draft state (multi-choice picks), which inline map rendering cannot hold — the PollCard extraction is what makes that state possible.
