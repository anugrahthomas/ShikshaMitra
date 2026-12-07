import { CLASSROOM_FORMAT_LABELS, usesPresenterStage } from "../call/classroomFormats.ts";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { useSelector } from "react-redux";
import { CalendarDays, Clock, Lock, Video } from "lucide-react";
import { apiErrorMessage, useGetMeetingQuery, useVerifyPasswordMutation, type Meeting } from "../store/meetingsApi.ts";
import { useGetMeQuery } from "../store/authApi.ts";
import type { RootState } from "../store/index.ts";
import EntryLayout from "../components/UI/EntryLayout.tsx";
import PrejoinDevices from "../components/UI/PrejoinDevices.tsx";
import { PRIVATE_ENTRY, type RoomEntryState } from "../call/joinRoom.ts";
import { formatRange, formatStart, zoneLabel } from "../meetings/dates.ts";

export default function MeetingLinkPage() {
  const { meetingId = "" } = useParams();
  const { currentData: data, isFetching, error, refetch } = useGetMeetingQuery(meetingId, { skip: !meetingId });

  return (
    <EntryLayout>
      {data?.meeting ? <ClassLobby key={meetingId} meeting={data.meeting} /> : (
        <div className="ui-card w-full max-w-md space-y-4 p-6">
          <h1 className="font-display text-2xl font-extrabold">{isFetching ? "Loading class…" : "Couldn’t open this invitation"}</h1>
          {error && <p role="alert" className="text-sm text-danger">{apiErrorMessage(error)}</p>}
          {!isFetching && (
            <div className="flex flex-wrap gap-2">
              <Link to="/join" className="ui-button ui-button-primary">Enter a different code</Link>
              <button type="button" onClick={() => void refetch()} className="ui-button ui-button-secondary">Try again</button>
            </div>
          )}
        </div>
      )}
    </EntryLayout>
  );
}

function ClassLobby({ meeting }: { meeting: Meeting }) {
  const user = useSelector((state: RootState) => state.auth.user);
  const { isFetching: checkingSession } = useGetMeQuery();
  const navigate = useNavigate();
  const location = useLocation();
  const entry = location.state as RoomEntryState | null;
  const [name, setName] = useState(entry?.name === "Guest" ? null : entry?.name ?? null);
  const [media, setMedia] = useState(entry?.media ?? PRIVATE_ENTRY);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [verifyPassword, { isLoading: verifying }] = useVerifyPasswordMutation();
  const [clock, setClock] = useState(Date.now);
  const start = new Date(meeting.startAt);
  const tooEarly = meeting.type === "scheduled" && clock < start.getTime();
  const cancelled = meeting.status === "cancelled";
  const format = meeting.format ?? "interactive";
  const joinsAsAudience = usesPresenterStage(format) && user?.id !== meeting.ownerId;

  useEffect(() => {
    if (!tooEarly) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [tooEarly]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || cancelled || tooEarly || verifying) return;
    setPasswordError("");
    try {
      const joinToken = meeting.hasPassword
        ? (await verifyPassword({ code: meeting.code, password }).unwrap()).joinToken
        : undefined;
      const state: RoomEntryState = {
        name: name?.trim() || user.name || "Guest",
        media: joinsAsAudience ? PRIVATE_ENTRY : { ...media, camOn: format !== "audio-only" && media.camOn },
        meetingId: meeting.code,
        meetingTitle: meeting.title,
        joinToken,
      };
      navigate(`/room/${encodeURIComponent(meeting.code)}`, { state });
    } catch (error) {
      setPasswordError(apiErrorMessage(error));
    }
  };

  return (
    <div className={`grid w-full items-start gap-5 ${cancelled ? "max-w-lg" : "max-w-5xl md:grid-cols-2"}`}>
      <section className="ui-card p-5 sm:p-8">
        <Link to="/join" className="text-sm font-semibold text-accent-text hover:underline">Join a different room</Link>
        <p className="mt-5 text-xs font-extrabold uppercase tracking-widest text-accent-text">{CLASSROOM_FORMAT_LABELS[meeting.format ?? "interactive"]} lobby</p>
        <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight">{meeting.title}</h1>
        {joinsAsAudience && <p className="mt-2 text-sm text-secondary">You’ll join as an audience member. A host can invite you to present.</p>}
        {format === "audio-only" && <p className="mt-2 text-sm text-secondary">This class uses audio. Your camera will stay off.</p>}
        {meeting.description && <p className="mt-2 text-sm text-secondary">{meeting.description}</p>}
        <div className="mt-4 space-y-2 text-sm text-muted">
          <p className="flex items-center gap-2"><CalendarDays size={16} className="shrink-0" aria-hidden="true" /> <time dateTime={meeting.startAt}>{formatStart(start)}{meeting.endAt ? ` · ${formatRange(start, new Date(meeting.endAt))}` : ""}</time></p>
          <p className="flex items-center gap-2"><Clock size={16} aria-hidden="true" /> {zoneLabel(meeting.timezone, start)} ({meeting.timezone})</p>
          <p>Hosted by {meeting.ownerName}</p>
          {meeting.recurrence && (
            <p className="text-info">Repeats {meeting.recurrence.freq}{meeting.recurrence.interval > 1 ? ` every ${meeting.recurrence.interval}` : ""}{meeting.recurrence.count ? ` · ${meeting.recurrence.count} times` : ""}</p>
          )}
        </div>
        {cancelled ? (
          <p role="status" className="mt-5 rounded-xl border border-line bg-soft px-4 py-3 text-sm text-danger">The host cancelled this class.</p>
        ) : !user ? (
          checkingSession
            ? <p role="status" className="mt-6 text-sm text-muted">Checking your session…</p>
            : <Link to={`/login?class=${encodeURIComponent(meeting.code)}`} state={{ name: name ?? "", media }} className="ui-button ui-button-primary mt-6 w-full">Sign in to join</Link>
        ) : (
          <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-4">
            <label className="block text-sm font-semibold">
              Display name
              <input value={name ?? user.name} onChange={(event) => setName(event.target.value)} maxLength={40} autoComplete="nickname" className="ui-field mt-1.5" />
            </label>
            {meeting.hasPassword && (
              <label className="block text-sm font-semibold">
                <span className="flex items-center gap-1.5"><Lock size={14} aria-hidden="true" /> Class password</span>
                <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="off" className="ui-field mt-1.5" />
              </label>
            )}
            {tooEarly && <p role="status" className="rounded-lg bg-soft p-3 text-sm text-muted">You can join when the class starts.</p>}
            {passwordError && <p role="alert" className="text-sm text-danger">{passwordError}</p>}
            <button type="submit" disabled={tooEarly || verifying || (meeting.hasPassword && !password.trim())} className="ui-button ui-button-primary w-full">
              <Video size={17} aria-hidden="true" /> {verifying ? "Checking password…" : "Join class"}
            </button>
          </form>
        )}
      </section>
      {!cancelled && <PrejoinDevices media={joinsAsAudience ? PRIVATE_ENTRY : media} onChange={setMedia} locked={verifying || joinsAsAudience} allowCamera={format !== "audio-only"} />}
    </div>
  );
}
