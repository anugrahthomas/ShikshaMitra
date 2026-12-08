import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import { config } from "./config.js";

export interface AuthedUser {
  id: string;
  email: string;
  name: string;
  role: "teacher" | "student";
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthedUser;
    }
  }
}

/**
 * Verify an auth-service access token (HS256, shared JWT_SECRET).
 * Tokens issued before the role claim carry no role and read as student.
 */
export function verifyAccessToken(token: string): AuthedUser | null {
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (typeof decoded === "string" || !decoded.sub || !decoded.email) return null;
    return {
      id: String(decoded.sub),
      email: String(decoded.email),
      name: typeof decoded.name === "string" ? decoded.name : "",
      role: decoded.role === "teacher" ? "teacher" : "student",
    };
  } catch {
    return null;
  }
}

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization ?? "";
  const [scheme, token] = header.split(" ");
  return scheme === "Bearer" && token ? token : null;
}

/** Attach req.user from the Bearer token, or 401. */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const user = bearerToken(req) ? verifyAccessToken(bearerToken(req)!) : null;
  if (!user) {
    res.status(401).json({ error: "missing or invalid access token" });
    return;
  }
  req.user = user;
  next();
}

/**
 * Internal service-to-service auth: the media-service POSTs finished
 * attendance reports with the shared INTERNAL_API_KEY as the
 * x-internal-api-key header (it has no user token at room close).
 * A missing or wrong key — or an unset key on this side — answers 401.
 */
export function requireInternalKey(req: Request, res: Response, next: NextFunction): void {
  const key = req.headers["x-internal-api-key"];
  if (!config.internalApiKey || typeof key !== "string" || key !== config.internalApiKey) {
    res.status(401).json({ error: "missing or invalid internal api key" });
    return;
  }
  next();
}

/** Teacher-only routes: creating, editing, cancelling and duplicating meetings. */
export function requireTeacher(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.role !== "teacher") {
    res.status(403).json({ error: "only teachers can manage meetings" });
    return;
  }
  next();
}
