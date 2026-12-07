import multer from "multer";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { config } from "../config.js";
import { logger } from "../logger.js";
import * as store from "../store/userStore.js";
import { requireAuth, requireTeacher } from "../middleware/requireAuth.js";
import { generalLimiter, strictLimiter } from "../middleware/rateLimit.js";
import { newOpaqueToken, sha256Hex } from "../services/tokens.js";
import { revokeOtherRefreshTokens } from "../services/session.js";
import { sendTemplate } from "../services/emailClient.js";

const router = Router();

const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(["teacher", "student"]).default("student"),
});

const statusSchema = z.object({
  status: z.enum(["active", "suspended"]),
});

const roleSchema = z.object({
  role: z.enum(["teacher", "student"]),
});

function adminUser(u: store.User) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    status: u.status,
    emailVerified: u.emailVerified,
    phoneVerified: u.phoneVerified,
    twoFactorEnabled: u.twoFactorEnabled,
    createdAt: u.createdAt,
  };
}

// ---------------------------------------------------------------------------
// Users (teacher only)
// ---------------------------------------------------------------------------

/** Paginated user list, newest first. */
router.get("/admin/users", generalLimiter(), requireAuth, requireTeacher, async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
    const skip = Math.max(Number(req.query.skip) || 0, 0);
    const users = await store.listUsers(limit, skip);
    res.json({ users: users.map(adminUser) });
  } catch (err) {
    next(err);
  }
});

/**
 * Suspend or reactivate a user. Suspending revokes every session at once,
 * so the account is locked out immediately; the access token itself dies
 * at its next expiry (at most 15 minutes).
 */
