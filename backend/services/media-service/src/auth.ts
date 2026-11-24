import jwt from "jsonwebtoken";
import { config } from "./config.js";

export interface TokenPayload {
  sub: string;
  email: string;
}

/**
 * Verify an auth-service access token (HS256, shared JWT_SECRET).
 * Returns the payload, or null when the token is missing/invalid/expired.
 */
export function verifyAccessToken(token: string): TokenPayload | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (typeof decoded === "string" || !decoded.sub || !decoded.email) return null;
    return { sub: String(decoded.sub), email: String(decoded.email) };
  } catch {
    return null;
  }
}
