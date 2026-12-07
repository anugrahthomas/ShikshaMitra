import { Prisma } from "@prisma/client";
import type { AttendanceReport, Meeting } from "@prisma/client";
import { prisma } from "../db.js";
import { newMeetingCode } from "../services/codes.js";
import { expandRecurrence, isRecurrenceRule } from "../services/recurrence.js";
import type { Occurrence, RecurrenceRule } from "../services/recurrence.js";
import { hashMeetingPassword } from "../validation.js";
import type { CreateMeetingBody, UpdateMeetingBody } from "../validation.js";

/** The Meeting row as Prisma returns it (recurrence is Json). */
export type MeetingRow = Meeting;

/** Public shape: no password hash, no internal fields beyond the code. */
export interface MeetingPublic {
  code: string;
  title: string;
  description: string | null;
  ownerId: string;
  ownerName: string;
  type: string;
  format: "interactive" | "audio-only" | "webinar" | "large-classroom";
  status: string;
  startAt: string;
  endAt: string | null;
  timezone: string;
  hasPassword: boolean;
  requireHostFirst: boolean;
  preventDuplicates: boolean;
  recurrence: RecurrenceRule | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeetingWithOccurrences extends MeetingPublic {
  occurrences: { index: number; startAt: string; endAt: string | null }[];
}

function recurrenceOf(row: MeetingRow): RecurrenceRule | null {
  return isRecurrenceRule(row.recurrence) ? (row.recurrence as RecurrenceRule) : null;
}

export function toPublic(row: MeetingRow): MeetingPublic {
  return {
    code: row.code,
    title: row.title,
    description: row.description,
    ownerId: row.ownerId,
    ownerName: row.ownerName,
    type: row.type,
    format: row.format === "webinar" || row.format === "large-classroom" || row.format === "audio-only" ? row.format : "interactive",
    status: row.status,
    startAt: row.startAt.toISOString(),
    endAt: row.endAt ? row.endAt.toISOString() : null,
    timezone: row.timezone,
    hasPassword: row.passwordHash !== null,
    requireHostFirst: row.requireHostFirst,
    preventDuplicates: row.preventDuplicates,
    recurrence: recurrenceOf(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function withOccurrences(row: MeetingRow, from: Date, to: Date): MeetingWithOccurrences {
  const occurrences: Occurrence[] = expandRecurrence(
    row.startAt,
    row.endAt,
    recurrenceOf(row),
    from,
    to,
  );
  return {
    ...toPublic(row),
    occurrences: occurrences.map((o) => ({
      index: o.index,
      startAt: o.startAt.toISOString(),
      endAt: o.endAt ? o.endAt.toISOString() : null,
    })),
  };
}

export interface CreateMeetingInput extends CreateMeetingBody {
  ownerId: string;
  ownerName: string;
}

/** Create a meeting; the code is generated here (unique, retry on collision). */
export async function createMeeting(input: CreateMeetingInput): Promise<MeetingRow> {
  const isInstant = input.type === "instant";
  const startAt = isInstant ? new Date() : new Date(input.startAt!);
  const endAt = isInstant ? null : input.endAt ? new Date(input.endAt) : null;
  const passwordHash = input.password ? await hashMeetingPassword(input.password) : null;
  const data = {
    title: input.title,
    description: input.description ?? null,
    ownerId: input.ownerId,
    ownerName: input.ownerName,
    type: isInstant ? "instant" : "scheduled",
    format: input.format ?? "interactive",
    status: "scheduled",
    startAt,
    endAt,
    timezone: input.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    passwordHash,
    // Prisma cannot express a type-conditional default: an explicit
    // value wins, otherwise scheduled meetings require the host
    // first and instant meetings do not.
    requireHostFirst: input.requireHostFirst ?? (isInstant ? false : true),
    // Same type-conditional default as requireHostFirst: an explicit
    // value wins, otherwise scheduled meetings block duplicate
    // sessions and instant meetings do not.
    preventDuplicates: input.preventDuplicates ?? (isInstant ? false : true),
    recurrence: input.recurrence ? { ...input.recurrence } : null,
  };
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await prisma.meeting.create({ data: { ...data, code: newMeetingCode() } });
    } catch (err) {
      // P2002 on the unique code — vanishingly rare, just try another.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && attempt < 4) continue;
      throw err;
    }
  }
  throw new Error("could not allocate a meeting code");
}

export async function findMeetingByCode(code: string): Promise<MeetingRow | null> {
  return prisma.meeting.findUnique({ where: { code } });
}

/**
 * List meetings that have at least one occurrence inside [from, to].
 * `mine` narrows to the caller's own meetings; otherwise every scheduled
 * meeting is visible (students see the class list; joining is gated by the
 * link and the optional password). `status` narrows to scheduled or
 * cancelled meetings (default: all) — a cancelled meeting must not
 * consume the budget of an upcoming-meetings query.
 *
 * The query takes the NEWEST 500 rows first, then re-sorts ascending in
 * memory: taking the oldest 500 would let old meetings crowd the newest
 * ones out of the list entirely.
 */
export async function listMeetings(
  from: Date,
  to: Date,
  mineOnly: boolean,
  ownerId: string,
  status?: "scheduled" | "cancelled",
): Promise<MeetingWithOccurrences[]> {
  const rows = await prisma.meeting.findMany({
    where: {
      ...(mineOnly ? { ownerId } : {}),
      ...(status ? { status } : {}),
      startAt: { lte: to },
    },
    orderBy: { startAt: "desc" },
    take: 500,
  });
  rows.sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const out: MeetingWithOccurrences[] = [];
  for (const row of rows) {
    const withOcc = withOccurrences(row, from, to);
    if (withOcc.occurrences.length > 0) out.push(withOcc);
  }
  return out;
}

export async function updateMeeting(code: string, patch: UpdateMeetingBody): Promise<MeetingRow> {
  const data: Prisma.MeetingUpdateInput = {};
  if (patch.format !== undefined) data.format = patch.format;
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.description !== undefined) data.description = patch.description;
  if (patch.startAt !== undefined) data.startAt = new Date(patch.startAt);
  if (patch.endAt !== undefined) data.endAt = patch.endAt ? new Date(patch.endAt) : null;
  if (patch.timezone !== undefined) data.timezone = patch.timezone;
  if (patch.requireHostFirst !== undefined) data.requireHostFirst = patch.requireHostFirst;
  if (patch.preventDuplicates !== undefined) data.preventDuplicates = patch.preventDuplicates;
  if (patch.recurrence !== undefined) {
    data.recurrence = patch.recurrence ? { ...patch.recurrence } : null;
  }
  if (patch.password !== undefined) {
    data.passwordHash = patch.password === "" ? null : await hashMeetingPassword(patch.password);
  }
  return prisma.meeting.update({ where: { code }, data });
}

/** Cancel = soft delete: status flips, the record stays for the past list. */
export async function cancelMeeting(code: string): Promise<MeetingRow> {
  return prisma.meeting.update({ where: { code }, data: { status: "cancelled" } });
}

// ---------------------------------------------------------------------------
// Attendance reports (Module 6)
// ---------------------------------------------------------------------------

/** Public shape of a stored attendance report (times as ISO strings). */
export interface AttendanceReportPublic {
  meetingCode: string;
  roomId: string;
  startedAt: string;
  endedAt: string;
  attendees: unknown;
  qualitySummary: unknown;
  createdAt: string;
  updatedAt: string;
}

export function toPublicAttendance(row: AttendanceReport): AttendanceReportPublic {
  return {
    meetingCode: row.meetingCode,
    roomId: row.roomId,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt.toISOString(),
    attendees: row.attendees,
    qualitySummary: row.qualitySummary ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Store each run separately using its actual start time as a stable key. */
export async function saveAttendanceReport(
  meetingCode: string,
  report: { roomId: string; startedAt: number; endedAt: number; attendees: unknown; qualitySummary?: unknown },
): Promise<AttendanceReport> {
  const startedAt = new Date(report.startedAt);
  const payload = {
    roomId: report.roomId,
    endedAt: new Date(report.endedAt),
    attendees: report.attendees as Prisma.InputJsonValue,
    qualitySummary: report.qualitySummary == null ? null : report.qualitySummary as Prisma.InputJsonValue,
  };
  const key = { meetingCode_startedAt: { meetingCode, startedAt } };
  try {
    return await prisma.attendanceSession.upsert({ where: key, create: { meetingCode, startedAt, ...payload }, update: payload });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    return prisma.attendanceSession.update({ where: key, data: payload });
  }
}

export async function findAttendanceReports(meetingCode: string): Promise<AttendanceReport[]> {
  const [sessions, legacy] = await Promise.all([
    prisma.attendanceSession.findMany({ where: { meetingCode }, orderBy: { startedAt: "desc" }, take: 50 }),
    prisma.attendanceReport.findUnique({ where: { meetingCode } }),
  ]);
  if (legacy && !sessions.some(({ startedAt }) => startedAt.getTime() === legacy.startedAt.getTime())) {
    return [...sessions, legacy].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime()).slice(0, 50);
  }
  return sessions;
}

/** Duplicate: a fresh code, same schedule and settings, title gains " (copy)".
 *  The title is truncated first so a 120-char title plus " (copy)" cannot
 *  overflow the 120-char title limit. */
export async function duplicateMeeting(row: MeetingRow): Promise<MeetingRow> {
  const data = {
    title: row.title.slice(0, 113) + " (copy)",
    description: row.description,
    ownerId: row.ownerId,
    ownerName: row.ownerName,
    type: row.type,
    format: row.format,
    status: "scheduled",
    startAt: row.startAt,
    endAt: row.endAt,
    timezone: row.timezone,
    passwordHash: row.passwordHash,
    requireHostFirst: row.requireHostFirst,
    preventDuplicates: row.preventDuplicates,
    recurrence: recurrenceOf(row) ? { ...recurrenceOf(row)! } : null,
  };
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await prisma.meeting.create({ data: { ...data, code: newMeetingCode() } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && attempt < 4) continue;
      throw err;
    }
  }
  throw new Error("could not allocate a meeting code");
}
