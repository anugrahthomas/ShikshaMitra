import type { NextFunction, Request, Response } from "express";
import { verifyAccessToken } from "../services/tokens.js";
import { hasAdminAccess } from "../store/userStore.js";

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; email: string; name: string; role: "teacher" | "student" };
    }
  }
}

/** Requires `Authorization: Bearer <accessToken>`; attaches req.user. */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization ?? "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) {
    res.status(401).json({ error: "missing or invalid authorization header" });
    return;
  }
  try {
    const payload = verifyAccessToken(token);
    req.user = { id: payload.sub, email: payload.email, name: payload.name, role: payload.role };
    next();
  } catch {
    res.status(401).json({ error: "invalid or expired token" });
  }
}

/** Read current admin access so revocation also applies to existing tokens. */
export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user || !(await hasAdminAccess(req.user.id))) {
      res.status(403).json({ error: "administrator access required" });
      return;
    }
    next();
  } catch (error) {
    next(error);
  }
}
