import { config } from "../config.js";
import { prisma } from "../db.js";
import { newOpaqueToken, sha256Hex } from "./tokens.js";
import { deviceNameFromUserAgent } from "./device.js";

/** Max concurrent refresh-token sessions stored per user. */
const MAX_SESSIONS = 20;

export interface SessionMeta {
  userAgent?: string;
  ipAddress?: string;
}

/**
 * Session metadata from a request. The IP comes from X-Forwarded-For when
 * the gateway sets it (it does), else the socket address.
 */
export function sessionMeta(req: { headers: Record<string, unknown>; socket?: { remoteAddress?: string } }): SessionMeta {
  const forwarded = req.headers["x-forwarded-for"];
  const first = typeof forwarded === "string" ? forwarded.split(",")[0]?.trim() : undefined;
  const userAgent = req.headers["user-agent"];
  return {
    userAgent: typeof userAgent === "string" ? userAgent : undefined,
    ipAddress: first || req.socket?.remoteAddress,
  };
}

/**
 * Issue a refresh token for a user: stores only the hash, prunes expired
 * rows, and caps stored sessions at 20 (oldest dropped first).
 * Returns the RAW token for the cookie.
 */
export async function issueRefreshToken(userId: string, meta: SessionMeta = {}): Promise<string> {
  const token = newOpaqueToken();
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw new Error("user not found");
  // Prune expired rows first (live and revoked alike — expired tokens are useless).
  await prisma.refreshToken.deleteMany({
    where: { userId, expiresAt: { lt: new Date() } },
  });
  await prisma.revokedRefreshToken.deleteMany({
    where: { userId, expiresAt: { lt: new Date() } },
  });
  // Cap: drop the oldest rows beyond the newest 19, leaving room for this one.
  const existing = await prisma.refreshToken.findMany({
    where: { userId },
    select: { id: true, tokenHash: true, expiresAt: true },
    orderBy: { createdAt: "asc" },
  });
  const excess = existing.length + 1 - MAX_SESSIONS;
  if (excess > 0) {
    const dropped = existing.slice(0, excess);
    await prisma.refreshToken.deleteMany({
      where: { id: { in: dropped.map((r) => r.id) } },
    });
    await recordRevokedTokens(dropped.map((r) => ({ tokenHash: r.tokenHash, userId, expiresAt: r.expiresAt })));
  }
  await prisma.refreshToken.create({
    data: {
      tokenHash: sha256Hex(token),
      userId,
      deviceName: deviceNameFromUserAgent(meta.userAgent),
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ipAddress ?? null,
      expiresAt: new Date(Date.now() + config.jwtRefreshTtlDays * 24 * 3600 * 1000),
    },
  });
  return token;
}

/** Mark a refresh token as used now (drives the sessions list). */
export async function touchRefreshToken(tokenHash: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { tokenHash },
    data: { lastUsedAt: new Date() },
  });
}

/**
 * Remember revoked refresh-token hashes until they would have expired, so
 * a later replay of a revoked token can be detected as reuse. Hashes that
 * already expired are useless and are not kept.
 */
export async function recordRevokedTokens(
  rows: Array<{ tokenHash: string; userId: string; expiresAt: Date }>,
): Promise<void> {
  const now = new Date();
  const live = rows.filter((r) => r.expiresAt > now);
  if (live.length === 0) return;
  const existing = await prisma.revokedRefreshToken.findMany({
    where: { tokenHash: { in: live.map((r) => r.tokenHash) } },
    select: { tokenHash: true },
  });
  const known = new Set(existing.map((r) => r.tokenHash));
  const fresh = live.filter((r) => !known.has(r.tokenHash));
  if (fresh.length > 0) {
    await prisma.revokedRefreshToken.createMany({
      data: fresh.map((r) => ({
        tokenHash: r.tokenHash,
        userId: r.userId,
        expiresAt: r.expiresAt,
      })),
    });
  }
}

/** A revoked token hash, if it is still within its original lifetime. */
export async function findRevokedRefreshToken(
  tokenHash: string,
): Promise<{ userId: string } | undefined> {
  const row = await prisma.revokedRefreshToken.findUnique({ where: { tokenHash } });
  if (!row) return undefined;
  if (row.expiresAt <= new Date()) {
    try {
      await prisma.revokedRefreshToken.deleteMany({ where: { tokenHash } });
    } catch {
      // best-effort cleanup of an already-useless record
    }
    return undefined;
  }
  return { userId: row.userId };
}

/** Remove one refresh token by its hash. Idempotent. The hash is kept in the
 * revoked-token table until its expiry so a later replay is detectable.
 */
export async function revokeRefreshToken(tokenHash: string): Promise<void> {
  const row = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: { tokenHash: true, userId: true, expiresAt: true },
  });
  await prisma.refreshToken.deleteMany({ where: { tokenHash } });
  if (row) {
    await recordRevokedTokens([
      { tokenHash: row.tokenHash, userId: row.userId, expiresAt: row.expiresAt },
    ]);
  }
}

/**
 * Remove every refresh token for a user (reuse response). The hashes are
 * kept as revoked, so replaying any of them still counts as reuse.
 */
export async function revokeAllRefreshTokens(userId: string): Promise<void> {
  const rows = await prisma.refreshToken.findMany({
    where: { userId },
    select: { tokenHash: true, expiresAt: true },
  });
  await prisma.refreshToken.deleteMany({ where: { userId } });
  await recordRevokedTokens(rows.map((r) => ({ tokenHash: r.tokenHash, userId, expiresAt: r.expiresAt })));
}

/** Remove one refresh token by its id, only if it belongs to this user. */
export async function revokeSessionById(userId: string, sessionId: string): Promise<boolean> {
  const row = await prisma.refreshToken.findFirst({
    where: { id: sessionId, userId },
    select: { tokenHash: true, expiresAt: true },
  });
  const deleted = await prisma.refreshToken.deleteMany({ where: { id: sessionId, userId } });
  if (row) {
    await recordRevokedTokens([{ tokenHash: row.tokenHash, userId, expiresAt: row.expiresAt }]);
  }
  return deleted.count > 0;
}

export interface SessionInfo {
  id: string;
  deviceName: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
}

/** The user's live sessions, newest first, with the current one flagged. */
export async function listSessions(userId: string, currentTokenHash: string): Promise<SessionInfo[]> {
  const rows = await prisma.refreshToken.findMany({
    where: { userId, expiresAt: { gt: new Date() } },
    orderBy: { lastUsedAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    deviceName: row.deviceName,
    ipAddress: row.ipAddress,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    current: row.tokenHash === currentTokenHash,
  }));
}

/**
 * Remove all of a user's refresh tokens except the one with the given hash.
 * Omit the hash to revoke every session.
 */
export async function revokeOtherRefreshTokens(
  userId: string,
  exceptTokenHash?: string,
): Promise<void> {
  const where = exceptTokenHash
    ? { userId, NOT: { tokenHash: exceptTokenHash } }
    : { userId };
  const rows = await prisma.refreshToken.findMany({
    where,
    select: { tokenHash: true, expiresAt: true },
  });
  await prisma.refreshToken.deleteMany({ where });
  await recordRevokedTokens(rows.map((r) => ({ tokenHash: r.tokenHash, userId, expiresAt: r.expiresAt })));
}
