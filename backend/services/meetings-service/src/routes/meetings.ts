import { Router } from "express";
import { config } from "../config.js";
import { logger } from "../logger.js";
import { requireAuth, requireInternalKey, requireTeacher } from "../auth.js";
import {
  cancelMeeting,
  createMeeting,
  duplicateMeeting,
  findAttendanceReports,
  findMeetingByCode,
  listMeetings,
  saveAttendanceReport,
  toPublic,
  toPublicAttendance,
  updateMeeting,
} from "../store/meetingStore.js";
import {
  attendanceReportSchema,
  checkMeetingPassword,
  createMeetingSchema,
  updateMeetingSchema,
  verifyPasswordSchema,
} from "../validation.js";
import { createAttemptLimiter } from "../services/attemptLimiter.js";
import { signMeetingJoinToken } from "../services/joinTokens.js";

const router = Router();

// Verify-password is reachable directly on :4005, past the gateway's
// rate limiter, so it carries its own: 10 attempts per 15 minutes per
// IP + meeting code, then 429 until the window passes.
const verifyPasswordLimiter = createAttemptLimiter(10, 15 * 60 * 1000);

function meetingLink(code: string): string {
  return `${config.frontendUrl}/m/${code}`;
}

function parseWindow(req: { query: Record<string, unknown> }): { from: Date; to: Date } | null {
  const now = Date.now();
  const fromRaw = typeof req.query.from === "string" ? req.query.from : "";
  const toRaw = typeof req.query.to === "string" ? req.query.to : "";
  const from = fromRaw ? new Date(fromRaw) : new Date(now - 30 * 24 * 60 * 60 * 1000);
  const to = toRaw ? new Date(toRaw) : new Date(now + 90 * 24 * 60 * 60 * 1000);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from.getTime() > to.getTime()) return null;
  return { from, to };
}

router.get("/health", (_req, res) => {
  res.json({ service: "meetings-service", ok: true, uptime: process.uptime() });
});

/**
 * List meetings with occurrences expanded inside [from, to].
 * Defaults: 30 days back to 90 days ahead. `mine=true` shows only my own.
 * `status=scheduled|cancelled` narrows to one status; anything else (or
 * absent) lists all.
 */
router.get("/", requireAuth, async (req, res, next) => {
  try {
    const window = parseWindow(req);
    if (!window) {
      res.status(400).json({ error: "from/to must be ISO dates with from <= to" });
      return;
    }
    const statusRaw = req.query.status;
    if (statusRaw !== undefined && statusRaw !== "scheduled" && statusRaw !== "cancelled" && statusRaw !== "all") {
      res.status(400).json({ error: "status must be scheduled, cancelled or all" });
      return;
    }
    const status = statusRaw === "scheduled" || statusRaw === "cancelled" ? statusRaw : undefined;
    const mine = req.query.mine === "true";
    const meetings = await listMeetings(window.from, window.to, mine, req.user!.id, status);
    res.json({ meetings });
  } catch (err) {
    next(err);
  }
});

/**
 * Public meeting detail (no auth): the link page and the media-service
 * both read this. Never includes the password hash.
 */
router.get("/:code", async (req, res, next) => {
  try {
    const row = await findMeetingByCode(req.params.code);
    if (!row) {
      res.status(404).json({ error: "meeting not found" });
      return;
    }
    res.json({ meeting: toPublic(row), link: meetingLink(row.code) });
  } catch (err) {
    next(err);
  }
});

/** Create a meeting. Teachers only; the code and link are generated. */
router.post("/", requireAuth, requireTeacher, async (req, res, next) => {
  try {
    const body = createMeetingSchema.parse(req.body);
    if (body.endAt && body.startAt && new Date(body.endAt) <= new Date(body.startAt)) {
      res.status(400).json({ error: "endAt must be after startAt" });
      return;
    }
    const row = await createMeeting({
      ...body,
      ownerId: req.user!.id,
      ownerName: req.user!.name || req.user!.email,
    });
    logger.info(`meeting created: ${row.code} by ${req.user!.id}`);
    res.status(201).json({ meeting: toPublic(row), link: meetingLink(row.code) });
  } catch (err) {
    next(err);
  }
});

/** Update a meeting. Teacher + owner only (teachers own what they create). */
router.patch("/:code", requireAuth, requireTeacher, async (req, res, next) => {
  try {
    const body = updateMeetingSchema.parse(req.body);
    const row = await findMeetingByCode(req.params.code);
    if (!row) {
      res.status(404).json({ error: "meeting not found" });
      return;
    }
    if (row.ownerId !== req.user!.id) {
      res.status(403).json({ error: "only the meeting owner can edit it" });
      return;
    }
    const startAt = body.startAt ? new Date(body.startAt) : row.startAt;
    const endAt = body.endAt === undefined ? row.endAt : body.endAt ? new Date(body.endAt) : null;
    if (body.startAt !== undefined && startAt.getTime() < Date.now()) {
      res.status(400).json({ error: "startAt must not be in the past" });
      return;
    }
    if (endAt && endAt <= startAt) {
      res.status(400).json({ error: "endAt must be after startAt" });
      return;
    }
    const updated = await updateMeeting(row.code, body);
    res.json({ meeting: toPublic(updated), link: meetingLink(updated.code) });
  } catch (err) {
    next(err);
  }
});

