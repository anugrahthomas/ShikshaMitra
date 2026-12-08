import { Prisma } from "@prisma/client";
import type { RefreshToken as PrismaRefreshToken, User as PrismaUser } from "@prisma/client";
import { prisma } from "../db.js";
import { recordRevokedTokens } from "../services/session.js";

/** Single-use token (email verification / password reset). Only the hash is stored. */
export interface EmailToken {
  tokenHash: string;
  expiresAt: number; // epoch ms
}

export interface RefreshTokenEntry {
  id: string;
  tokenHash: string;
  expiresAt: number; // epoch ms
}

export interface User {
  id: string;
  name: string;
  /** always lowercased */
  email: string;
  /** absent/null for OAuth-only accounts */
  passwordHash?: string | null;
  emailVerified: boolean;
  emailVerification: EmailToken | null;
  passwordReset: EmailToken | null;
  refreshTokens: RefreshTokenEntry[];
  /** provider user id per linked OAuth provider */
  providers: { google?: string; github?: string };
  avatarUrl?: string | null;
  phone?: string | null;
  phoneVerified: boolean;
  phoneVerification: EmailToken | null;
  /** classroom identity: what the user joins meetings as */
  role: "teacher" | "student";
  isAdmin: boolean;
  /** active | suspended (suspended users cannot log in or refresh) */
  status: "active" | "suspended";
  twoFactorEnabled: boolean;
  /** AES-encrypted TOTP secret, or null when 2FA is not set up */
  twoFactorSecret?: string | null;
  /** sha256 hashes of the single-use backup codes */
  twoFactorBackupCodes: string[];
  createdAt: number;
  updatedAt: number;
}

export interface CreateUserInput {
  name: string;
  email: string;
  passwordHash?: string;
  emailVerified: boolean;
  emailVerification: EmailToken | null;
  providers: { google?: string; github?: string };
  /** account role; defaults to student (DB default) */
  role?: "teacher" | "student";
}

type UserRow = PrismaUser & { refreshTokens: PrismaRefreshToken[] };

const withTokens = { refreshTokens: true };

function toEmailToken(tokenHash: string | null, expiresAt: Date | null): EmailToken | null {
  if (!tokenHash || !expiresAt) return null;
  return { tokenHash, expiresAt: expiresAt.getTime() };
}

function toUser(u: UserRow): User {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    passwordHash: u.passwordHash ?? undefined,
    emailVerified: u.emailVerified,
    emailVerification: toEmailToken(u.emailVerificationTokenHash, u.emailVerificationExpiresAt),
    passwordReset: toEmailToken(u.passwordResetTokenHash, u.passwordResetExpiresAt),
    refreshTokens: u.refreshTokens.map((t) => ({
      id: t.id,
      tokenHash: t.tokenHash,
      expiresAt: t.expiresAt.getTime(),
    })),
    providers: {
      ...(u.googleId ? { google: u.googleId } : {}),
      ...(u.githubId ? { github: u.githubId } : {}),
    },
    avatarUrl: u.avatarUrl,
    phone: u.phone,
    phoneVerified: u.phoneVerified,
    phoneVerification: toEmailToken(u.phoneVerificationCodeHash, u.phoneVerificationExpiresAt),
    // Rows created before the role field default to student.
    role: u.role === "teacher" ? "teacher" : "student",
    isAdmin: u.isAdmin === true,
    status: u.status === "suspended" ? "suspended" : "active",
    twoFactorEnabled: u.twoFactorEnabled,
    twoFactorSecret: u.twoFactorSecret ?? undefined,
    twoFactorBackupCodes: u.twoFactorBackupCodes,
    createdAt: u.createdAt.getTime(),
    updatedAt: u.updatedAt.getTime(),
  };
}

export async function createUser(input: CreateUserInput): Promise<User> {
  // NOTE: no `include` on writes — on MongoDB, Prisma runs create/update
  // with `include` inside a transaction, which requires a replica set.
  // A brand-new user has no refresh tokens anyway.
  const created = await prisma.user.create({
    data: {
      name: input.name,
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash ?? null,
      emailVerified: input.emailVerified,
      role: input.role ?? "student",
      emailVerificationTokenHash: input.emailVerification?.tokenHash ?? null,
      emailVerificationExpiresAt: input.emailVerification
        ? new Date(input.emailVerification.expiresAt)
        : null,
      googleId: input.providers.google ?? null,
      githubId: input.providers.github ?? null,
    },
  });
  return toUser({ ...created, refreshTokens: [] });
}

