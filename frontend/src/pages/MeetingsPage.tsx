import MeetingReport from "../components/Meetings/MeetingReport.tsx";
import { CLASSROOM_FORMAT_LABELS, type ClassroomFormat } from "../call/classroomFormats.ts";
import RecordingPlayer from "../components/Meetings/RecordingPlayer.tsx";
import { downloadOccurrenceCalendar } from "../meetings/calendar.ts";
import { reminderId, toggleReminder, useReminders } from "../meetings/reminders.ts";
import { useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { useSelector } from "react-redux";
import {
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Link2,
  Lock,
  Pencil,
  Plus,
  Trash2,
  Video,
  X,
  Zap,
} from "lucide-react";
import {
  useCancelMeetingMutation,
  useCreateMeetingMutation,
  useDuplicateMeetingMutation,
  useGetMeetingsQuery,
  useLazyGetAttendanceQuery,
  useUpdateMeetingMutation,
  apiErrorMessage,
  type Meeting,
} from "../store/meetingsApi.ts";
import { useGetMeQuery } from "../store/authApi.ts";
import type { RootState } from "../store/index.ts";
import {
  downloadRecording,
  fetchRecordings,
  type RecordingView,
} from "../call/recordings.ts";
import { formatFileSize } from "../call/chatFiles.ts";
import {
  dayKey,
  flattenOccurrences,
  formatRange,
  formatStart,
  groupByDay,
  isUpcomingClass,
  localTimezone,
  monthGrid,
  timezoneOptions,
  toInputValue,
  zoneLabel,
  type OccurrenceRow,
} from "../meetings/dates.ts";
import {
  buildCreateMeetingInput,
  buildUpdateMeetingInput,
  type MeetingFormInput,
} from "../meetings/meetingForm.ts";

type Tab = "upcoming" | "past";

/** The create/edit form state — the same shape the payload builders
 *  in ../meetings/meetingForm.ts take. */
type FormState = MeetingFormInput;

function emptyForm(): FormState {
  const start = new Date(Date.now() + 60 * 60 * 1000);
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  return {
    code: null,
    title: "",
    format: "interactive",
    description: "",
    start: toInputValue(start),
    end: toInputValue(end),
    timezone: localTimezone(),
    password: "",
    clearPassword: false,
    requireHostFirst: true,
    preventDuplicates: true,
    recurrence: "none",
    interval: 1,
    endMode: "never",
    count: 10,
    until: "",
  };
}

function formFor(meeting: Meeting): FormState {
  const base = emptyForm();
  const recurrence = meeting.recurrence;
  return {
    ...base,
    code: meeting.code,
    title: meeting.title,
    format: meeting.format ?? "interactive",
    description: meeting.description ?? "",
    start: toInputValue(new Date(meeting.startAt)),
    end: meeting.endAt ? toInputValue(new Date(meeting.endAt)) : "",
    timezone: meeting.timezone,
    requireHostFirst: meeting.requireHostFirst ?? true,
    preventDuplicates: meeting.preventDuplicates ?? true,
    recurrence: recurrence ? recurrence.freq : "none",
    interval: recurrence ? recurrence.interval : 1,
    endMode: recurrence?.count !== undefined ? "count" : recurrence?.until ? "until" : "never",
    count: recurrence?.count ?? 10,
    until: recurrence?.until ? recurrence.until.slice(0, 10) : "",
  };
}

function MeetingRowCard({
  row,
  isMine,
  canViewAttendance,
  isPast,
  hasReminder,
  onReminder,
  onEdit,
  onDuplicate,
  onCancel,
}: {
  row: OccurrenceRow;
  isMine: boolean;
  canViewAttendance: boolean;
  isPast: boolean;
  hasReminder: boolean;
  onReminder: () => void;
  onEdit: (m: Meeting) => void;
  onDuplicate: (m: Meeting) => void;
  onCancel: (m: Meeting) => void;
}) {
  const navigate = useNavigate();
  const { meeting, startAt, endAt } = row;
  const [copied, setCopied] = useState(false);
  // Recordings (Module 6): listed per meeting code after the meeting
  // ends. The server only lists for someone who was in the room, so
  // the fetch carries this user's access token.
  const token = useSelector((s: RootState) => s.auth.accessToken);
  const [showRecordings, setShowRecordings] = useState(false);
  const [playing, setPlaying] = useState<RecordingView>();
  const download = async (recording: RecordingView) => {
    setRecordingsError(null);
    try {
      await downloadRecording(recording, token ?? undefined);
    } catch (failure) {
      setRecordingsError(failure instanceof Error ? failure.message : "Couldn’t download the recording.");
    }
  };
  const [recordings, setRecordings] = useState<RecordingView[] | null>(null);
  const [recordingsError, setRecordingsError] = useState<string | null>(null);
  const [recordingsLoading, setRecordingsLoading] = useState(false);
  const loadRecordings = async () => {
    if (showRecordings) {
      setShowRecordings(false);
      return;
    }
    setShowRecordings(true);
    if (recordings) return;
    setRecordingsLoading(true);
    setRecordingsError(null);
    try {
      setRecordings(await fetchRecordings(meeting.code, token ?? undefined));
    } catch (err) {
      setRecordingsError(err instanceof Error ? err.message : "could not list recordings");
    } finally {
      setRecordingsLoading(false);
    }
  };
  // Attendance (Module 6): fetched lazily when a teacher opens it —
  // the server only stores a report once the room has closed.
  const [attendanceOpen, setAttendanceOpen] = useState(false);
  const [fetchAttendance, { data: attendanceData, isFetching: attendanceLoading, isError: attendanceError }] =
    useLazyGetAttendanceQuery();
  const toggleAttendance = () => {
    if (attendanceOpen) {
      setAttendanceOpen(false);
      return;
    }
    setAttendanceOpen(true);
    void fetchAttendance(meeting.code);
  };
  const link = `${window.location.origin}/m/${meeting.code}`;
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable — the link is shown below the button */
    }
  };
  const cancelled = meeting.status === "cancelled";
  return (
    <div className="ui-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-bold text-ink">{meeting.title}</h3>
            {meeting.recurrence && (
              <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-info">
                {meeting.recurrence.freq}
                {meeting.recurrence.interval > 1 ? ` every ${meeting.recurrence.interval}` : ""}
              </span>
            )}
            {cancelled && (
              <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-danger">
                Cancelled
              </span>
            )}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4" />
              {formatStart(startAt)} · {formatRange(startAt, endAt)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4" />
              {zoneLabel(meeting.timezone, startAt)} ({meeting.timezone})
            </span>
            {meeting.hasPassword && (
              <span className="inline-flex items-center gap-1">
                <Lock className="h-3.5 w-3.5" /> Password protected
              </span>
            )}
          </p>
          {meeting.description && (
            <p className="mt-1.5 text-sm text-secondary">{meeting.description}</p>
          )}
          <p className="mt-1 text-xs text-muted">{CLASSROOM_FORMAT_LABELS[meeting.format ?? "interactive"]} · Hosted by {meeting.ownerName}</p>
        </div>
        {!cancelled && !isPast && (
          <button type="button" onClick={() => navigate(`/m/${meeting.code}`)} className="ui-button ui-button-primary shrink-0">
            <Video size={16} aria-hidden="true" /> {isMine ? "Start class" : "Join class"}
          </button>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {!cancelled && !isPast && (
          <>
            <button type="button" onClick={() => downloadOccurrenceCalendar(row, link)} className="ui-button ui-button-secondary">
              <CalendarDays size={15} aria-hidden="true" /> Add to calendar
            </button>
            <button type="button" aria-pressed={hasReminder} onClick={onReminder} className="ui-button ui-button-secondary">
              <Bell size={15} aria-hidden="true" /> {hasReminder ? "Reminder set" : "Remind me here"}
            </button>
          </>
        )}
        {isPast && !cancelled && (
          <button type="button" onClick={() => navigate(`/m/${meeting.code}`)} className="rounded-xl border border-line px-3 py-1.5 text-xs font-semibold text-secondary hover:bg-soft">
            Open class
          </button>
        )}
        <button
          type="button"
          onClick={copyLink}
          className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-secondary transition hover:bg-soft"
        >
          {copied ? <Copy className="h-3.5 w-3.5 text-accent-text" /> : <Link2 className="h-3.5 w-3.5" />}
          {copied ? "Link copied" : "Copy link"}
        </button>
        <button
          type="button"
          onClick={() => void loadRecordings()}
          className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-secondary transition hover:bg-soft"
        >
          <Video className="h-3.5 w-3.5" />
          {showRecordings ? "Hide recordings" : "Recordings"}
        </button>
        {canViewAttendance && (
          <button
            type="button"
            onClick={toggleAttendance}
            className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-secondary transition hover:bg-soft"
          >
            <Clock className="h-3.5 w-3.5" /> {attendanceOpen ? "Hide report" : "Meeting report"}
          </button>
        )}
        {isMine && !cancelled && (
          <>
            <button
              type="button"
              onClick={() => onEdit(meeting)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-secondary transition hover:bg-soft"
            >
              <Pencil className="h-3.5 w-3.5" /> Edit
            </button>
            <button
              type="button"
              onClick={() => onDuplicate(meeting)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-secondary transition hover:bg-soft"
            >
              <Copy className="h-3.5 w-3.5" /> Duplicate
            </button>
            <button
              type="button"
              onClick={() => onCancel(meeting)}
              className="inline-flex items-center gap-1.5 rounded-full border border-red-500/30 px-3 py-1.5 text-xs font-semibold text-danger transition hover:bg-red-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" /> Cancel
            </button>
          </>
        )}
      </div>
      {showRecordings && (
        <div className="mt-3 border-t border-line pt-3">
          {recordingsLoading && (
            <p className="text-xs text-muted">Loading recordings…</p>
          )}
          {recordingsError && (
            <p className="text-xs text-danger">{recordingsError}</p>
          )}
          {!recordingsLoading && !recordingsError && recordings?.length === 0 && (
            <p className="text-xs text-muted">
              No recordings for this meeting yet — the host records from the call, and the file appears here after the meeting ends.
            </p>
          )}
          {recordings?.map((recording) => (
            <div
              key={recording.id}
              className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-soft px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">{recording.fileName}</p>
                <p className="text-xs text-muted">
                  {new Date(recording.startedAt).toLocaleString()} · {formatFileSize(recording.size)} · started by {recording.startedByName}
                  {recording.cloudStatus === "uploaded" ? " · backed up to cloud" : recording.cloudStatus === "failed" ? " · cloud backup failed" : recording.cloudStatus === "unconfigured" ? " · cloud not configured" : " · local only"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setPlaying(recording)} className="ui-button ui-button-secondary">Play recording</button>
              <button
                type="button"
                onClick={() => void download(recording)}
                className="shrink-0 rounded-full bg-accent px-3 py-1.5 text-xs font-bold text-ink transition hover:bg-accent-hover"
              >
                Download
              </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {playing && <RecordingPlayer recording={playing} token={token ?? undefined} onClose={() => setPlaying(undefined)} />}
      {attendanceOpen && (
        <div className="mt-3 border-t border-line pt-3">
          {attendanceLoading && (
            <p className="text-sm text-muted">Loading attendance…</p>
          )}
          {!attendanceLoading && attendanceError && (
            <p className="text-sm text-muted">
              No attendance report yet — it appears once the meeting has ended.
            </p>
          )}
          {!attendanceLoading && !attendanceError && attendanceData && (
            <MeetingReport reports={attendanceData.reports ?? [attendanceData.report]} />
          )}
        </div>
      )}
    </div>
  );
}

const MeetingsPage = () => {
  const navigate = useNavigate();
  const user = useSelector((s: RootState) => s.auth.user);
  const reminders = useReminders(user?.id ?? "");
  const { isLoading: meLoading } = useGetMeQuery();
  const isTeacher = user?.role === "teacher";

  const [searchParams, setSearchParams] = useSearchParams();
  const tab: Tab = searchParams.get("view") === "past" ? "past" : "upcoming";
  const setTab = (next: Tab) => {
    setSelectedDay(null);
    setSearchParams((params) => {
      if (next === "past") params.set("view", "past");
      else params.delete("view");
      return params;
    }, { replace: true });
  };
  // Ticks every 60s so the upcoming/past counts refresh without a refetch.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const now = new Date(nowMs);
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth());
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(() => searchParams.has("new") ? emptyForm() : null);
  const [formError, setFormError] = useState<string | null>(null);

  // Fixed once per mount: recomputing from Date.now() every render would
  // change the query args and refetch the list on every render.
  const [range] = useState(() => {
    const today = Date.now();
    return {
      from: new Date(today - 180 * 86_400_000).toISOString(),
      to: new Date(today + 365 * 86_400_000).toISOString(),
    };
  });
  const { data, isLoading, error, refetch } = useGetMeetingsQuery(range, { skip: !user });
  const [createMeeting, { isLoading: creating }] = useCreateMeetingMutation();
  const [updateMeeting, { isLoading: updating }] = useUpdateMeetingMutation();
  const [cancelMeeting] = useCancelMeetingMutation();
  const [duplicateMeeting] = useDuplicateMeetingMutation();

  const meetings = useMemo(() => data?.meetings ?? [], [data]);
  const rows = useMemo(() => flattenOccurrences(meetings), [meetings]);
  const byDay = useMemo(() => groupByDay(rows), [rows]);
  const upcoming = useMemo(
    () => rows.filter((row) => isUpcomingClass(row, nowMs)),
    [rows, nowMs],
  );
  const past = useMemo(
    () =>
      rows.filter((row) => !isUpcomingClass(row, nowMs)).reverse(),
    [rows, nowMs],
  );
  const shown = (tab === "upcoming" ? upcoming : past).filter(
    (r) => !selectedDay || dayKey(r.startAt) === selectedDay,
  );

  const shiftMonth = (delta: number) => {
    const d = new Date(calYear, calMonth + delta, 1);
    setCalYear(d.getFullYear());
    setCalMonth(d.getMonth());
  };

  const startInstant = async () => {
    if (!user) return;
    try {
      const result = await createMeeting({
        type: "instant",
        title: `${user.name}'s class`,
      }).unwrap();
      navigate(`/m/${result.meeting.code}`);
    } catch (err) {
      setFormError(apiErrorMessage(err));
    }
  };

  const closeForm = () => {
    setForm(null);
    setFormError(null);
    if (searchParams.has("new")) {
      setSearchParams((params) => {
        params.delete("new");
        return params;
      }, { replace: true });
    }
  };

  const submitForm = async () => {
    if (!form) return;
    setFormError(null);
    const title = form.title.trim();
    if (!title) {
      setFormError("A title is required.");
      return;
    }
    const startAt = new Date(form.start);
    const endAt = form.end ? new Date(form.end) : null;
    if (Number.isNaN(startAt.getTime())) {
      setFormError("Pick a start time.");
      return;
    }
    if (endAt && endAt <= startAt) {
      setFormError("The end time must be after the start time.");
      return;
    }
    try {
      if (form.code) {
        await updateMeeting({ code: form.code, body: buildUpdateMeetingInput(form) }).unwrap();
      } else {
        await createMeeting(buildCreateMeetingInput(form)).unwrap();
      }
      closeForm();
    } catch (err) {
      setFormError(apiErrorMessage(err));
    }
  };

  const cancel = async (meeting: Meeting) => {
    if (!window.confirm(`Cancel "${meeting.title}"? It will stay in your past meetings.`)) return;
    try {
      await cancelMeeting(meeting.code).unwrap();
    } catch (err) {
      setFormError(apiErrorMessage(err));
    }
  };

  const duplicate = async (meeting: Meeting) => {
    try {
      const result = await duplicateMeeting(meeting.code).unwrap();
      setForm(formFor(result.meeting));
    } catch (err) {
      setFormError(apiErrorMessage(err));
    }
  };

  if (!meLoading && !user) return <Navigate to="/login" replace />;

  const monthName = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(
    new Date(calYear, calMonth, 1),
  );
  const weeks = monthGrid(calYear, calMonth);
  const todayKey = dayKey(new Date(nowMs));

  return (
    <div className="px-4 py-8 sm:px-8 sm:py-12">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">Class schedule</h1>
            <p className="mt-1 text-sm text-muted">
              {isTeacher ? "Schedule classes, share the link, and join when it starts." : "Your classes — join from here when one starts."}
            </p>
          </div>
          {isTeacher && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={startInstant}
                disabled={creating}
                className="ui-button ui-button-primary"
              >
                <Zap className="h-4 w-4" /> Start instant class
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setForm(emptyForm());
                }}
                className="ui-button ui-button-secondary"
              >
                <Plus className="h-4 w-4" /> Schedule class
              </button>
            </div>
          )}
        </div>

        {formError && (
          <p role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-danger">
            {formError}
          </p>
        )}

        {form && isTeacher && (
          <form className="ui-card mt-6 max-w-3xl p-5 sm:p-7" onSubmit={(event) => {
            event.preventDefault();
            void submitForm();
          }}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">{form.code ? "Edit class" : "Schedule class"}</h2>
              <button
                type="button"
                onClick={closeForm}
                className="rounded-full p-1.5 text-muted transition hover:bg-soft hover:text-ink"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-secondary">Title</span>
                <input
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  maxLength={120}
                  placeholder="Maths 101 — Fractions"
                  className="w-full rounded-xl border border-line bg-soft px-4 py-3 text-sm font-semibold text-ink focus:border-accent"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-secondary">Description</span>
                <textarea
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  maxLength={2000}
                  rows={2}
                  placeholder="What the class covers (optional)"
                  className="w-full resize-none rounded-xl border border-line bg-soft px-4 py-3 text-sm text-ink focus:border-accent"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-secondary">Class format</span>
                <select value={form.format ?? "interactive"} onChange={(event) => setForm({ ...form, format: event.target.value as ClassroomFormat })} className="ui-field">
                  {Object.entries(CLASSROOM_FORMAT_LABELS).map(([format, label]) => <option key={format} value={format}>{label}</option>)}
                </select>
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-secondary">Starts</span>
                  <input
                    type="datetime-local"
                    value={form.start}
                    onChange={(e) => setForm({ ...form, start: e.target.value })}
                    className="w-full rounded-xl border border-line bg-soft px-4 py-3 text-sm font-semibold text-ink focus:border-accent"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-secondary">Ends (optional)</span>
                  <input
                    type="datetime-local"
                    value={form.end}
                    onChange={(e) => setForm({ ...form, end: e.target.value })}
                    className="w-full rounded-xl border border-line bg-soft px-4 py-3 text-sm font-semibold text-ink focus:border-accent"
                  />
                </label>
              </div>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-secondary">Timezone</span>
                <select
                  value={form.timezone}
                  onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                  className="w-full cursor-pointer rounded-xl border border-line bg-soft px-4 py-3 text-sm font-semibold text-ink focus:border-accent"
                >
                  {timezoneOptions().map((tz) => (
                    <option key={tz} value={tz} className="text-ink">
                      {tz}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-secondary">
                  Meeting password (optional)
                </span>
                <input
                  type="text"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value, clearPassword: false })}
                  placeholder={form.code ? "Leave blank to keep the current password" : "4+ characters, or leave blank"}
                  className="w-full rounded-xl border border-line bg-soft px-4 py-3 text-sm font-semibold text-ink focus:border-accent"
                />
                {form.code && (
                  <label className="mt-2 flex items-center gap-2 text-xs text-muted">
                    <input
                      type="checkbox"
                      checked={form.clearPassword}
                      onChange={(e) => setForm({ ...form, clearPassword: e.target.checked, password: "" })}
                      className="h-4 w-4 accent-emerald-500"
                    />
                    Remove the password
                  </label>
                )}
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={form.requireHostFirst}
                  onChange={(e) => setForm({ ...form, requireHostFirst: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-500"
                />
                <span>
                  <span className="block text-xs font-semibold text-secondary">
                    Require the host to join first
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    Students wait in the waiting room until the teacher joins, then join automatically.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={form.preventDuplicates}
                  onChange={(e) => setForm({ ...form, preventDuplicates: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-500"
                />
                <span>
                  <span className="block text-xs font-semibold text-secondary">
                    Prevent duplicate sessions
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    The same account cannot join this meeting twice, from another tab or device.
                  </span>
                </span>
              </label>
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-secondary">Repeats</span>
                <div className="flex flex-wrap gap-2">
                  {(["none", "daily", "weekly", "monthly"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setForm({ ...form, recurrence: r })}
                      className={`rounded-full px-3.5 py-2 text-xs font-bold capitalize transition ${
                        form.recurrence === r
                          ? "bg-accent text-ink"
                          : "border border-line text-secondary hover:bg-soft"
                      }`}
                    >
                      {r === "none" ? "Does not repeat" : r}
                    </button>
                  ))}
                </div>
                {form.recurrence !== "none" && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-sm text-secondary">
                      Every
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={form.interval}
                        onChange={(e) => setForm({ ...form, interval: Number(e.target.value) || 1 })}
                        className="w-16 rounded-lg border border-line bg-soft px-2 py-1.5 text-sm font-semibold text-ink focus:border-accent"
                      />
                      {form.recurrence === "daily" ? "day(s)" : form.recurrence === "weekly" ? "week(s)" : "month(s)"}
                    </label>
                    <select
                      value={form.endMode}
                      onChange={(e) => setForm({ ...form, endMode: e.target.value as FormState["endMode"] })}
                      className="cursor-pointer rounded-lg border border-line bg-soft px-2 py-1.5 text-sm font-semibold text-ink focus:border-accent"
                    >
                      <option value="never" className="text-ink">Never ends</option>
                      <option value="count" className="text-ink">Ends after…</option>
                      <option value="until" className="text-ink">Ends on…</option>
                    </select>
                    {form.endMode === "count" && (
                      <label className="flex items-center gap-2 text-sm text-secondary">
                        <input
                          type="number"
                          min={1}
                          max={200}
                          value={form.count}
                          onChange={(e) => setForm({ ...form, count: Number(e.target.value) || 1 })}
                          className="w-16 rounded-lg border border-line bg-soft px-2 py-1.5 text-sm font-semibold text-ink focus:border-accent"
                        />
                        occurrences
                      </label>
                    )}
                    {form.endMode === "until" && (
                      <input
                        type="date"
                        value={form.until}
                        onChange={(e) => setForm({ ...form, until: e.target.value })}
                        className="rounded-lg border border-line bg-soft px-2 py-1.5 text-sm font-semibold text-ink focus:border-accent"
                      />
                    )}
                  </div>
                )}
              </div>
              <button
                type="submit"
                disabled={creating || updating}
                className="w-full rounded-full bg-accent px-6 py-3 font-display text-base font-bold text-ink transition hover:bg-accent-hover disabled:opacity-50"
              >
                {creating || updating ? "Saving…" : form.code ? "Save changes" : "Create meeting"}
              </button>
            </div>
          </form>
        )}

        <div className="mt-7 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <section aria-label="Class agenda">
            <div className="flex flex-wrap gap-2">
              {(["upcoming", "past"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  aria-pressed={tab === t}
                  className={`rounded-full px-4 py-2 text-sm font-bold capitalize transition ${
                    tab === t ? "bg-accent text-ink" : "border border-line text-secondary hover:bg-soft"
                  }`}
                >
                  {t === "upcoming" ? `Upcoming (${upcoming.length})` : `Past classes (${past.length})`}
                </button>
              ))}
              <button
                type="button"
                onClick={() => refetch()}
                className="ml-auto rounded-full border border-line px-4 py-2 text-sm font-semibold text-secondary transition hover:bg-soft"
              >
                Refresh
              </button>
              <a href="#schedule-calendar" className="workspace-nav lg:hidden">Calendar</a>
            </div>

            <div className="mt-4 space-y-3">
              {isLoading && <p className="py-8 text-center text-sm text-muted">Loading meetings…</p>}
              {error && (
                <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-danger">
                  Could not load meetings: {apiErrorMessage(error)}
                </p>
              )}
              {!isLoading && !error && shown.length === 0 && (
                <p className="rounded-2xl border border-line bg-surface px-4 py-8 text-center text-sm text-muted">
                  {tab === "upcoming" ? "No upcoming meetings." : "No past meetings yet."}
                  {isTeacher && tab === "upcoming" ? " Create one above." : ""}
                </p>
              )}
              {shown.map((row) => (
                <MeetingRowCard
                  key={`${row.meeting.code}-${row.index}`}
                  row={row}
                  isMine={row.meeting.ownerId === user?.id}
                  hasReminder={reminders.some((item) => item.id === reminderId(row))}
                  onReminder={() => { if (user) toggleReminder(user.id, row); }}
                  canViewAttendance={isTeacher}
                  isPast={tab === "past"}
                  onEdit={(m) => {
                    setFormError(null);
                    setForm(formFor(m));
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  onDuplicate={duplicate}
                  onCancel={cancel}
                />
              ))}
            </div>
          </section>
          <aside id="schedule-calendar" aria-label="Filter by date" className="ui-card p-4">
            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="rounded-full p-2 text-muted transition hover:bg-soft hover:text-ink"
                aria-label="Previous month"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <span className="text-sm font-bold">{monthName}</span>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="rounded-full p-2 text-muted transition hover:bg-soft hover:text-ink"
                aria-label="Next month"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-2 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-muted">
              {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                <div key={d} className="py-1">{d}</div>
              ))}
            </div>
            {weeks.map((week, wi) => (
              <div key={wi} className="grid grid-cols-7 gap-1">
                {week.map((cell) => {
                  const key = dayKey(cell.date);
                  const has = (byDay.get(key) ?? []).length > 0;
                  const selected = selectedDay === key;
                  const isToday = key === todayKey;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-label={new Intl.DateTimeFormat(undefined, { dateStyle: "full" }).format(cell.date)}
                      aria-current={isToday ? "date" : undefined}
                      aria-pressed={selected}
                      onClick={() => setSelectedDay(selected ? null : key)}
                      className={`flex h-10 flex-col items-center justify-center rounded-lg text-sm transition ${
                        selected
                          ? "bg-accent font-bold text-ink"
                          : cell.inMonth
                            ? "text-ink hover:bg-soft"
                            : "text-muted hover:bg-soft"
                      }`}
                    >
                      <span className={isToday && !selected ? "font-bold text-accent-text" : ""}>
                        {cell.date.getDate()}
                      </span>
                      <span className={`mt-0.5 h-1 w-1 rounded-full ${has ? "bg-sky-400" : "bg-transparent"}`} />
                    </button>
                  );
                })}
              </div>
            ))}
            {selectedDay && (
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                className="mt-2 text-xs font-semibold text-accent-text hover:underline"
              >
                Clear date filter
              </button>
            )}
                  </aside>
        </div>
      </div>
    </div>
  );
};

export default MeetingsPage;