router.patch(
  "/admin/users/:id/status",
  strictLimiter(),
  requireAuth,
  requireTeacher,
  async (req, res, next) => {
    try {
      const { status } = statusSchema.parse(req.body);
      if (req.params.id === req.user!.id) {
        res.status(400).json({ error: "cannot change your own status" });
        return;
      }
      const user = await store.updateUser(req.params.id, { status });
      if (!user) {
        res.status(404).json({ error: "user not found" });
        return;
      }
      if (status === "suspended") {
        await revokeOtherRefreshTokens(user.id);
      }
      logger.info(`user ${status}: ${user.email} (by ${req.user!.email})`);
      res.json({ user: adminUser(user) });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * Change a user's classroom role. Teacher-only, and never your own role
 * (mirrors the status route's self-change guard). The caller's own access
 * token keeps its old role claim until it expires or is refreshed.
 */
router.patch(
  "/admin/users/:id/role",
  strictLimiter(),
  requireAuth,
  requireTeacher,
  async (req, res, next) => {
    try {
      const { role } = roleSchema.parse(req.body);
      if (req.params.id === req.user!.id) {
        res.status(400).json({ error: "cannot change your own role" });
        return;
      }
      const user = await store.updateUser(req.params.id, { role });
      if (!user) {
        res.status(404).json({ error: "user not found" });
        return;
      }
      logger.info("user role changed to " + role + ": " + user.email + " (by " + req.user!.email + ")");
      res.json({ user: adminUser(user) });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// Invitations (teacher only)
// ---------------------------------------------------------------------------

/** Invite someone to register (as teacher or student). The link is emailed; the raw token is never returned. */
router.post("/admin/invites", strictLimiter(), requireAuth, requireTeacher, async (req, res, next) => {
  try {
    const { email, role } = inviteSchema.parse(req.body);
    const existing = await store.findByEmail(email);
    if (existing) {
      res.status(409).json({ error: "email already registered" });
      return;
    }
    const token = newOpaqueToken();
    const invite = await store.createInvite({
      email,
      role,
      tokenHash: sha256Hex(token),
      invitedById: req.user!.id,
      invitedByName: req.user!.name,
      expiresAt: Date.now() + INVITE_TTL_MS,
    });
    void sendTemplate(email, "invite", {
      name: email.split("@")[0],
      link: `${config.frontendUrl}/signup?invite=${token}`,
      inviter: req.user!.name,
      role,
    });
    logger.info(`invite created: ${email} as ${role} (by ${req.user!.email})`);
    res.status(201).json({
      invite: { email: invite.email, role: invite.role, expiresAt: invite.expiresAt },
    });
  } catch (err) {
    next(err);
  }
});

/** List invitations, newest first (no token hashes). */
router.get("/admin/invites", generalLimiter(), requireAuth, requireTeacher, async (_req, res, next) => {
  try {
    const invites = await store.listInvites();
    res.json({
      invites: invites.map((i) => ({
        email: i.email,
        role: i.role,
        invitedByName: i.invitedByName,
        usedAt: i.usedAt,
        expiresAt: i.expiresAt,
        createdAt: i.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

/** Public: is this invitation link still usable? The signup page calls it to pre-fill email and role. */
router.get("/invites/:token/validate", generalLimiter(), async (req, res, next) => {
  try {
    const invite = await store.findInviteByTokenHash(sha256Hex(req.params.token));
    if (!invite || invite.usedAt || invite.expiresAt < Date.now()) {
      res.json({ valid: false });
      return;
    }
    res.json({ valid: true, email: invite.email, role: invite.role });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Bulk import (teacher only)
// ---------------------------------------------------------------------------

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 200_000 },
  fileFilter: (_req, file, cb) => {
    const ok = file.originalname.toLowerCase().endsWith(".csv") || file.mimetype === "text/csv";
    if (ok) cb(null, true);
    else cb(new Error("only .csv files are accepted"));
  },
});

/** Split one CSV line, honouring quoted fields. */
function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(field);
      field = "";
    } else {
      field += ch;
    }
  }
  fields.push(field);
  return fields.map((f) => f.trim());
}

export interface ImportRow {
  name: string;
  email: string;
  role: "teacher" | "student";
}

/** Parse the import CSV. Returns rows plus per-line errors; first row may be a header. */
export function parseImportCsv(text: string): { rows: ImportRow[]; errors: string[] } {
  const rows: ImportRow[] = [];
  const errors: string[] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  for (let i = 0; i < lines.length; i++) {
    const fields = splitCsvLine(lines[i]);
    const [name = "", email = "", roleRaw = ""] = fields;
    if (i === 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
    const lineNo = i + 1;
    if (!name || name.length > 40) {
      errors.push(`line ${lineNo}: name is required (max 40 chars)`);
      continue;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push(`line ${lineNo}: invalid email`);
      continue;
    }
    const role = roleRaw.toLowerCase() || "student";
    if (role !== "teacher" && role !== "student") {
      errors.push(`line ${lineNo}: role must be teacher or student`);
      continue;
    }
    rows.push({ name, email: email.toLowerCase(), role });
  }
  return { rows, errors };
}

/**
 * Import users from a CSV (name,email,role — header optional, max 100 rows).
 * Each new user gets a random password they never see: they verify their
 * email, then set a real password via Forgot password.
 */
router.post(
  "/admin/users/import",
  strictLimiter(),
  requireAuth,
  requireTeacher,
  upload.single("file"),
  async (req, res, next) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "a .csv file is required" });
        return;
      }
      const { rows, errors } = parseImportCsv(req.file.buffer.toString("utf8"));
      if (rows.length > 100) {
        res.status(400).json({ error: "at most 100 users per import" });
        return;
      }
      const created: string[] = [];
      const skipped: string[] = [];
      for (const row of rows) {
        const existing = await store.findByEmail(row.email);
        if (existing) {
          skipped.push(`${row.email} (already registered)`);
          continue;
        }
        const passwordHash = await bcrypt.hash(newOpaqueToken(), 10);
        const token = newOpaqueToken();
        const user = await store.createUser({
          name: row.name,
          email: row.email,
          passwordHash,
          emailVerified: false,
          emailVerification: { tokenHash: sha256Hex(token), expiresAt: Date.now() + DAY_MS },
          providers: {},
          role: row.role,
        });
        void sendTemplate(row.email, "verify-email", {
          name: row.name,
          link: `${config.frontendUrl}/verify-email?token=${token}`,
        });
        created.push(user.email);
      }
      logger.info(`user import by ${req.user!.email}: ${created.length} created, ${skipped.length} skipped`);
      res.status(201).json({ created, skipped, errors });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