export async function findById(id: string): Promise<User | undefined> {
  const u = await prisma.user.findUnique({ where: { id }, include: withTokens });
  return u ? toUser(u) : undefined;
}

export async function hasAdminAccess(id: string): Promise<boolean> {
  if (!/^[a-f\d]{24}$/i.test(id)) return false;
  const user = await prisma.user.findUnique({
    where: { id },
    select: { isAdmin: true, status: true },
  });
  return user?.isAdmin === true && user.status === "active";
}

export async function setAdminAccessForEmail(email: string, isAdmin: boolean): Promise<boolean> {
  const result = await prisma.user.updateMany({
    where: { email: email.trim().toLowerCase(), ...(isAdmin ? { status: "active" } : {}) },
    data: { isAdmin },
  });
  return result.count === 1;
}

export async function findByEmail(email: string): Promise<User | undefined> {
  const u = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
    include: withTokens,
  });
  return u ? toUser(u) : undefined;
}

export async function findByProvider(
  provider: "google" | "github",
  sub: string,
): Promise<User | undefined> {
  const u = await prisma.user.findFirst({
    where: provider === "google" ? { googleId: sub } : { githubId: sub },
    include: withTokens,
  });
  return u ? toUser(u) : undefined;
}

export async function updateUser(id: string, patch: Partial<User>): Promise<User | undefined> {
  const data: Prisma.UserUpdateInput = {};
  if (patch.name !== undefined) data.name = patch.name;
  if (patch.email !== undefined) data.email = patch.email;
  if (patch.passwordHash !== undefined) data.passwordHash = patch.passwordHash ?? null;
  if (patch.emailVerified !== undefined) data.emailVerified = patch.emailVerified;
  if (patch.emailVerification !== undefined) {
    data.emailVerificationTokenHash = patch.emailVerification?.tokenHash ?? null;
    data.emailVerificationExpiresAt = patch.emailVerification
      ? new Date(patch.emailVerification.expiresAt)
      : null;
  }
  if (patch.passwordReset !== undefined) {
    data.passwordResetTokenHash = patch.passwordReset?.tokenHash ?? null;
    data.passwordResetExpiresAt = patch.passwordReset
      ? new Date(patch.passwordReset.expiresAt)
      : null;
  }
  if (patch.providers !== undefined) {
    data.googleId = patch.providers.google ?? null;
    data.githubId = patch.providers.github ?? null;
  }
  if (patch.avatarUrl !== undefined) data.avatarUrl = patch.avatarUrl ?? null;
  if (patch.phone !== undefined) data.phone = patch.phone ?? null;
  if (patch.phoneVerified !== undefined) data.phoneVerified = patch.phoneVerified;
  if (patch.phoneVerification !== undefined) {
    data.phoneVerificationCodeHash = patch.phoneVerification?.tokenHash ?? null;
    data.phoneVerificationExpiresAt = patch.phoneVerification
      ? new Date(patch.phoneVerification.expiresAt)
      : null;
  }
  if (patch.role !== undefined) data.role = patch.role;
  if (patch.status !== undefined) data.status = patch.status;
  if (patch.twoFactorEnabled !== undefined) data.twoFactorEnabled = patch.twoFactorEnabled;
  if (patch.twoFactorSecret !== undefined) data.twoFactorSecret = patch.twoFactorSecret ?? null;
  if (patch.twoFactorBackupCodes !== undefined) {
    data.twoFactorBackupCodes = patch.twoFactorBackupCodes;
  }

  // Refresh tokens live in their own relation. Prisma `$transaction` needs a
  // MongoDB replica set, so the replace-all steps run sequentially instead.
  // Create the replacements BEFORE deleting the old rows: a crash between
  // the two steps must never leave the user with zero sessions.
  if (patch.refreshTokens !== undefined) {
    const newHashes = new Set(patch.refreshTokens.map((t) => t.tokenHash));
    const existing = await prisma.refreshToken.findMany({ where: { userId: id } });
    const toCreate = patch.refreshTokens.filter(
      (t) => !existing.some((o) => o.tokenHash === t.tokenHash),
    );
    if (toCreate.length > 0) {
      await prisma.refreshToken.createMany({
        data: toCreate.map((t) => ({
          tokenHash: t.tokenHash,
          userId: id,
          expiresAt: new Date(t.expiresAt),
        })),
      });
    }
    const toDelete = existing.filter((o) => !newHashes.has(o.tokenHash));
    if (toDelete.length > 0) {
      await prisma.refreshToken.deleteMany({
        where: { id: { in: toDelete.map((o) => o.id) } },
      });
      await recordRevokedTokens(
        toDelete.map((o) => ({ tokenHash: o.tokenHash, userId: id, expiresAt: o.expiresAt })),
      );
    }
  }

  if (Object.keys(data).length === 0) {
    return findById(id);
  }
  try {
    // No `include` here either (see createUser) — re-read for the token list.
    await prisma.user.update({ where: { id }, data });
  } catch (err) {
    // Unknown user id — matches the old file store's `undefined` behaviour.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") {
      return undefined;
    }
    throw err;
  }
  return findById(id);
}

