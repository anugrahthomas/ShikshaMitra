import { expect, test } from "vitest";
import type { User } from "../src/store/userStore.js";

// Importing the routes pulls in the auth config, which throws unless
// JWT_SECRET is at least 32 chars. Set a test-only secret first.
process.env.JWT_SECRET = "test-secret-that-is-long-enough-1234";

const { publicUser } = await import("../src/routes/auth.js");

function user(overrides: Partial<User> = {}): User {
  return {
    id: "user-1",
    name: "Ana",
    email: "ana@example.com",
    emailVerified: true,
    emailVerification: null,
    passwordReset: null,
    refreshTokens: [],
    providers: {},
    role: "student",
    isAdmin: false,
    status: "active",
    phoneVerified: false,
    phoneVerification: null,
    twoFactorEnabled: false,
    twoFactorBackupCodes: [],
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

test("publicUser exposes the safe profile fields", () => {
  const result = publicUser(
    user({
      avatarUrl: "https://example.com/a.png",
      phone: "+91 99999 99999",
      phoneVerified: true,
      role: "teacher",
      isAdmin: true,
      twoFactorEnabled: true,
      providers: { google: "g-1", github: "gh-1" },
    }),
  );
  expect(result).toEqual({
    id: "user-1",
    name: "Ana",
    email: "ana@example.com",
    emailVerified: true,
    avatarUrl: "https://example.com/a.png",
    phone: "+91 99999 99999",
    phoneVerified: true,
    role: "teacher",
    isAdmin: true,
    status: "active",
    twoFactorEnabled: true,
    providers: { google: true, github: true },
    createdAt: 1000,
  });
});

test("publicUser nulls missing avatar/phone and never leaks secrets", () => {
  const result = publicUser(
    user({
      passwordHash: "hashed",
      emailVerification: { tokenHash: "h", expiresAt: 1 },
      passwordReset: { tokenHash: "h", expiresAt: 1 },
      refreshTokens: [{ id: "r-1", tokenHash: "h", expiresAt: 1 }],
    }),
  );
  expect(result.avatarUrl).toBe(null);
  expect(result.phone).toBe(null);
  expect(result.role).toBe("student");
  expect(result.isAdmin).toBe(false);
  expect(result.providers).toEqual({ google: false, github: false });
  expect("passwordHash" in result).toBe(false);
  expect("emailVerification" in result).toBe(false);
  expect("passwordReset" in result).toBe(false);
  expect("refreshTokens" in result).toBe(false);
});
