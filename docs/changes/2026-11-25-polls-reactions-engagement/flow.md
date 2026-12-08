# Polls, Reactions and Engagement — flows

## Create a multi-choice, timed, or quiz poll (moderator)

1. Moderator opens Polls, fills the question and options.
2. Optionally ticks Allow multiple answers, ticks Quiz and picks the correct option radio, and/or types a duration in minutes.
3. PollsPanel.create validates: duration must be 1-60 or blank; a quiz needs a non-empty correct option. It maps the correct radio to the index among the non-empty options sent, and disables multiple answers while Quiz is on.
4. onCreate calls engine.createPoll, which builds the wire payload with buildCreatePollPayload (throws on quiz plus allowMultiple, quiz without a correct option, or duration outside 10-3600 seconds) and emits create-poll.
5. The server validates with isValidPollDurationSeconds and quizPollError, stores the poll (with endsAt from pollEndsAt when timed, and the correct index on the record when a quiz), and starts the Room timer when a duration was given. The ack carries the PollView; the engine dispatches pollReceived. The server also broadcasts poll-created to the room.

## Vote in a multi-choice poll (student)

1. The open card renders checkboxes. The student picks options and presses Vote.
2. onVote calls engine.votePoll with the array; the engine emits vote-poll with pollId plus optionIndices.
3. The server validates with isValidPollOptionIndices, replaces any previous selection from that voter, and acks the updated view. The engine dispatches pollReceived and pollVoted with the array, so myVotes holds the selection and the card switches to results plus the checkboxes with Update vote below.
4. Pressing Update vote repeats the flow with the new array; the server replaces the previous selection. totalVotes counts the voter once throughout.

## Vote in a single-choice poll (unchanged)

1. The student taps an option button; the engine emits vote-poll with pollId plus optionIndex.
2. The server records the vote and acks the updated view; the card switches to results only. A second vote from the same student is rejected with already voted.

## Timed poll expiry

1. A timed poll arrives with endsAt (millisecond epoch). PollsPanel ticks once a second while any open poll has endsAt and renders the remaining time from endsAt.
2. At expiry the server timer fires, closes the poll, clears the timer, and broadcasts poll-closed; the existing listener dispatches pollReceived and the card flips to Closed. The client takes no expiry action itself.
3. A manual close before expiry clears the server timer, so no second close fires.

## Quiz reveal

1. While open, the server never sends correctOptionIndex and the card shows only a Quiz label.
2. On close (manual or timer), the server sends the view with correctOptionIndex. pollCorrectCount reads counts at correctOptionIndex; the card marks the option and shows N of M answered correctly.
3. For a non-anonymous quiz, the voter names listed under the correct option show who got it right. For an anonymous quiz there are no voter names, only the aggregate.

## Teacher pauses reactions or voting

1. A moderator unticks Allow reactions or Allow poll voting in the Participation section of PollsPanel.
2. engine.setParticipation emits set-participation with the patch. The server checks flat moderator, validates the patch, updates the Room flags, acks, and broadcasts participation-changed to the room.
3. Every client dispatches participationChanged. Students see the reaction button disabled (Controls, title Reactions are paused by the teacher) and/or the vote controls disabled with the Voting is paused by the teacher note. Moderators see no change to their own controls.
4. A student who joins later gets the current flags in the join ack (or admitted ack) and starts paused. Existing votes stand; only new votes are blocked.
5. Re-ticking restores the flag the same way, and student controls re-enable live.

## Reaction throttle

1. The user taps an emoji in the Controls tray; callActions.sendReaction calls engine.sendReaction.
2. If under 500 ms have passed since the last send, the call returns immediately and nothing is emitted. Otherwise the timestamp updates and the reaction is emitted; the server echoes it back to the room.

## Student blocked by a toggle (server path)

1. A student sends a reaction while reactionsEnabled is false, or a vote while pollVotingEnabled is false.
2. The server acks with an error (reactions are disabled, or poll voting is disabled) and emits nothing to the room. The client UI already disables the control, so this path is the backstop for a stale or tampered client.
