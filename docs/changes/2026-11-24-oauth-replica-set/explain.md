# OAuth 500 — explained

## Why the log line mattered more than the browser error

The browser only ever shows {"error":"internal server error"} — the
global error handler deliberately hides the cause. The auth-service
terminal had the whole diagnosis in one line: Prisma needs a replica
set for the user update. Every earlier guess (client secret, redirect
URI, provider outage) died the moment that line was read, because the
throw came from the database layer, after both providers' exchanges
had already succeeded.

## Why a plain update needs a transaction at all

The update itself sets scalar fields (googleId, githubId) — nothing
that looks transactional. But the User model carries a relation
(refreshTokens), and Prisma's MongoDB connector runs updates on such
models inside a transaction to keep the document and its relations
consistent. The codebase already knew this: updateUser has a comment
saying the refresh-token replace steps run sequentially because
Prisma transactions need a replica set. The plain update at the end of
the same function was assumed to be exempt. It is not.

## Why the replica set was lost

The rs0 conversion happened in October, when signup started working.
The current Mongo came up standalone — most likely recreated with the
plain docker run command from the README, which had no --replSet flag.
That is why the README was fixed in the same change: the documented
command was the one that produced the failure. A replica set is not a
one-time conversion; it is a property of how the server is started,
and every recreate has to repeat it.

## The general lesson

A 500 that is identical across two independent providers is not two
failures — it is one failure in the code they share. And a database
that passes reads and simple writes is not necessarily healthy: the
operations that need transactions fail while the simple ones succeed,
so the breakage hides behind the flows that happen to avoid them.
