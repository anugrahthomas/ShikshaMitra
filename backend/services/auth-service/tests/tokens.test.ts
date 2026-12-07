import { expect, test } from "vitest";
import jwt from "jsonwebtoken";

// The auth config throws unless JWT_SECRET is at least 32 chars.
// Set a test-only secret before the module (and its config) loads.
// dotenv will not override a variable that is already set.
const TEST_SECRET = "test-secret-that-is-long-enough-1234";
process.env.JWT_SECRET = TEST_SECRET;

const { newOpaqueToken, sha256Hex, signAccessToken, verifyAccessToken } =
  await import("../src/services/tokens.js");

test("signAccessToken round-trips through verifyAccessToken", () => {
  const token = signAccessToken({ id: "user-1", email: "ana@example.com", name: "Ana", role: "teacher" });
  expect(verifyAccessToken(token)).toEqual({
    sub: "user-1",
    email: "ana@example.com",
    name: "Ana",
    role: "teacher",
  });
});

test("verifyAccessToken defaults a missing role claim to student", () => {
  // Tokens issued before the role claim carry no role.
  const old = jwt.sign({ sub: "user-1", email: "ana@example.com", name: "Ana" }, TEST_SECRET);
  expect(verifyAccessToken(old).role).toBe("student");
});

test("verifyAccessToken rejects a tampered token", () => {
  const token = signAccessToken({ id: "user-1", email: "ana@example.com", name: "Ana", role: "student" });
  expect(() => verifyAccessToken(token + "x")).toThrow(/invalid signature|jwt malformed/);
});

test("verifyAccessToken rejects a token signed with another secret", () => {
  const foreign = jwt.sign(
    { sub: "user-1", email: "ana@example.com", name: "Ana", role: "teacher" },
    "a-different-secret-that-is-long-enough",
  );
  expect(() => verifyAccessToken(foreign)).toThrow(/invalid signature/);
});

test("verifyAccessToken rejects a payload without sub and email", () => {
  const bare = jwt.sign({ sub: "user-1" }, TEST_SECRET);
  expect(() => verifyAccessToken(bare)).toThrow(/invalid token payload/);
});

test("newOpaqueToken returns unique 64-hex-char tokens", () => {
  const a = newOpaqueToken();
  const b = newOpaqueToken();
  expect(a).toMatch(/^[0-9a-f]{64}$/);
  expect(b).toMatch(/^[0-9a-f]{64}$/);
  expect(a).not.toBe(b);
});

test("sha256Hex matches the known SHA-256 vector", () => {
  expect(sha256Hex("abc")).toBe(
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});
