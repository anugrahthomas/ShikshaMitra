# Account role — explained

## Why the role is on the account, not the join

A classroom role is about who someone is, not what they feel like
being in one call. Asking on every join invites mistakes (a teacher
joining as a student by accident, a student joining as a teacher on
purpose) and repeats a question whose answer never changes. The
account already carries identity — name, avatar, verified email — so
the classroom identity belongs next to it, set once in the profile
and carried into every meeting automatically.

## Why teacher/student, not host

The account role answers "what kind of participant is this person",
not "who runs this meeting". Host is a per-meeting fact: whoever
starts the room runs it, and it passes to someone else when they
leave. Putting host on the account would mean a teacher who joins
second could claim the meeting over the person who started it. The
two roles stay separate on purpose: the account decides teacher vs
student, the room decides host vs everyone else, and the host can
promote a teacher to co-host from People.

## Why the signup form does not ask

Signup is already the longest form in the product, and most accounts
are students. Defaulting to student keeps signup unchanged and lets
the small number of teachers set it once in the Dashboard. If
teachers become the common case, the signup question is a one-field
addition — the backend already accepts the role anywhere a user is
created or updated.

## Why old accounts default to student

The field is new, so every existing row lacks it. Treating a missing
role as student is the safe direction: nobody gains moderation powers
from a migration. A teacher with an old account sets it once in the
profile. The fallback lives in toUser, not in the schema, so the
database never has to be backfilled.
