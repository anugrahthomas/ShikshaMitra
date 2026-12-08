import bcrypt from "bcryptjs";
import { z } from "zod";

/** IANA timezone, or the literal "local" for meetings without a zone. */
const timezoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((tz) => {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, { message: "invalid timezone" });

const recurrenceSchema = z
  .object({
    freq: z.enum(["daily", "weekly", "monthly"]),
    interval: z.number().int().min(1).max(30),
    count: z.number().int().min(1).max(200).optional(),
    until: z.string().datetime({ offset: true }).optional(),
  })
  .refine((r) => !(r.count !== undefined && r.until !== undefined), {
    message: "give count or until, not both",
  });

const formatSchema = z.enum(["interactive", "audio-only", "webinar", "large-classroom"]);

export const createMeetingSchema = z.object({
  title: z.string().trim().min(1).max(120),
  format: formatSchema.optional(),
  description: z.string().trim().max(2000).optional(),
  /** instant meetings start now; scheduled meetings give startAt/endAt */
  type: z.enum(["instant", "scheduled"]).optional(),
  startAt: z.string().datetime({ offset: true }).optional(),
  endAt: z.string().datetime({ offset: true }).optional(),
  timezone: timezoneSchema.optional(),
  /** 4-64 chars; omitted = no password */
  password: z.string().min(4).max(64).optional(),
  recurrence: recurrenceSchema.optional(),
  /** joiners wait until the host joins; omitted = scheduled true, instant false (store) */
  requireHostFirst: z.boolean().optional(),
  /** one session per signed-in account; omitted = scheduled true, instant false (store) */
  preventDuplicates: z.boolean().optional(),
}).refine((b) => {
  if (b.type === "instant") return true;
  return b.startAt !== undefined;
}, { message: "startAt is required for scheduled meetings" }).refine((b) => {
  // An instant meeting starts now and has no end or series: silently
  // dropping an endAt or expanding a recurrence from "now" would be
  // wrong, so both are rejected outright.
  if (b.type !== "instant") return true;
  return b.endAt === undefined && b.recurrence === undefined;
}, { message: "instant meetings cannot have endAt or recurrence" });

export const updateMeetingSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  format: formatSchema.optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  startAt: z.string().datetime({ offset: true }).optional(),
  endAt: z.string().datetime({ offset: true }).nullable().optional(),
  timezone: timezoneSchema.optional(),
  /** set a new password; empty string clears it; omitted = unchanged.
   *  A new password must be at least 4 chars, like on create — 1-3
   *  char passwords are rejected, not silently accepted. */
  password: z.string().min(0).max(64).optional().refine((p) => p === undefined || p === "" || p.length >= 4, {
    message: "password must be empty or at least 4 characters",
  }),
  recurrence: recurrenceSchema.nullable().optional(),
  /** omitted = unchanged; an explicit value toggles host-first joining */
  requireHostFirst: z.boolean().optional(),
  /** omitted = unchanged; an explicit value toggles duplicate-session blocking */
  preventDuplicates: z.boolean().optional(),
});

export const verifyPasswordSchema = z.object({
  password: z.string().min(1).max(64),
});

// ---------------------------------------------------------------------------
// Attendance reports (Module 6)
// ---------------------------------------------------------------------------

/** One attendee line: one join session. Times are epoch-ms. */
const attendanceAttendeeSchema = z.object({
  name: z.string().trim().min(1).max(100),
  userId: z.string().min(1).max(200).optional(),
  joinedAt: z.number().int().nonnegative(),
  leftAt: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  joinCount: z.number().int().min(1).optional(),
});

/**
 * The finished report the media-service POSTs when a room closes.
 * `meetingId` must match the :code in the URL (checked in the route).
 * `qualitySummary` is opaque — any JSON the quality-analytics worker
 * wrote into the room's attendance record passes through untouched.
 */
export const attendanceReportSchema = z
  .object({
    meetingId: z.string().min(1).max(100).nullable(),
    roomId: z.string().min(1).max(200),
    startedAt: z.number().int().nonnegative(),
    endedAt: z.number().int().nonnegative(),
    attendees: z.array(attendanceAttendeeSchema).max(500),
    qualitySummary: z.unknown().optional(),
  })
  .refine((b) => b.endedAt >= b.startedAt, { message: "endedAt must not be before startedAt" })
  .refine((b) => b.attendees.every((a) => a.leftAt >= a.joinedAt), {
    message: "leftAt must not be before joinedAt",
  });

export type AttendanceReportBody = z.infer<typeof attendanceReportSchema>;

export type CreateMeetingBody = z.infer<typeof createMeetingSchema>;
export type UpdateMeetingBody = z.infer<typeof updateMeetingSchema>;

/** bcrypt helpers for the optional meeting password. */
export async function hashMeetingPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function checkMeetingPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}
