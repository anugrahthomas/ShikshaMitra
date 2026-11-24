import { createHash, randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import { config } from "../config.js";

export interface AccessPayload {
  sub: string;
  email: string;
}

/** Short-lived JWT for API calls: { sub: userId, email }. */
export function signAccessToken(user: { id: string; email: string }): string {
  return jwt.sign({ sub: user.id, email: user.email }, config.jwtSecret, {
    expiresIn: config.jwtAccessTtlSeconds,
  });
}

export function verifyAccessToken(token: string): AccessPayload {
  const decoded = jwt.verify(token, config.jwtSecret);
  if (typeof decoded === "string" || !decoded.sub || !decoded.email) {
    throw new Error("invalid token payload");
  }
  return { sub: String(decoded.sub), email: String(decoded.email) };
}

/** 64-hex-char opaque token (email links, refresh tokens). */
export function newOpaqueToken(): string {
  return randomBytes(32).toString("hex");
}

/** Store only hashes of opaque tokens, never the raw values. */
export function sha256Hex(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
