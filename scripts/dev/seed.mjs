import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv, promisify } from "node:util";
import { buildFixtures, localDatabaseUrl, writeFixtures } from "./data.mjs";
import fixtures from "../../frontend/src/dev/fixtures.json" with { type: "json" };

const run = promisify(execFile);
const serviceRoot = fileURLToPath(new URL("../../backend/services/", import.meta.url));
const servicePath = (service) => path.join(serviceRoot, service);
const serviceRequire = (service) => createRequire(path.join(servicePath(service), "package.json"));

async function readEnvironment(service) {
  try {
    return parseEnv(await readFile(path.join(servicePath(service), ".env"), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return {};
  }
}

async function seedRecording(report, users, mediaEnv) {
  const id = "7b797b04-e732-4f2d-bac5-1d15ba30106c";
  const fileName = `${report.meetingCode}-2026-01-01T00-00-00-000Z.mp4`;
  const directory = path.resolve(servicePath("media-service"), mediaEnv.RECORDINGS_DIR ?? "recordings");
  await mkdir(path.join(directory, ".index"), { recursive: true });
  const storedPath = path.join(directory, fileName);
  const staging = await mkdtemp(path.join(directory, ".demo-"));
  try {
    const clip = path.join(staging, fileName);
    try {
      await run("ffmpeg", [
        "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24",
        "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100",
        "-t", "6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
        "-movflags", "+faststart", clip,
      ], { timeout: 30_000 });
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      console.warn("ffmpeg is unavailable. Skipped the sample recording.");
      return;
    }
    const { size } = await stat(clip);
    const teacher = users.find((user) => user.role === "teacher");
    const metadata = {
      id, roomId: report.roomId, fileName, size, storedPath,
      startedAt: report.startedAt.getTime(), endedAt: report.startedAt.getTime() + 6000,
      startedBySocketId: "demo-host", startedByName: teacher.name, startedByUserId: teacher.id,
      participantUserIds: report.attendees.map((attendee) => attendee.userId),
      cloudProvider: "local", cloudStatus: "local-only",
    };
    const indexFile = path.join(staging, id + ".json");
    await writeFile(indexFile, JSON.stringify(metadata), { mode: 0o600 });
    await rename(clip, storedPath);
    await rename(indexFile, path.join(directory, ".index", id + ".json"));
    console.log("Sample recording written. Restart the media service to load its index.");
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function main() {
  const [authEnv, meetingsEnv, mediaEnv] = await Promise.all(
    ["auth-service", "meetings-service", "media-service"].map(readEnvironment),
  );
  if ([process.env, authEnv, meetingsEnv, mediaEnv].some((env) => env.NODE_ENV === "production")) {
    throw new Error("Demo seeding is disabled in production.");
  }
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--dry-run")) {
    throw new Error("Usage: npm run seed:dev -- [--dry-run]");
  }
  const authUrl = localDatabaseUrl(process.env.SEED_AUTH_DATABASE_URL ?? authEnv.DATABASE_URL);
  const meetingsUrl = localDatabaseUrl(process.env.SEED_MEETINGS_DATABASE_URL ?? meetingsEnv.DATABASE_URL);
  if (args.includes("--dry-run")) {
    console.log(`Local targets accepted. Would seed ${fixtures.accounts.length} accounts, ${fixtures.meetings.length} classes, invitations, sessions, attendance, and a recording.`);
    return;
  }

  const authRequire = serviceRequire("auth-service");
  const { PrismaClient: AuthClient } = authRequire("@prisma/client");
  const { PrismaClient: MeetingsClient } = serviceRequire("meetings-service")("@prisma/client");
  const bcrypt = authRequire("bcryptjs");
  const auth = new AuthClient({ datasourceUrl: authUrl });
  const meetings = new MeetingsClient({ datasourceUrl: meetingsUrl });
  try {
    if (!auth.user?.updateMany || !meetings.attendanceSession?.updateMany) {
      throw new Error("Generate the Prisma clients for auth-service and meetings-service before seeding.");
    }
    await Promise.all([auth.$connect(), meetings.$connect()]);
    const password = process.env.SEED_PASSWORD ?? randomBytes(18).toString("base64url");
    if (password.length < 12 || Buffer.byteLength(password) > 72) {
      throw new Error("SEED_PASSWORD must contain at least 12 characters and at most 72 bytes.");
    }
    const links = {
      invite: randomBytes(32).toString("hex"),
      verify: randomBytes(32).toString("hex"),
      reset: randomBytes(32).toString("hex"),
    };
    const [passwordHash, roomPasswordHash] = await Promise.all([
      bcrypt.hash(password, 10), bcrypt.hash(fixtures.roomPassword, 10),
    ]);
    const data = buildFixtures(Date.now(), passwordHash, roomPasswordHash, links);
    await writeFixtures(auth, "User", data.users.map((user) => ({
      twoFactorBackupCodes: [],
      twoFactorEnabled: false,
      phoneVerified: false,
      ...user,
    })));
    await Promise.all([
      writeFixtures(auth, "Invite", data.invites, { objectIds: ["invitedById"], timestamps: ["createdAt"] }),
      writeFixtures(auth, "RefreshToken", data.sessions, { objectIds: ["userId"], timestamps: ["createdAt"] }),
      writeFixtures(auth, "RevokedRefreshToken", [data.revokedSession], { objectIds: ["userId"], timestamps: ["revokedAt"] }),
      writeFixtures(meetings, "Meeting", data.meetings),
    ]);
    const [legacyReport, ...sessionReports] = data.reports;
    await Promise.all([
      writeFixtures(meetings, "AttendanceReport", [legacyReport]),
      writeFixtures(meetings, "AttendanceSession", sessionReports),
    ]);
    console.log(`Seeded ${data.users.length} accounts, ${data.meetings.length} classes, and ${data.reports.length} attendance reports.`);
    console.log("Demo account password:", password);
    console.log("Invite:", `/signup?invite=${links.invite}`);
    console.log("Verify demo email:", `/verify-email?token=${links.verify}`);
    console.log("Reset second student's password:", `/reset-password?token=${links.reset}`);
    await seedRecording(data.reports.at(-1), data.users, mediaEnv);
  } finally {
    await Promise.all([auth.$disconnect(), meetings.$disconnect()]);
  }
}

try {
  await main();
} catch (error) {
  console.error("Development seed failed:", error.message);
  process.exitCode = 1;
}
