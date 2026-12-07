import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useSelector } from "react-redux";
import { CalendarDays, Clock, Link2, Lock, Video } from "lucide-react";
import {
  apiErrorMessage,
  useGetMeetingQuery,
  useVerifyPasswordMutation,
} from "../store/meetingsApi.ts";
import type { RootState } from "../store/index.ts";
import { formatRange, formatStart, zoneLabel } from "../meetings/dates.ts";

/**
 * The shareable meeting link: /m/<code>. Shows the meeting, asks for the
 * password when one is set, then sends the user into the room with the
 * meetingId so the media-service can make the owner host.
 */
const MeetingLinkPage = () => {
  const { meetingId = "" } = useParams<{ meetingId: string }>();
  const navigate = useNavigate();
  const user = useSelector((s: RootState) => s.auth.user);
  const [name, setName] = useState(user?.name ?? "");
  const [nameEdited, setNameEdited] = useState(false);
  const [password, setPassword] = useState("");

  // The user may load after mount (getMe refetch): fill the name then,
  // but never overwrite something the user has typed.
  useEffect(() => {
    if (user?.name && !nameEdited && !name) setName(user.name);
  }, [user, nameEdited, name]);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  // The join token from verify-password: in component state only, never
  // localStorage — it proves the password was entered, and the
  // media-service demands it at join-room for password meetings.
  const [joinToken, setJoinToken] = useState<string | undefined>(undefined);

  const { data, isLoading, error } = useGetMeetingQuery(meetingId, { skip: !meetingId });
  const [verifyPassword, { isLoading: verifying }] = useVerifyPasswordMutation();

  const meeting = data?.meeting;
  const needsPassword = !!meeting?.hasPassword && !verified;
  const cancelled = meeting?.status === "cancelled";

  const join = () => {
    if (!meeting) return;
    const cleanName = name.trim() || user?.name || "Guest";
    navigate(`/room/${encodeURIComponent(meeting.code)}`, {
      state: { name: cleanName, meetingId: meeting.code, joinToken },
    });
  };

  const submitPassword = async () => {
    if (!meeting) return;
    setPasswordError(null);
    try {
      const result = await verifyPassword({ code: meeting.code, password }).unwrap();
      setJoinToken(result.joinToken);
      setVerified(true);
    } catch (err) {
      setPasswordError(apiErrorMessage(err));
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-black px-4 py-8 text-white">
      <div className="w-full max-w-lg rounded-3xl border border-white/10 bg-zinc-900/70 p-6 sm:p-8">
        {isLoading && <p className="py-8 text-center text-sm text-zinc-500">Loading meeting…</p>}
        {error && (
          <div className="py-4 text-center">
            <p className="text-lg font-bold">Meeting not found</p>
            <p className="mt-1 text-sm text-zinc-400">
              {apiErrorMessage(error)} Check the link and try again.
            </p>
            <button
              type="button"
              onClick={() => navigate("/")}
              className="mt-4 rounded-full border border-white/15 px-5 py-2.5 text-sm font-bold transition hover:bg-white/5"
            >
              Back to home
            </button>
          </div>
        )}
        {meeting && (
          <>
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
              <Link2 className="h-4 w-4" /> Live Classroom meeting
            </div>
            <h1 className="mt-3 font-display text-3xl font-bold">{meeting.title}</h1>
            {meeting.description && <p className="mt-2 text-sm text-zinc-300">{meeting.description}</p>}
            <div className="mt-4 space-y-2 text-sm text-zinc-400">
              <p className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4" />
                {formatStart(new Date(meeting.startAt))}
                {meeting.endAt ? ` · ${formatRange(new Date(meeting.startAt), new Date(meeting.endAt))}` : ""}
              </p>
              <p className="flex items-center gap-2">
                <Clock className="h-4 w-4" />
                {zoneLabel(meeting.timezone, new Date(meeting.startAt))} ({meeting.timezone})
              </p>
              <p>Hosted by {meeting.ownerName}</p>
              {meeting.recurrence && (
                <p className="text-sky-300">
                  Repeats {meeting.recurrence.freq}
                  {meeting.recurrence.interval > 1 ? ` every ${meeting.recurrence.interval}` : ""}
                  {meeting.recurrence.count ? ` · ${meeting.recurrence.count} times` : ""}
                </p>
              )}
            </div>
            {cancelled ? (
              <p className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                This meeting was cancelled by the host.
              </p>
            ) : (
              <div className="mt-6 space-y-3">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-zinc-300">Your name</span>
                  <input
                    value={name}
                    onChange={(e) => {
                      setNameEdited(true);
                      setName(e.target.value);
                    }}
                    placeholder="Guest" 
                    className="w-full rounded-xl border border-white/10 bg-zinc-800 px-4 py-3 text-sm font-semibold text-white outline-none focus:border-emerald-500"
                  />
                </label>
                {needsPassword && (
                  <>
                    <label className="block">
                      <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
                        <Lock className="h-3.5 w-3.5" /> Meeting password
                      </span>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void submitPassword();
                        }}
                        placeholder="Enter the meeting password"
                        className="w-full rounded-xl border border-white/10 bg-zinc-800 px-4 py-3 text-sm font-semibold text-white outline-none focus:border-emerald-500"
                      />
                    </label>
                    {passwordError && <p className="text-sm text-red-400">{passwordError}</p>}
                    <button
                      type="button"
                      onClick={() => void submitPassword()}
                      disabled={verifying || password.trim() === ""}
                      className="w-full rounded-full bg-emerald-600 px-6 py-3 font-display text-base font-bold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {verifying ? "Checking…" : "Unlock meeting"}
                    </button>
                  </>
                )}
                {!needsPassword && (
                  <button
                    type="button"
                    onClick={join}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-6 py-3.5 font-display text-lg font-bold text-white shadow-lg shadow-emerald-600/30 transition hover:bg-emerald-500"
                  >
                    <Video className="h-5 w-5" /> Join meeting
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default MeetingLinkPage;
