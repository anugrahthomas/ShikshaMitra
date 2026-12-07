/**
 * Attendance reports (Module 6) — client-side helpers (pure, unit-tested).
 *
 * Two sources: the stored report from the meetings-service
 * (GET /api/meetings/:code/attendance, teacher-only) and the short-lived
 * snapshot on the media-service (GET {media}/api/media/attendance/:roomId,
 * kept for 15 minutes after the room closes, for ad-hoc rooms and for
 * the download on the call-end screen). Both shapes are rendered from
 * the same attendee lines; the stored shape carries ISO strings for
 * startedAt/endedAt, the snapshot carries epoch-ms — normalize with
 * normalizeAttendanceReport before rendering or exporting.
 */
import type { AttendanceAttendee, AttendanceReport, StoredAttendanceReport } from "../call/protocol.ts";
import { mediaBaseUrl } from "../call/chatFiles.ts";

/** A report with every time as epoch-ms, whatever the source was. */
export interface NormalizedAttendanceReport {
  meetingId: string | null;
  roomId: string;
  startedAt: number;
  endedAt: number;
  attendees: AttendanceAttendee[];
  qualitySummary?: unknown;
}

export function normalizeAttendanceReport(
  report: AttendanceReport | StoredAttendanceReport,
): NormalizedAttendanceReport {
  const startedAt =
    typeof report.startedAt === "string" ? Date.parse(report.startedAt) : report.startedAt;
  const endedAt =
    typeof report.endedAt === "string" ? Date.parse(report.endedAt) : report.endedAt;
  const meetingId =
    "meetingCode" in report ? report.meetingCode : report.meetingId;
  return {
    meetingId,
    roomId: report.roomId,
    startedAt,
    endedAt,
    attendees: report.attendees,
    qualitySummary: report.qualitySummary,
  };
}

/** 0 -> "0s", 90000 -> "1m 30s", 3661000 -> "1h 1m 1s". */
export function formatDurationMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(hours + "h");
  if (minutes > 0 || hours > 0) parts.push(minutes + "m");
  parts.push(seconds + "s");
  return parts.join(" ");
}

function csvCell(value: string): string {
  if (value.indexOf(",") === -1 && value.indexOf('"') === -1 && value.indexOf("\n") === -1) return value;
  return '"' + value.split('"').join('""') + '"';
}

/** One CSV row per join session, in report order. */
export function attendanceToCsv(report: NormalizedAttendanceReport): string {
  const lines: string[] = [
    "Name,User ID,Joined,Left,Duration,Joins",
  ];
  for (const a of report.attendees) {
    lines.push(
      [
        csvCell(a.name),
        csvCell(a.userId ?? ""),
        csvCell(new Date(a.joinedAt).toISOString()),
        csvCell(new Date(a.leftAt).toISOString()),
        csvCell(formatDurationMs(a.durationMs)),
        csvCell(String(a.joinCount ?? 1)),
      ].join(","),
    );
  }
  return lines.join("\n") + "\n";
}

/** File name for a report download: attendance-<code>-<date>.csv. */
export function attendanceCsvFileName(report: NormalizedAttendanceReport): string {
  const day = new Date(report.startedAt).toISOString().slice(0, 10);
  const code = (report.meetingId ?? report.roomId).replace(/[^A-Za-z0-9_-]/g, "");
  return "attendance-" + code + "-" + day + ".csv";
}

/** Trigger a browser download of the report as CSV. */
export function downloadAttendanceCsv(report: NormalizedAttendanceReport): void {
  const blob = new Blob([attendanceToCsv(report)], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = attendanceCsvFileName(report);
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Full URL for a room's snapshot on the media-service. */
export function attendanceSnapshotUrl(roomId: string): string {
  return mediaBaseUrl() + "/api/media/attendance/" + encodeURIComponent(roomId);
}

/**
 * Fetch a just-closed room's snapshot. Returns null when there is no
 * snapshot (room still open, snapshot expired after 15 minutes, or
 * the media-service is unreachable) — the caller shows "not
 * available" rather than an error.
 */
export async function fetchAttendanceSnapshot(
  roomId: string,
): Promise<NormalizedAttendanceReport | null> {
  try {
    const res = await fetch(attendanceSnapshotUrl(roomId));
    if (!res.ok) return null;
    const body = (await res.json()) as { report?: AttendanceReport };
    if (!body.report) return null;
    return normalizeAttendanceReport(body.report);
  } catch {
    return null;
  }
}


export function summarizeAttendance(report: NormalizedAttendanceReport) {
  const participants = new Set(report.attendees.map((item) => item.userId ? "user:" + item.userId : "guest:" + item.name));
  const oneMinute = 60_000;
  return {
    participants: participants.size,
    duration: formatDurationMs(report.endedAt - report.startedAt),
    late: report.attendees.filter((item) => item.joinedAt - report.startedAt >= oneMinute).length,
    early: report.attendees.filter((item) => report.endedAt - item.leftAt >= oneMinute).length,
  };
}
