import type { Request, Response } from "express";
import { config } from "../config.js";

/**
 * Refresh-token cookie helpers. No cookie-parser dependency — the cookie is
 * read straight from the Cookie header.
 */
export const REFRESH_COOKIE = "refresh_token";

export function refreshMaxAgeMs(): number {
  return config.jwtRefreshTtlDays * 24 * 3600 * 1000;
}

function baseOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: config.cookieSecure,
    path: "/",
  };
}

export function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE, token, { ...baseOptions(), maxAge: refreshMaxAgeMs() });
}

/** Must mirror setRefreshCookie's options or the browser won't clear it. */
export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, baseOptions());
}

export function getCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}