/** Cancel a meeting (soft delete). Teacher + owner only. */
router.delete("/:code", requireAuth, requireTeacher, async (req, res, next) => {
  try {
    const row = await findMeetingByCode(req.params.code);
    if (!row) {
      res.status(404).json({ error: "meeting not found" });
      return;
    }
    if (row.ownerId !== req.user!.id) {
      res.status(403).json({ error: "only the meeting owner can cancel it" });
      return;
    }
    const cancelled = await cancelMeeting(row.code);
    logger.info(`meeting cancelled: ${row.code} by ${req.user!.id}`);
    res.json({ meeting: toPublic(cancelled) });
  } catch (err) {
    next(err);
  }
});

/** Duplicate a meeting: fresh code, same schedule and settings. Teacher + owner only. */
router.post("/:code/duplicate", requireAuth, requireTeacher, async (req, res, next) => {
  try {
    const row = await findMeetingByCode(req.params.code);
    if (!row) {
      res.status(404).json({ error: "meeting not found" });
      return;
    }
    if (row.ownerId !== req.user!.id) {
      res.status(403).json({ error: "only the meeting owner can duplicate it" });
      return;
    }
    const copy = await duplicateMeeting(row);
    logger.info(`meeting duplicated: ${row.code} -> ${copy.code} by ${req.user!.id}`);
    res.status(201).json({ meeting: toPublic(copy), link: meetingLink(copy.code) });
  } catch (err) {
    next(err);
  }
});

/**
 * Attendance report for a meeting (Module 6). Teacher-only: any
 * teacher may view it (the owner is a teacher; students get 403).
 * 404 when the meeting does not exist, or when no report was ever
 * stored for it (the room never closed, or the persist failed).
 */
router.get("/:code/attendance", requireAuth, requireTeacher, async (req, res, next) => {
  try {
    const row = await findMeetingByCode(req.params.code);
    if (!row) {
      res.status(404).json({ error: "meeting not found" });
      return;
    }
    const reports = await findAttendanceReports(req.params.code);
    const report = reports[0];
    if (!report) {
      res.status(404).json({ error: "no attendance report for this meeting yet" });
      return;
    }
    res.json({ report: toPublicAttendance(report), reports: reports.map(toPublicAttendance) });
  } catch (err) {
    next(err);
  }
});

/**
 * Store a finished attendance report. Internal only: the media-service
 * POSTs this when a room closes, authenticated by the shared
 * INTERNAL_API_KEY (x-internal-api-key header) — no user token exists
 * at room close. The report's meetingId must match the :code, the
 * meeting must exist. Reposts update only the same run.
 */
router.post("/:code/attendance", requireInternalKey, async (req, res, next) => {
  try {
    const body = attendanceReportSchema.parse(req.body);
    if (body.meetingId !== req.params.code) {
      res.status(400).json({ error: "meetingId must match the meeting code" });
      return;
    }
    const row = await findMeetingByCode(req.params.code);
    if (!row) {
      res.status(404).json({ error: "meeting not found" });
      return;
    }
    const saved = await saveAttendanceReport(req.params.code, body);
    logger.info(`attendance report stored for meeting ${req.params.code}`);
    res.status(201).json({ report: toPublicAttendance(saved) });
  } catch (err) {
    next(err);
  }
});

/**
 * Check a meeting password before joining. No auth: anyone with the link
 * may attempt it. A meeting without a password always answers ok (no
 * token — the media-service only demands one when the meeting has a
 * password). A correct password answers ok plus a short-lived join
 * token for join-room; a wrong one answers 401 with no token.
 */
router.post("/:code/verify-password", async (req, res, next) => {
  try {
    const { password } = verifyPasswordSchema.parse(req.body);
    const attemptKey = (req.ip ?? "unknown") + ":" + req.params.code;
    if (!verifyPasswordLimiter.allow(attemptKey)) {
      res.status(429).json({ error: "too many attempts, try again later" });
      return;
    }
    const row = await findMeetingByCode(req.params.code);
    if (!row) {
      res.status(404).json({ error: "meeting not found" });
      return;
    }
    if (!row.passwordHash) {
      res.json({ ok: true });
      return;
    }
    if (await checkMeetingPassword(password, row.passwordHash)) {
      // Correct password: hand back a short-lived join token the
      // media-service verifies at join-room. The token — not the
      // link page's local flag — is what opens a password meeting.
      res.json({ ok: true, joinToken: signMeetingJoinToken(row.code) });
      return;
    }
    res.status(401).json({ error: "wrong password" });
  } catch (err) {
    next(err);
  }
});

export default router;
