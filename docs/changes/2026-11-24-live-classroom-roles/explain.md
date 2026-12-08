# Live Classroom roles — explained

## Why one role, not two axes

The brief lists both "host and co-host" and "teacher and student
roles". Two separate axes (a meeting role and a classroom role) would
mean every permission check asks two questions and every UI badge
shows two labels. One role with four values covers the same ground:
the host runs the meeting, a co-host is the host's deputy, a teacher
is the classroom's instructor with moderation powers, and a student
participates. If a class ever needs a teacher who is not a moderator,
the split is one function (canModerate) away.

## Why the first joiner is the host

Rooms are created implicitly by joining a code — there is no meeting
record, no scheduler and no owner field yet. The only fact the server
has at join time is whether the room is empty. First joiner as host
matches how the product already works (anyone can start a room from
the join screen) and needs no account change: the auth-service User
model has no role field, and roles stay per-room and in-memory.
Scheduled meetings will change this — the creator will be recorded
then — but for instant meetings, first-in is the honest rule.

## Why the server pauses producers for mute-all

A mute-all that only broadcasts "please mute" trusts every client to
obey it; one modified client could keep talking. The server already
owns the producers, so it pauses them directly — the same mechanism
as an individual mute, with the same producer-paused events clients
already handle. The notice broadcast exists so a toast can say who did
it later. The one wrinkle is the muted peer's own mic button: the
server pause does not touch their local producer object, so the
client pauses it too when it sees its own producer-paused event —
otherwise unmuting would take two taps (one to pause locally, one to
resume).

## Why permission checks read the room every time

A role is not a claim stamped at join; it is a field on the peer that
the host can change at any moment. Every moderation handler reads
the caller's current role from the room before acting, so demoting a
co-host takes their powers away on the very next call — there is no
stale token or cached flag to go around. The same rule keeps the
client honest: the People panel hides buttons the role cannot use,
but the server is the authority, and a forged event gets an ack
error, not an action.

## Why removal and end-meeting wait 100ms

The notice ("removed" / "meeting-ended") and the disconnect are two
separate socket.io sends. Disconnecting in the same tick can drop the
notice before it is flushed, leaving the peer staring at a dead call
with no explanation. A 100ms gap is enough for the packet to leave
and short enough that nobody notices.

## Why the lock also locks the host out

A locked room rejects every new join, including a host who left and
came back — the server cannot tell a returning host from a stranger
without an owner record. The room is never stuck, though: the host's
departure promotes someone inside, and that person can unlock. When
scheduled meetings arrive with an owner, the lock can exempt the
owner; until then this is the documented edge.
