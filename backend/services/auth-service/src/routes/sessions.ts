import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { generalLimiter } from "../middleware/rateLimit.js";
import { sha256Hex } from "../services/tokens.js";
import {
  listSessions,
  revokeOtherRefreshTokens,
  revokeSessionById,
} from "../services/session.js";
import { getCookie, REFRESH_COOKIE } from "./cookies.js";

const router = Router();

/** Live sessions for the signed-in user, with the current one flagged. */
router.get("/me/sessions", generalLimiter(), requireAuth, async (req, res, next) => {
  try {
    const cookie = getCookie(req, REFRESH_COOKIE);
    const sessions = await listSessions(req.user!.id, cookie ? sha256Hex(cookie) : "");
    res.json({ sessions });
  } catch (err) {
    next(err);
  }
});

/** Revoke one session. The current session cannot be revoked here — use logout for that. */
router.delete("/me/sessions/:id", generalLimiter(), requireAuth, async (req, res, next) => {
  try {
    const cookie = getCookie(req, REFRESH_COOKIE);
    const sessions = await listSessions(req.user!.id, cookie ? sha256Hex(cookie) : "");
    const target = sessions.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: "session not found" });
      return;
    }
    if (target.current) {
      res.status(400).json({ error: "cannot revoke the current session here" });
      return;
    }
    await revokeSessionById(req.user!.id, req.params.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/** Log out everywhere except this device. */
router.post("/me/sessions/revoke-others", generalLimiter(), requireAuth, async (req, res, next) => {
  try {
    const cookie = getCookie(req, REFRESH_COOKIE);
    if (!cookie) {
      // Without the cookie there is no current session to keep — revoking
      // with an undefined hash would log the caller out everywhere.
      res.status(400).json({ error: "refresh cookie is required to identify the current session" });
      return;
    }
    await revokeOtherRefreshTokens(req.user!.id, sha256Hex(cookie));
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
