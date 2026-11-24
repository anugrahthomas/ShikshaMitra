import { Prisma } from "@prisma/client";
import type { RefreshToken as PrismaRefreshToken, User as PrismaUser } from "@prisma/client";
import { prisma } from "../db.js";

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

  // Refresh tokens live in their own relation. Prisma `$transaction` needs a
  // MongoDB replica set, so the replace-all steps run sequentially instead.
  if (patch.refreshTokens !== undefined) {
    await prisma.refreshToken.deleteMany({ where: { userId: id } });
    if (patch.refreshTokens.length > 0) {
      await prisma.refreshToken.createMany({
        data: patch.refreshTokens.map((t) => ({
          tokenHash: t.tokenHash,
          userId: id,
          expiresAt: new Date(t.expiresAt),
        })),
      });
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
