# OAuth 500 — MongoDB must run as a replica set

## The bug

After the HTTPS fixes, the Google and GitHub callbacks both reached
the auth-service and both returned {"error":"internal server error"}.
Same error on both providers, so the failure was in the code they
share, not in either provider's token exchange.

## Root cause (from the auth-service log)

  PrismaClientKnownRequestError:
  Invalid prisma.user.update() invocation in
  .../src/store/userStore.ts:169:23
  Prisma needs to perform transactions, which requires your MongoDB
  server to be run as a replica set.

MongoDB is running, but as a standalone server, not as the single-node
replica set rs0 it was converted to in October. The callback takes the
link-by-email branch (an account with the same email already exists),
which calls updateUser to store the provider id — and Prisma runs that
update inside a transaction. MongoDB refuses transactions on a
standalone server, so the update throws and the global error handler
returns the 500.

Why it hid for so long: signup and login can still work on standalone
Mongo (their writes do not need a transaction), so the database looked
healthy while every updateUser path — OAuth linking, password change,
profile update — was broken.

## The fix (user runs this; no code change)

Restart Mongo as a single-node replica set and initiate it. Local
mongod (this machine, Homebrew): /opt/homebrew/etc/mongod.conf now
carries the replication block (replSetName: rs0) — restart and
initiate:

  brew services restart mongodb-community
  mongosh --eval "rs.initiate()"

  Verify:
    mongosh --eval "rs.status().ok"   (expect 1)

Existing data in the dbpath is kept. Docker instead:

  docker stop mongo && docker rm mongo
  docker run -d -p 27017:27017 --name mongo mongo:7 --replSet rs0
  docker exec mongo mongosh --eval "rs.initiate()"

Warning (Docker only): recreating the container wipes the data unless
a volume is attached. Check first with:
  docker inspect mongo --format "{{.Mounts}}"
If there is no volume, the users in the container are lost on
recreate — back them up first (mongodump) or re-register after.
No auth-service restart is needed: Prisma reconnects on the next
query. Then retry the Google/GitHub button from the login page.

## Docs fixed alongside

- backend/services/auth-service/README.md: the Mongo start command
  now uses --replSet rs0 plus rs.initiate(), and the Notes section
  states the replica-set requirement. The old plain docker run command
  is what produced this failure — it let signup work while breaking
  every user update.
