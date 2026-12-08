import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Video } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useSelector } from "react-redux";
import PrejoinDevices from "../components/UI/PrejoinDevices.tsx";
import { PRIVATE_ENTRY, parseJoinTarget, type RoomEntryState } from "../call/joinRoom.ts";
import { useLazyGetMeetingQuery } from "../store/meetingsApi.ts";
import type { RootState } from "../store/index.ts";

export default function JoinRoomPage() {
  const user = useSelector((state: RootState) => state.auth.user);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [input, setInput] = useState(params.get("code") ?? "");
  const [name, setName] = useState<string | null>(null);
  const [media, setMedia] = useState(PRIVATE_ENTRY);
  const [lookupMeeting, { isFetching }] = useLazyGetMeetingQuery();
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const busy = submitting || isFetching;
  const displayName = name ?? user?.name ?? "";
  const entry = (): RoomEntryState => ({ name: displayName.trim() || "Guest", media });
  const enter = (code: string) => navigate(`/room/${encodeURIComponent(code)}`, { state: entry() });

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError("");
    const target = parseJoinTarget(input, window.location.origin);
    if (!target) {
      setError("Enter a room code or a ShikshaMitra invitation link from this site.");
      return;
    }
    if (target.kind === "room") {
      enter(target.code);
      return;
    }

    if (target.kind === "lookup") {
      setSubmitting(true);
      try {
        await lookupMeeting(target.code).unwrap();
      } catch (failure) {
        if (failure && typeof failure === "object" && "status" in failure && failure.status === 404) {
          enter(target.code);
          return;
        }
        setError("We couldn’t check that room code. Try again or open the invitation link you received.");
        return;
      } finally {
        setSubmitting(false);
      }
    }
    navigate(`/m/${encodeURIComponent(target.code)}`, { state: entry() });
  };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-12">
      <Link to="/" className="mb-4 inline-flex items-center gap-2 rounded-lg text-sm font-semibold text-accent-text hover:underline"><ArrowLeft size={16} aria-hidden="true" /> Home</Link>
      <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">Join a room</h1>
      <p className="mt-2 text-muted">Enter a room code or invitation link. You can check your devices before joining.</p>

      <div className="mt-6 grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <form onSubmit={(event) => void submit(event)} className="ui-card space-y-4 p-5 sm:p-7">
          <label className="block text-sm font-semibold">
            Room code or invitation link
            <input className="ui-field mt-1.5" value={input} readOnly={busy} onChange={(event) => { setInput(event.target.value); setError(""); }} maxLength={512} required spellCheck={false} autoCapitalize="off" autoComplete="off" placeholder="ABC123 or a link from your teacher" aria-invalid={!!error} aria-describedby={error ? "room-code-error" : undefined} />
          </label>
          {error && <p id="room-code-error" role="alert" className="text-sm text-danger">{error}</p>}
          <label className="block text-sm font-semibold">
            Display name <span className="font-normal text-muted">(optional)</span>
            <input className="ui-field mt-1.5" value={displayName} readOnly={busy} onChange={(event) => setName(event.target.value)} maxLength={40} autoComplete="nickname" placeholder={user?.name ?? "Guest"} />
          </label>
          <button type="submit" disabled={!input.trim() || busy} className="ui-button ui-button-primary w-full">
            {busy ? "Checking room…" : "Continue"} <ArrowRight size={16} aria-hidden="true" />
          </button>
          <div className="border-t border-line pt-4">
            <button
              type="button"
              disabled={busy}
              onClick={() => enter(Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => (byte % 36).toString(36)).join("").toUpperCase())}
              className="ui-button ui-button-secondary w-full"
            >
              <Video size={16} aria-hidden="true" /> Start an instant room
            </button>
          </div>
        </form>
        <PrejoinDevices media={media} onChange={setMedia} locked={busy} />
      </div>
    </div>
  );
}
