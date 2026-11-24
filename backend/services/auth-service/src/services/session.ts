import { config } from "../config.js";
import { prisma } from "../db.js";
import { newOpaqueToken, sha256Hex } from "./tokens.js";

/** Max concurrent refresh-token sessions stored per user. */
const MAX_SESSIONS = 20;

/**
 * Issue a refresh token for a user: stores only the hash, prunes expired
 * rows, and caps stored sessions at 20 (oldest dropped first).
 * Returns the RAW token for the cookie.
 */
export async function issueRefreshToken(userId: string): Promise<string> {
  const token = newOpaqueToken();
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw new Error("user not found");
  // Prune expired rows first.
  await prisma.refreshToken.deleteMany({
    where: { userId, expiresAt: { lt: new Date() } },
  });
  // Cap: drop the oldest rows beyond the newest 19, leaving room for this one.
  const existing = await prisma.refreshToken.findMany({
    where: { userId },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  const excess = existing.length + 1 - MAX_SESSIONS;
  if (excess > 0) {
    await prisma.refreshToken.deleteMany({
      where: { id: { in: existing.slice(0, excess).map((r) => r.id) } },
    });
  }
  await prisma.refreshToken.create({
    data: {
      tokenHash: sha256Hex(token),
      userId,
      expiresAt: new Date(Date.now() + config.jwtRefreshTtlDays * 24 * 3600 * 1000),
    },
  });
  return token;
}

/** Remove one refresh token by its hash. Idempotent. */
export async function revokeRefreshToken(tokenHash: string): Promise<void> {
  await prisma.refreshToken.deleteMany({ where: { tokenHash } });
}

/**
 * Remove all of a user's refresh tokens except the one with the given hash.
 * Omit the hash to revoke every session.
 */
export async function revokeOtherRefreshTokens(
  userId: string,
  exceptTokenHash?: string,
): Promise<void> {
  await prisma.refreshToken.deleteMany({
    where: exceptTokenHash ? { userId, NOT: { tokenHash: exceptTokenHash } } : { userId },
  });
}
