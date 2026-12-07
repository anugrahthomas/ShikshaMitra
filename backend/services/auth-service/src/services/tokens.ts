import { createHash, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { config } from "../config.js";

export interface AccessPayload {
  sub: string;
  email: string;
  name: string;
  /** classroom identity; tokens issued before the claim default to student */
  role: "teacher" | "student";
}

/** Short-lived JWT for API calls: { sub: userId, email, name, role }. */
export function signAccessToken(user: {
  id: string;
  email: string;
  name: string;
  role: "teacher" | "student";
}): string {
  return jwt.sign(
    { sub: user.id, email: user.email, name: user.name, role: user.role },
    config.jwtSecret,
    {
      expiresIn: config.jwtAccessTtlSeconds,
    },
  );
}

export function verifyAccessToken(token: string): AccessPayload {
  const decoded = jwt.verify(token, config.jwtSecret);
  if (typeof decoded === "string" || !decoded.sub || !decoded.email) {
    throw new Error("invalid token payload");
  }
  return {
    sub: String(decoded.sub),
    email: String(decoded.email),
    name: typeof decoded.name === "string" ? decoded.name : "",
    role: decoded.role === "teacher" ? "teacher" : "student",
  };
}

/** 64-hex-char opaque token (email links, refresh tokens). */
export function newOpaqueToken(): string {
  return randomBytes(32).toString("hex");
}

/**
 * Short-lived (5 min) token proving the password step of login passed, so
 * the 2FA step does not need the password again. Payload carries a purpose
 * claim so it can never be mistaken for an access token.
 */
export function signTwoFactorToken(userId: string): string {
  return jwt.sign({ sub: userId, purpose: "2fa" }, config.jwtSecret, { expiresIn: 300 });
}

export function verifyTwoFactorToken(token: string): string {
  const decoded = jwt.verify(token, config.jwtSecret);
  if (typeof decoded === "string" || !decoded.sub || decoded.purpose !== "2fa") {
    throw new Error("invalid two-factor token");
  }
  return String(decoded.sub);
}

/** Store only hashes of opaque tokens, never the raw values. */
export function sha256Hex(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
