import { createHash, randomBytes } from "node:crypto";
import fixtures from "../../frontend/src/dev/fixtures.json" with { type: "json" };

export const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const fixtureId = (key) => sha256(`shikshamitra-dev:${key}`).slice(0, 24);
const hour = 3_600_000;

export function buildFixtures(now, passwordHash, roomPasswordHash, links) {
  const offset = (hours) => new Date(now + hours * hour);
  const users = fixtures.accounts.map((account) => ({
    id: fixtureId(account.key),
    email: account.email,
    name: account.name,
    role: account.role,
    isAdmin: account.isAdmin ?? false,
    status: account.status ?? "active",
    emailVerified: account.emailVerified ?? true,
    passwordHash,
    emailVerificationTokenHash: account.key === "unverified" ? sha256(links.verify) : null,
    emailVerificationExpiresAt: account.key === "unverified" ? offset(24) : null,
    passwordResetTokenHash: account.key === "student2" ? sha256(links.reset) : null,
    passwordResetExpiresAt: account.key === "student2" ? offset(1) : null,
  }));
  const [admin, teacher, student, student2] = users;
  const invites = ["pending", "used", "expired"].map((state) => ({
    id: fixtureId(`invite:${state}`),
    email: `invite-${state}@shikshamitra.example.test`,
    role: "student",
    tokenHash: state === "pending" ? sha256(links.invite) : randomBytes(32).toString("hex"),
    invitedById: admin.id,
    invitedByName: admin.name,
    usedAt: state === "used" ? offset(-1) : null,
    expiresAt: offset(state === "expired" ? -24 : 24 * 7),
  }));
  const meetings = fixtures.meetings.map((meeting) => ({
    id: fixtureId(`meeting:${meeting.code}`),
    code: meeting.code,
    title: meeting.title,
    description: `Development fixture for ${meeting.label.toLowerCase()}.`,
    ownerId: teacher.id,
    ownerName: teacher.name,
    format: meeting.format,
    type: meeting.instant ? "instant" : "scheduled",
    status: meeting.cancelled ? "cancelled" : "scheduled",
    startAt: offset(meeting.offsetHours),
    endAt: meeting.instant ? null : offset(meeting.offsetHours + 1),
    timezone: "Asia/Kolkata",
    passwordHash: meeting.protected ? roomPasswordHash : null,
    requireHostFirst: meeting.protected ?? false,
    preventDuplicates: !meeting.instant,
    recurrence: meeting.recurring ? { freq: "weekly", interval: 1, count: 4 } : null,
  }));
  const completedCode = fixtures.meetings.find((meeting) => meeting.reports).code;
  const reports = [-72, -48, -24].map((start, index) => {
    const startedAt = offset(start);
    const endedAt = offset(start + 1);
    const attendees = [teacher, student, student2].map((user, position) => {
      const joinedAt = startedAt.getTime() + position * 120_000;
      const leftAt = endedAt.getTime() - position * 90_000;
      return { name: user.name, userId: user.id, joinedAt, leftAt, durationMs: leftAt - joinedAt, joinCount: 1 };
    });
    return {
      id: fixtureId(`attendance:${index}`),
      meetingCode: completedCode,
      roomId: completedCode,
      startedAt,
      endedAt,
      attendees,
      qualitySummary: {
        sampledAt: endedAt.getTime(),
        peers: attendees.map(({ name, userId }, position) => ({
          socketId: userId, name, samples: 12, avgBitrateKbps: 700 - position * 120,
          avgJitterMs: 9 + position * 8, avgRttMs: 43 + position * 23, avgPacketLossPct: position,
        })),
      },
    };
  });
  // Dummy session hashes provide device-list data without issuing usable cookies.
  const sessions = ["Desktop browser", "Mobile browser"].map((deviceName, index) => ({
    id: fixtureId(`session:${index}`), userId: teacher.id, deviceName,
    tokenHash: randomBytes(32).toString("hex"), lastUsedAt: offset(-index - 1),
    expiresAt: offset(48),
  }));
  const revokedSession = {
    id: fixtureId("revoked-session"), userId: teacher.id,
    tokenHash: randomBytes(32).toString("hex"), expiresAt: offset(48),
  };
  return { users, invites, meetings, reports, sessions, revokedSession };
}

export function localDatabaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("A local MongoDB DATABASE_URL with a database name is required.");
  }
  if (url.protocol !== "mongodb:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    || !/^\/[a-z\d_-]+$/i.test(url.pathname)) {
    throw new Error("Demo seeding requires a single loopback MongoDB host and a database name.");
  }
  url.searchParams.set("serverSelectionTimeoutMS", "4000");
  return url.href;
}

const date = (value) => ({ $date: value.toISOString() });
const objectId = (value) => ({ $oid: value });

/** Mongo update commands avoid Prisma's write transactions on standalone mongod. */
export async function writeFixtures(client, collection, rows, { objectIds = [], timestamps = ["createdAt", "updatedAt"] } = {}) {
  const now = date(new Date());
  for (const row of rows) {
    const { id, ...data } = row;
    for (const field of Object.keys(data)) {
      if (data[field] instanceof Date) data[field] = date(data[field]);
    }
    for (const field of objectIds) data[field] = objectId(data[field]);
    if (timestamps.includes("updatedAt")) data.updatedAt = now;
    const setOnInsert = Object.fromEntries(
      timestamps.filter((field) => field !== "updatedAt").map((field) => [field, now]),
    );
    const result = await client.$runCommandRaw({
      update: collection,
      updates: [{ q: { _id: objectId(id) }, u: { $set: data, $setOnInsert: setOnInsert }, upsert: true }],
    });
    if (result.ok !== 1 || result.writeErrors?.length || result.writeConcernError) {
      const detail = result.writeErrors?.[0]?.errmsg ?? result.writeConcernError?.errmsg ?? result.errmsg;
      throw new Error(`Could not write ${collection} fixture ${id}: ${detail ?? "MongoDB rejected the update"}`);
    }
  }
}
