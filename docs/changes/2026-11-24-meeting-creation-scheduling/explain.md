# Meeting creation & scheduling — explained

## Why a separate meetings-service

A meeting is a durable record with an owner, a schedule and a password
— nothing like the auth-service's users or the media-service's live
rooms. Giving it its own service keeps the same one-concern-per-service
shape the project already has (auth :4002, email :4003, media :4001,
AI :4004), so the meetings rules can change without touching auth or
the call path. It owns its own Mongo database, `lastmeetings`, and the
gateway routes it like the other services.

## Why the code is the room id

One identifier does three jobs: it is the database key, the room id in
the media-service, and the last part of the shareable link. That means
there is no mapping table to keep in sync, and a recurring class has
one stable link for every occurrence — the room itself is created fresh
in memory each time the class meets and dies when everyone leaves. The
code is long enough (10 chars, 58^10 combinations) that guessing a live
meeting is not feasible, which is what makes the link itself a secure
secret.

## Why the host comes from the owner, not the first joiner

The classroom roles slice made the first joiner the host, which is
right for an ad-hoc room but wrong for a class: a student joining five
minutes early would become host and could mute or remove the teacher.
For scheduled meetings the media-service asks the meetings-service who
owns the meeting and makes the owner host whenever they join. The
lookup is deliberately forgiving — if the meetings-service is down or
the code is not a meeting, the join falls back to first-joiner-is-host
instead of refusing a call that could still work.

## Why recurrence is expanded on read

Storing one row per occurrence would make the series easy to query but
hard to change: editing the series would mean updating hundreds of rows
and deciding which ones count. Expanding on read keeps the series as one
row — one edit changes everything — and the expansion is a pure function
with tests (daily/weekly/monthly, count/until, the 200 cap, the Jan 31
to Feb 28 to Mar 31 clamp). The price is that there is no per-occurrence
edit or cancel yet; that needs stored occurrences and is a later slice.

## Why teachers are checked from the token

The access token now carries the account's `name` and `role`, so any
service can authorize from the token alone without calling back to the
auth-service. A teacher's token picks the claim up on the next silent
refresh, so nobody has to log in again. Tokens issued before the claim
read as student — the safe direction.

## Why the password gates the link page, not the SFU

A password checked by the media-service on every join would need a
shared join-token scheme between the two services. The link page check
plus an unguessable code covers the classroom case: the password stops
someone who was forwarded the link, and the code stops everyone else.
The documented limit is that the direct room URL bypasses the password
— the same trust model the ad-hoc room codes already have.
