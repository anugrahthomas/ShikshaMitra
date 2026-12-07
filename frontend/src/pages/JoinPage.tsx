import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useDispatch, useSelector } from "react-redux";
import { Dices, LogOut, PhoneCall, Video, Zap } from "lucide-react";
import { motion } from "motion/react";
import { API_URL, useLogoutMutation } from "../store/authApi.ts";
import { apiErrorMessage, useCreateMeetingMutation } from "../store/meetingsApi.ts";
import type { AppDispatch, RootState } from "../store/index.ts";
import { loggedOut } from "../store/authSlice.ts";

function randomRoom(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export default function JoinPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();
  const user = useSelector((s: RootState) => s.auth.user);
  const [name, setName] = useState("");
  const [roomId, setRoomId] = useState(randomRoom());
  const [logout] = useLogoutMutation();
  const [createMeeting, { isLoading: creatingInstant }] = useCreateMeetingMutation();
  const [instantError, setInstantError] = useState<string | null>(null);

  const join = () => {
    const cleanName = name.trim() || user?.name || "Guest";
    const cleanRoom = roomId.trim().toUpperCase() || randomRoom();
    navigate(`/room/${encodeURIComponent(cleanRoom)}`, { state: { name: cleanName } });
  };

  // Teachers: create a proper instant meeting (shareable link, host is you)
  // instead of an ad-hoc room code.
  const startInstantMeeting = async () => {
    if (!user) return;
    setInstantError(null);
    try {
      const result = await createMeeting({
        type: "instant",
        title: `${user.name}'s meeting`,
      }).unwrap();
      navigate(`/m/${result.meeting.code}`);
    } catch (err) {
      setInstantError(apiErrorMessage(err));
    }
  };

  const handleLogout = async () => {
    try {
      await logout().unwrap();
    } catch {
      /* still clear local state below */
    }
    dispatch(loggedOut());
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-zinc-950 px-4">
      <header className="absolute inset-x-0 top-0 flex items-center justify-between p-4 sm:p-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-600 shadow-lg shadow-emerald-600/30">
            <Video className="h-5 w-5 text-white" />
          </span>
          <span className="font-display text-lg font-bold text-white">Calls</span>
        </div>
        {user ? (
          <div className="flex items-center gap-2">
            <Link
              to="/dashboard"
              title="Account settings"
              className="flex items-center gap-2 rounded-full border border-white/10 bg-white/10 py-1.5 pl-1.5 pr-3 backdrop-blur-xl transition hover:bg-white/15"
            >
              {user.avatarUrl ? (
                <img
                  src={`${API_URL}${user.avatarUrl}`}
                  alt=""
                  className="h-8 w-8 rounded-full object-cover"
                />
              ) : (
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
                  {initials(user.name)}
                </span>
              )}
              <span className="max-w-32 truncate text-sm font-semibold text-white">
                {user.name}
              </span>
            </Link>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Log out"
              aria-label="Log out"
              className="rounded-full border border-white/10 bg-white/10 p-2.5 text-zinc-400 backdrop-blur-xl transition hover:bg-white/20 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Link
              to="/login"
              className="rounded-full border border-white/10 bg-white/10 px-5 py-2 text-sm font-semibold text-white backdrop-blur-xl transition hover:bg-white/20"
            >
              Log in
            </Link>
            <Link
              to="/signup"
              className="rounded-full bg-white px-5 py-2 text-sm font-bold text-zinc-950 transition hover:bg-zinc-200"
            >
              Sign up
            </Link>
          </div>
        )}
      </header>

      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3 }}
        className="w-full max-w-md"
      >
        {user && !user.emailVerified && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm backdrop-blur-xl">
            <span className="text-amber-200">Verify your email to secure your account.</span>
            <Link
              to={`/verify-email?email=${encodeURIComponent(user.email)}`}
              className="shrink-0 font-semibold text-amber-100 hover:underline"
            >
              Verify
            </Link>
          </div>
        )}

        <div className="mb-8 text-center">
          <h1 className="font-display text-4xl font-bold text-white">Multi-party Call</h1>
          <p className="mt-2 text-zinc-400">Start or join a video room. Share the room code.</p>
        </div>

        <div className="rounded-3xl border border-white/10 bg-white/10 p-6 shadow-2xl backdrop-blur-xl">
          <label className="mb-4 block">
            <span className="mb-1.5 block text-xs font-semibold text-zinc-300">Your name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && join()}
              placeholder={user?.name ?? "e.g. Anugrah"}
              maxLength={40}
              className="w-full rounded-full border border-white/10 bg-black/40 px-5 py-3 text-sm text-white placeholder:text-zinc-500 transition focus:border-white/30 focus:outline-none"
            />
          </label>
          <label className="mb-6 block">
            <span className="mb-1.5 block text-xs font-semibold text-zinc-300">Room code</span>
            <div className="flex gap-2">
              <input
                value={roomId}
                onChange={(e) => setRoomId(e.target.value.toUpperCase())}
                onKeyDown={(e) => e.key === "Enter" && join()}
                placeholder="ABC123"
                maxLength={16}
                className="flex-1 rounded-full border border-white/10 bg-black/40 px-5 py-3 font-mono text-sm tracking-widest text-white placeholder:text-zinc-500 transition focus:border-white/30 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setRoomId(randomRoom())}
                title="Random room code"
                className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/10 text-zinc-300 transition hover:bg-white/20"
              >
                <Dices className="h-5 w-5" />
              </button>
            </div>
          </label>
          <button
            type="button"
            onClick={join}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-6 py-3.5 font-display text-lg font-bold text-white shadow-lg shadow-emerald-600/30 transition hover:bg-emerald-500"
          >
            <PhoneCall className="h-5 w-5" /> Join call
          </button>
          {user && (
            <div className="mt-4 flex items-center justify-center gap-4 text-sm">
              <Link to="/meetings" className="font-semibold text-emerald-400 hover:underline">
                Meetings & schedule
              </Link>
              {user.role === "teacher" && (
                <button
                  type="button"
                  onClick={() => void startInstantMeeting()}
                  disabled={creatingInstant}
                  className="inline-flex items-center gap-1.5 font-semibold text-zinc-300 transition hover:text-white disabled:opacity-50"
                >
                  <Zap className="h-4 w-4" />
                  {creatingInstant ? "Creating…" : "New instant meeting"}
                </button>
              )}
            </div>
          )}
          {instantError && (
            <p className="mt-3 text-center text-sm text-red-400">{instantError}</p>
          )}
        </div>

        <p className="mt-6 text-center text-xs text-zinc-500">
          Camera & microphone permission is requested on join. Works best in Chrome or Edge.
        </p>
      </motion.div>
    </div>
  );
}
