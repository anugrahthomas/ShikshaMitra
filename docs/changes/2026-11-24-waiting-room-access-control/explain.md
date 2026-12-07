# Explain — Waiting Room & Access Control

## Why audit first

The user listed 11 items as if all needed building. Seven were already present from the roles slice, the meetings build and Module 6. Rebuilding them would have duplicated working code and risked regressions in the most-touched files in the project. The audit took one worker and confirmed the split exactly as assessed, with one correction: removal was described as rank-ordered in the earlier audit-fix notes, but the code only enforced host immunity. That gap was real, small, and squarely inside the user's list, so it was fixed rather than reported and left.

## Why the join token uses the shared secret

The meetings-service and the media-service already share JWT_SECRET (both configs require it, both verify access tokens with it). The meetings-service signing a short-lived meeting-join token and the media-service verifying it with its existing jwt.verify path needed no new endpoint, no new secret, and no new network call on the join path. The alternative — a verify endpoint on the meetings-service behind INTERNAL_API_KEY — would have added a round trip to every password join and a new failure mode (a meetings-service outage would then block password joins even when the meeting detail was already fetched). The token is bound to the meeting code only, not to a user: the meeting password itself is shared, so user-binding would add complexity without adding security — anyone who knows the password can get a token for the code. The token is shareable within its 10-minute life; that is the same exposure as the password, time-boxed.

## Why the roomId heuristic, and why it is only a heuristic

The direct-URL bypass existed because the meeting lookup was keyed solely on the client-supplied meetingId. Making roomId itself trigger the lookup closes the bypass without changing any client: a 10-char code in the meeting alphabet is looked up, anything else falls through to ad-hoc rules, and a 404 still means ad-hoc. It is a heuristic because nothing enforces code formats on typed input — a user can type a 10-char ad-hoc code and trigger a wasted lookup (harmless: 404 falls back), and a meeting code used as a plain room code is now correctly treated as a meeting. The real security boundary is the join token, not the code length.

## Why the flags default in the store, not the schema

Prisma cannot express "default true for scheduled, false for instant" — a column default is one value. So the schema defaults both flags to true (the scheduled behaviour, and the correct reading for old rows that predate the fields), and meetingStore.createMeeting resolves input.requireHostFirst ?? (type === "instant" ? false : true). The media-service mirrors this: a missing or non-boolean flag in the fetched meeting detail reads as true. An explicit value always wins over the default, on create and on PATCH.

## Why admit-all is host/co-host only

Single admit is any moderator (host, co-host, teacher). Bulk admit is a bigger action — one click moves everyone waiting into the call — so it is restricted to host and co-host. The button follows the same rule on the frontend and never renders for teachers, matching the server. The single-admit path was extracted into the shared admitOneWaiting helper so the two cannot drift apart.

## Why the duplicate check sits where it does

It runs after cancelled/sign-in/not-started and before the password gate and waiting-room parking. That ordering means a duplicate never consumes a password attempt (the password limiter is per IP+code, so a duplicate tab hammering join would otherwise burn attempts) and never parks in the waiting room. The same-socket exemption matters because the client re-emits join-room while waiting; without it, a waiting peer's own re-join would look like a duplicate of itself. Guests are exempt by necessity: with no userId there is nothing to match on, and inventing fingerprinting would be a privacy and reliability problem for a classroom tool.

## Why the waiting reason is stored on the entry

Host-first and admission waiting look identical from the outside — a parked socket. The reason has to live on the waiting-list entry so the owner-join auto-admit can take exactly the "host" waiters and leave the "admission" ones parked, and so moderators can see why each person is waiting. The join ack carries waitingReason so the waiting screen can say "Waiting for the host to join" instead of the generic admission copy; the distinction is the difference between "someone needs to click Admit" and "nobody can do anything until the teacher arrives".

## What was deliberately not built

- No password prompt on the Join page. A typed room code for a password meeting fails with a clear message directing the user to the link page. Adding a password field to the Join page would duplicate the link-page flow and the token plumbing for a path that is meant to be ad-hoc.
- No user-binding on the join token (see above).
- No guest deduplication (see above).
- No change to the fail-closed lookup semantics: 404 still means ad-hoc, network/5xx/timeout still refuse the join. The roomId heuristic plugs into that existing rule rather than inventing a new one.
