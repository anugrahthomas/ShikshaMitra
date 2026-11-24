# OAuth 500 — how to run and check it

## Fix (user runs these)

1. Check whether Mongo is a replica set right now:
     mongosh --eval "rs.status().ok"
   Expect 1. If it errors or the shell says the server is not running
   with --replSet, Mongo is standalone — that is the bug.
2. Make Mongo a single-node replica set. Local mongod (this machine,
   Homebrew): the config at /opt/homebrew/etc/mongod.conf already has
   the replication block added — just restart the service and
   initiate the set:
     brew services restart mongodb-community
     mongosh --eval "rs.initiate()"
   Note: if rs.initiate() answers "already initialized", that is
   fine — the set was initiated before (October) and only the config
   flag was lost; the restart already brought it back. Just verify
   step 4.
   If you start mongod by hand instead: stop it, then start with
   --replSet rs0 and the same dbpath, then run rs.initiate() as above.
   Existing data in the dbpath is kept — initiating on existing data
   is fine. Docker instead:
     docker stop mongo && docker rm mongo
     docker run -d -p 27017:27017 --name mongo mongo:7 --replSet rs0
     docker exec mongo mongosh --eval "rs.initiate()"
   Warning for Docker: recreating the container wipes the data unless
   a volume is attached. Check first with
   docker inspect mongo --format "{{.Mounts}}" — no volume means back
   up with mongodump first, or re-register after.
4. Verify the set is up:
     mongosh --eval "rs.status().ok"   (expect 1)
5. No auth-service restart is needed. Retry the Google button on the
   login page, then the GitHub button. Expect: consent screen, then
   redirect to the app, logged in. The auth-service log should show
   "oauth linked (google)" (or "oauth signup") with no "unhandled:"
   line after it.

## Quick check that the database path is healthy

  curl -k https://localhost:3000/api/auth/health

Expect {"ok":true,"service":"auth-service"}. A login with an
existing email/password account is the other discriminator: on
standalone Mongo, login works while OAuth linking fails — that split
is the signature of this bug.
