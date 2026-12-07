import { mkdirSync } from "node:fs";
import { promises as fs } from "node:fs";
import path from "node:path";
import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import bcrypt from "bcryptjs";
import multer from "multer";
import { z } from "zod";
import { config } from "../config.js";
import { logger } from "../logger.js";
import * as store from "../store/userStore.js";
import { publicUser } from "./auth.js";
import { sha256Hex } from "../services/tokens.js";
import { revokeOtherRefreshTokens } from "../services/session.js";
import { sendTemplate } from "../services/emailClient.js";
import { generalLimiter } from "../middleware/rateLimit.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { REFRESH_COOKIE, getCookie } from "./cookies.js";

const router = Router();

// ---------------------------------------------------------------------------
// validation
// ---------------------------------------------------------------------------
export const profileSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  // Empty/whitespace-only string clears the phone number to null.
  phone: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().regex(/^\+?[0-9\s\-()]{7,20}$/).nullable().optional(),
  ),
  // NOTE: role is deliberately not accepted here — a student could otherwise
  // promote themselves. Role changes are teacher-only via PATCH /admin/users/:id/role.
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8),
});

// ---------------------------------------------------------------------------
// avatar upload
// ---------------------------------------------------------------------------
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const AVATAR_URL_PREFIX = "/api/auth/uploads/avatars";

function extFromMime(mimetype: string): string {
  switch (mimetype) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/gif":
      return "gif";
    case "image/webp":
      return "webp";
    default: {
      const part = mimetype.split("/")[1]?.split("+")[0] ?? "img";
      return part.replace(/[^a-z0-9]/gi, "") || "img";
    }
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dir = path.join(config.uploadDir, "avatars");
      try {
        mkdirSync(dir, { recursive: true });
        cb(null, dir);
      } catch (err) {
        cb(err as Error, dir);
      }
    },
    filename: (req, file, cb) => {
      cb(null, `${req.user!.id}-${Date.now()}.${extFromMime(file.mimetype)}`);
    },
  }),
  fileFilter: (_req, file, cb) => {
    // Non-image files are rejected: req.file stays undefined and the handler
    // answers 400. SVG is rejected too — it can carry scripts.
    cb(null, file.mimetype.startsWith("image/") && file.mimetype !== "image/svg+xml");
  },
  limits: { fileSize: AVATAR_MAX_BYTES },
});

/** Best-effort removal of a previously stored avatar file. */
async function removeAvatarFile(
  userId: string,
  avatarUrl: string | null | undefined,
): Promise<void> {
  if (!avatarUrl || !avatarUrl.startsWith(AVATAR_URL_PREFIX + "/")) return;
  const filename = avatarUrl.slice(AVATAR_URL_PREFIX.length + 1);
  // Only ever delete files this service created for this user.
  if (!filename.startsWith(`${userId}-`) || filename.includes("..") || filename.includes("/")) {
    return;
  }
  try {
    await fs.unlink(path.join(config.uploadDir, "avatars", filename));
  } catch {
    // best-effort — the DB row is the source of truth
  }
}

// ---------------------------------------------------------------------------
// routes
// ---------------------------------------------------------------------------

/** Update name / phone for the signed-in user. */
router.patch("/me", generalLimiter(), requireAuth, async (req, res, next) => {
  try {
    const body = profileSchema.parse(req.body);
    const patch: { name?: string; phone?: string | null; phoneVerified?: boolean } = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.phone !== undefined) {
      patch.phone = body.phone;
      // Any phone change (including clearing it) invalidates the old verification.
      patch.phoneVerified = false;
    }
    const user =
      Object.keys(patch).length > 0
        ? await store.updateUser(req.user!.id, patch)
        : await store.findById(req.user!.id);
    if (!user) {
      res.status(401).json({ error: "user not found" });
      return;
    }
    res.json({ user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

/** Upload/replace the avatar. Multipart field: `avatar` (image, ≤ 2 MB). */
router.post(
  "/me/avatar",
  generalLimiter(),
  requireAuth,
  upload.single("avatar"),
  async (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "avatar must be an image file" });
        return;
      }
      const userId = req.user!.id;
      const user = await store.findById(userId);
      if (!user) {
        await fs.unlink(req.file.path).catch(() => {});
        res.status(401).json({ error: "user not found" });
        return;
      }
      await removeAvatarFile(userId, user.avatarUrl);
      const updated = await store.updateUser(userId, {
        avatarUrl: `${AVATAR_URL_PREFIX}/${req.file.filename}`,
      });
      res.json({ user: publicUser(updated ?? user) });
    } catch (err) {
      next(err);
    }
  },
);

/** Delete the avatar (file + DB field). */
router.delete("/me/avatar", generalLimiter(), requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const user = await store.findById(userId);
    if (!user) {
      res.status(401).json({ error: "user not found" });
      return;
    }
    await removeAvatarFile(userId, user.avatarUrl);
    const updated = await store.updateUser(userId, { avatarUrl: null });
    res.json({ user: publicUser(updated ?? user) });
  } catch (err) {
    next(err);
  }
});

/**
 * Change password for the signed-in user. Revokes every refresh session
 * except the one making this request.
 */
router.post("/change-password", generalLimiter(), requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const user = await store.findById(req.user!.id);
    if (!user) {
      res.status(401).json({ error: "user not found" });
      return;
    }
    if (!user.passwordHash) {
      res.status(400).json({ error: "no password set on this account" });
      return;
    }
    const ok = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!ok) {
      res.status(401).json({ error: "current password is incorrect" });
      return;
    }
    const passwordHash = await bcrypt.hash(newPassword, 10);
    const cookieToken = getCookie(req, REFRESH_COOKIE);
    if (!cookieToken) {
      // Without the cookie there is no current session to keep — revoking
      // with an undefined hash would log the caller out everywhere.
      res.status(400).json({ error: "refresh cookie is required to keep the current session" });
      return;
    }
    await revokeOtherRefreshTokens(user.id, sha256Hex(cookieToken));
    await store.updateUser(user.id, { passwordHash });
    void sendTemplate(user.email, "password-changed", { name: user.name });
    logger.info(`password changed: ${user.email}`);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Multer errors (e.g. file too large) → 400; everything else falls through to
// the global error handler in index.ts.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    const message =
      err.code === "LIMIT_FILE_SIZE"
        ? "avatar must be at most 2 MB"
        : `avatar upload failed: ${err.message}`;
    res.status(400).json({ error: message });
    return;
  }
  _next(err);
});

export default router;
