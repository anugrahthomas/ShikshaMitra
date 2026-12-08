import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFixtures, localDatabaseUrl, sha256, writeFixtures } from "./data.mjs";

const links = { invite: "invite", verify: "verify", reset: "reset" };
const build = (now) => buildFixtures(now, "account-hash", "room-hash", links);

test("seed identities remain stable and reports reference real seeded users and classes", () => {
  const first = build(Date.UTC(2026, 10, 1));
  const next = build(Date.UTC(2026, 10, 2));
  for (const kind of ["users", "invites", "meetings", "reports", "sessions"]) {
    assert.deepEqual(next[kind].map(({ id }) => id), first[kind].map(({ id }) => id));
  }
  assert.equal(next.users.filter(({ isAdmin }) => isAdmin).length, 1);
  assert.equal(next.users.find(({ isAdmin }) => isAdmin).role, "student");
  assert.equal(next.users.find(({ emailVerified }) => !emailVerified).emailVerificationTokenHash, sha256(links.verify));
  assert.equal(next.invites[0].tokenHash, sha256(links.invite));
  assert.equal(next.meetings.filter(({ passwordHash }) => passwordHash).length, 1);
  assert.equal(next.reports.length, 3);
  for (const report of next.reports) {
    assert.ok(next.meetings.some(({ code }) => code === report.meetingCode));
    for (const attendee of report.attendees) {
      assert.ok(next.users.some(({ id }) => id === attendee.userId));
      assert.equal(attendee.durationMs, attendee.leftAt - attendee.joinedAt);
    }
  }
});

test("seed URLs fail closed for remote, ambiguous, or missing database targets", () => {
  for (const url of [
    undefined, "mongodb://localhost", "mongodb+srv://localhost/db", "mongodb://db.example/db",
    "mongodb://localhost.evil.test/db", "mongodb://localhost,db.example/db",
  ]) {
    assert.throws(() => localDatabaseUrl(url));
  }
  assert.equal(new URL(localDatabaseUrl("mongodb://127.0.0.1:27018/test?authSource=admin")).searchParams.get("authSource"), "admin");
  assert.equal(new URL(localDatabaseUrl("mongodb://[::1]/test")).pathname, "/test");
});

test("rerunning updates only fixture IDs and never replaces a different record on a unique collision", async () => {
  const rows = new Map([["existing", { id: "existing", email: "user@example.test" }]]);
  const client = {
    async $runCommandRaw({ update, updates: [{ q, u, upsert }] }) {
      assert.equal(update, "User");
      assert.equal(upsert, true);
      const id = q._id.$oid;
      if ([...rows.values()].some((row) => row.id !== id && row.email === u.$set.email)) {
        return { ok: 1, writeErrors: [{ errmsg: "duplicate email" }] };
      }
      rows.set(id, { id, ...(rows.get(id) ?? u.$setOnInsert), ...u.$set });
      return { ok: 1 };
    },
  };
  await writeFixtures(client, "User", [{ id: "demo", email: "seed@example.test", status: "active" }]);
  await writeFixtures(client, "User", [{ id: "demo", email: "seed@example.test", status: "suspended" }]);
  assert.equal(rows.size, 2);
  assert.equal(rows.get("demo").status, "suspended");
  await assert.rejects(writeFixtures(client, "User", [{ id: "other-demo", email: "user@example.test" }]), /duplicate email/);
  assert.deepEqual(rows.get("existing"), { id: "existing", email: "user@example.test" });
});

test("related IDs use BSON ObjectIds and timestamps use BSON dates", async () => {
  const row = build(Date.UTC(2026, 10, 1)).sessions[0];
  const client = {
    async $runCommandRaw({ updates: [{ q, u }] }) {
      assert.deepEqual(q, { _id: { $oid: row.id } });
      assert.deepEqual(u.$set.userId, { $oid: row.userId });
      assert.deepEqual(u.$set.expiresAt, { $date: row.expiresAt.toISOString() });
      assert.ok(u.$setOnInsert.createdAt.$date);
      assert.equal(u.$set.updatedAt, undefined);
      return { ok: 1 };
    },
  };
  await writeFixtures(client, "RefreshToken", [row], { objectIds: ["userId"], timestamps: ["createdAt"] });
});