export async function findByVerificationToken(tokenHash: string): Promise<User | undefined> {
  const u = await prisma.user.findFirst({
    where: { emailVerificationTokenHash: tokenHash },
    include: withTokens,
  });
  return u ? toUser(u) : undefined;
}

export async function findByPasswordResetToken(tokenHash: string): Promise<User | undefined> {
  const u = await prisma.user.findFirst({
    where: { passwordResetTokenHash: tokenHash },
    include: withTokens,
  });
  return u ? toUser(u) : undefined;
}

export async function findByRefreshToken(
  tokenHash: string,
): Promise<{ user: User; entry: RefreshTokenEntry } | undefined> {
  const row = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: { include: withTokens } },
  });
  if (!row) return undefined;
  return {
    user: toUser(row.user),
    entry: {
      id: row.id,
      tokenHash: row.tokenHash,
      expiresAt: row.expiresAt.getTime(),
    },
  };
}

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------

export interface Invite {
  id: string;
  email: string;
  role: "teacher" | "student";
  tokenHash: string;
  invitedById: string;
  invitedByName: string;
  usedAt: number | null;
  expiresAt: number;
  createdAt: number;
}

function toInvite(row: {
  id: string;
  email: string;
  role: string;
  tokenHash: string;
  invitedById: string;
  invitedByName: string;
  usedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
}): Invite {
  return {
    id: row.id,
    email: row.email,
    role: row.role === "teacher" ? "teacher" : "student",
    tokenHash: row.tokenHash,
    invitedById: row.invitedById,
    invitedByName: row.invitedByName,
    usedAt: row.usedAt ? row.usedAt.getTime() : null,
    expiresAt: row.expiresAt.getTime(),
    createdAt: row.createdAt.getTime(),
  };
}

export async function createInvite(input: {
  email: string;
  role: "teacher" | "student";
  tokenHash: string;
  invitedById: string;
  invitedByName: string;
  expiresAt: number;
}): Promise<Invite> {
  const row = await prisma.invite.create({
    data: {
      email: input.email.toLowerCase(),
      role: input.role,
      tokenHash: input.tokenHash,
      invitedById: input.invitedById,
      invitedByName: input.invitedByName,
      expiresAt: new Date(input.expiresAt),
    },
  });
  return toInvite(row);
}

export async function findInviteByTokenHash(tokenHash: string): Promise<Invite | undefined> {
  const row = await prisma.invite.findUnique({ where: { tokenHash } });
  return row ? toInvite(row) : undefined;
}

export async function markInviteUsed(id: string): Promise<void> {
  await prisma.invite.update({ where: { id }, data: { usedAt: new Date() } });
}

export async function listInvites(): Promise<Invite[]> {
  const rows = await prisma.invite.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  return rows.map(toInvite);
}

/** Admin user list, newest first. */
export async function listUsers(limit: number, skip: number): Promise<User[]> {
  const rows = await prisma.user.findMany({
    include: withTokens,
    orderBy: { createdAt: "desc" },
    take: limit,
    skip,
  });
  return rows.map(toUser);
}
