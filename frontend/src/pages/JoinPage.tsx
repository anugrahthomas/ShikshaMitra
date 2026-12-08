import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useSelector } from "react-redux";
import { ArrowRight, CalendarDays, Clock, Plus, Video } from "lucide-react";
import { apiErrorMessage, useCreateMeetingMutation, useGetMeetingsQuery } from "../store/meetingsApi.ts";
import { flattenOccurrences, formatStart, isUpcomingClass } from "../meetings/dates.ts";
import type { RootState } from "../store/index.ts";
import type { User } from "../store/authApi.ts";
import PublicHome from "./PublicHome.tsx";

export default function JoinPage() {
  const user = useSelector((state: RootState) => state.auth.user);
  return user ? <ClassroomHome user={user} /> : <PublicHome />;
}

function ClassroomHome({ user }: { user: User }) {
  const navigate = useNavigate();
  const isTeacher = user.role === "teacher";
  const [now, setNow] = useState(() => Date.now());
  const [instantError, setInstantError] = useState<string | null>(null);
  const [createMeeting, { isLoading: starting }] = useCreateMeetingMutation();
  const [range] = useState(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return {
      from: today.toISOString(),
      to: new Date(today.getTime() + 30 * 86_400_000).toISOString(),
    };
  });
  const { data, isLoading, isError } = useGetMeetingsQuery(range);
  const upcoming = useMemo(
    () => flattenOccurrences(data?.meetings ?? []).filter((row) => isUpcomingClass(row, now)),
    [data, now],
  );
  const [nextClass, ...laterClasses] = upcoming;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const startInstant = async () => {
    setInstantError(null);
    try {
      const { meeting } = await createMeeting({ type: "instant", title: `${user.name}'s class` }).unwrap();
      navigate(`/m/${meeting.code}`);
    } catch (error) {
      setInstantError(apiErrorMessage(error));
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-8 sm:py-12">
      {!user.emailVerified && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-warning">
          <span>Verify your email to secure your account.</span>
          <Link className="font-bold underline underline-offset-2" to={`/verify-email?email=${encodeURIComponent(user.email)}`}>Verify email</Link>
        </div>
      )}

      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
            Welcome, {user.name.trim().split(/\s+/)[0]}
          </h1>
          <p className="mt-2 text-sm font-medium text-muted sm:text-base">Your classes and schedule in one place.</p>
        </div>
        {isTeacher && (
          <div className="flex flex-wrap gap-2">
            <Link to="/meetings?new=1" className="ui-button ui-button-secondary"><CalendarDays size={17} aria-hidden="true" /> Schedule class</Link>
            <button type="button" onClick={() => void startInstant()} disabled={starting} className="ui-button ui-button-primary">
              <Plus size={17} aria-hidden="true" /> {starting ? "Starting…" : "Start instant class"}
            </button>
          </div>
        )}
      </div>
      {instantError && <p role="alert" className="mb-4 text-sm text-danger">{instantError}</p>}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(19rem,22rem)]">
        <div className="space-y-5">
          <section aria-labelledby="next-class-title" className="class-feature relative isolate overflow-hidden rounded-panel border border-line px-6 py-8 sm:px-9 sm:py-11">
            <div className="relative z-10 max-w-xl">
              <span className="mb-6 grid size-12 place-items-center rounded-xl border border-[#a5c9bb] bg-white/60 text-accent-text">
                <Video size={23} aria-hidden="true" />
              </span>
              <p className="mb-2 text-xs font-extrabold tracking-widest text-accent-text uppercase">Next class</p>
              <h2 id="next-class-title" className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
                {isLoading ? "Loading schedule…" : isError ? "Schedule unavailable" : nextClass?.meeting.title ?? "No upcoming classes"}
              </h2>
              {nextClass ? (
                <p className="mt-3 flex flex-wrap items-center gap-2 text-sm font-medium text-secondary">
                  <Clock size={16} aria-hidden="true" />
                  <time dateTime={nextClass.startAt.toISOString()}>{formatStart(nextClass.startAt)}</time>
                  <span>· {nextClass.meeting.ownerName}</span>
                </p>
              ) : (
                <p className="mt-3 max-w-sm text-sm leading-relaxed text-secondary sm:text-base">
                  {isError ? "Open the schedule to try again." : isTeacher ? "Schedule a class or start one when you’re ready." : "You can still join a room with a code."}
                </p>
              )}
              {nextClass ? (
                <Link className="ui-button ui-button-primary mt-6" to={`/m/${nextClass.meeting.code}`}>
                  {isTeacher && user.id === nextClass.meeting.ownerId ? "Start class" : "Join class"} <ArrowRight size={16} aria-hidden="true" />
                </Link>
              ) : (
                <Link className="ui-button ui-button-secondary mt-6" to="/meetings">View schedule <ArrowRight size={16} aria-hidden="true" /></Link>
              )}
            </div>
          </section>

          {laterClasses.length > 0 && (
            <section aria-labelledby="coming-up-title" className="ui-card p-5 sm:p-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 id="coming-up-title" className="font-display text-xl font-extrabold">Coming up</h2>
                <Link className="text-sm font-bold text-accent-text hover:underline" to="/meetings">Full schedule</Link>
              </div>
              <ul className="divide-y divide-line">
                {laterClasses.slice(0, 3).map(({ meeting, startAt, index }) => (
                  <li key={`${meeting.code}-${index}`}>
                    <Link to={`/m/${meeting.code}`} className="flex items-center gap-3 rounded-lg py-3 hover:bg-soft">
                      <CalendarDays size={19} className="shrink-0 text-accent-text" aria-hidden="true" />
                      <span className="flex-1 text-sm font-bold">{meeting.title}</span>
                      <time dateTime={startAt.toISOString()} className="text-right text-xs text-muted">{formatStart(startAt)}</time>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <section className="ui-card p-5 sm:p-7">
          <h2 className="font-display text-xl font-extrabold">Have a room code?</h2>
          <p className="mt-2 text-sm text-muted">Use a code or invitation link, and check your devices before joining.</p>
          <Link to="/join" className="ui-button ui-button-primary mt-5"><Video size={17} aria-hidden="true" /> Join a room</Link>
        </section>
      </div>
    </div>
  );
}
