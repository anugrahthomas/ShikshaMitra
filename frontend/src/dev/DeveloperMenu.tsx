import { useEffect, useRef, useState, type FormEvent } from "react";
import { shallowEqual, useDispatch, useSelector } from "react-redux";
import { Link, useLocation, useNavigate } from "react-router";
import { Bug, X } from "lucide-react";
import { callActions } from "../call/engine.ts";
import { canModerateRole, REACTION_EMOJIS } from "../call/protocol.ts";
import { API_URL, apiErrorMessage, useLoginMutation } from "../store/authApi.ts";
import type { AppDispatch, RootState } from "../store/index.ts";
import { meetingsApi } from "../store/meetingsApi.ts";
import fixtures from "./fixtures.json";
import { isLocalDevOrigin } from "./local.ts";

const healthPaths = [
  ["Gateway", "/health"],
  ["Authentication", "/api/auth/health"],
  ["Email", "/api/email/health"],
  ["Meetings", "/api/meetings/health"],
  ["Media", "/api/media/health"],
] as const;

export default function DeveloperMenu() {
  if (!isLocalDevOrigin(window.location.origin) || !isLocalDevOrigin(API_URL)) return null;
  return <LocalDeveloperMenu />;
}

function LocalDeveloperMenu() {
  const dialog = useRef<HTMLDialogElement>(null);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();
  const [login, { isLoading: signingIn }] = useLoginMutation();
  const user = useSelector((state: RootState) => state.auth.user);
  const account = useSelector((state: RootState) => ({
    status: state.call.status,
    roomId: state.call.roomId,
    role: state.call.myRole,
    peers: state.call.peers.length,
    waiting: state.call.waitingToJoin,
  }), shallowEqual);
  const [email, setEmail] = useState(fixtures.accounts[0].email);
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [probing, setProbing] = useState(false);
  const [health, setHealth] = useState<{ name: string; result: string }[]>([]);
  const inRoom = pathname.startsWith("/room/");
  const inDemoRoom = inRoom && account.status === "connected"
    && fixtures.meetings.some((meeting) => meeting.code === account.roomId);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || !event.shiftKey || event.code !== "KeyD" || event.repeat) return;
      event.preventDefault();
      if (dialog.current?.open) dialog.current.close();
      else dialog.current?.showModal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    if (inRoom || signingIn) return;
    setNotice("");
    try {
      const result = await login({ email, password }).unwrap();
      if ("twoFactorRequired" in result) {
        setNotice("This account has two-factor authentication. Use the sign-in page to enter its code.");
        return;
      }
      dispatch(meetingsApi.util.resetApiState());
      dialog.current?.close();
      navigate(result.user.isAdmin ? "/admin/users" : "/meetings");
    } catch (error) {
      setNotice(apiErrorMessage(error));
    }
  };

  const checkHealth = async () => {
    setProbing(true);
    const results = await Promise.all(healthPaths.map(async ([name, path]) => {
      try {
        const response = await fetch(new URL(path, API_URL), {
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(4000),
        });
        return { name, result: response.ok ? "Reachable" : `HTTP ${response.status}` };
      } catch {
        return { name, result: "Unreachable" };
      }
    }));
    setHealth(results);
    setProbing(false);
  };

  const tryRoomAction = async (action: () => Promise<unknown>) => {
    try {
      const accepted = await action();
      setNotice(accepted === false ? "The room did not accept the sample action." : "Sample sent to the room.");
    } catch (error) {
      setNotice(apiErrorMessage(error));
    }
  };

  return (
    <>
      <button
        type="button"
        className="ui-button ui-button-secondary fixed right-3 top-20 z-40 min-h-9 shadow-md"
        aria-label="Developer quick menu"
        aria-keyshortcuts="Alt+Shift+D"
        title="Developer quick menu (Alt+Shift+D)"
        onClick={() => dialog.current?.showModal()}
      >
        <Bug size={17} aria-hidden="true" /> Dev
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="developer-menu-title"
        className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-panel border border-line bg-surface p-5 text-ink shadow-2xl backdrop:bg-black/60"
      >
        <div className="space-y-5">
          <header className="flex items-center justify-between gap-3">
            <h2 id="developer-menu-title" className="text-xl font-bold">Developer quick menu</h2>
            <button type="button" className="ui-button ui-button-secondary" aria-label="Close developer menu" onClick={() => dialog.current?.close()}>
              <X size={17} aria-hidden="true" />
            </button>
          </header>
          <form onSubmit={(event) => void signIn(event)} className="space-y-2">
            <label className="block text-sm font-semibold" htmlFor="dev-account">Demo account</label>
            <select id="dev-account" className="ui-field" value={email} onChange={(event) => setEmail(event.target.value)} disabled={inRoom || signingIn}>
              {fixtures.accounts.map((item) => <option key={item.key} value={item.email}>{item.label} · {item.name}</option>)}
            </select>
            <label className="block text-sm font-semibold" htmlFor="dev-password">Seed password</label>
            <input id="dev-password" className="ui-field" type="password" autoComplete="off" placeholder="From npm run seed:dev" required value={password} onChange={(event) => setPassword(event.target.value)} disabled={inRoom || signingIn} />
            <button type="submit" className="ui-button ui-button-primary" disabled={inRoom || signingIn}>
              {signingIn ? "Signing in…" : "Sign in as demo account"}
            </button>
            {inRoom && <p className="text-xs text-muted">Leave the call before switching accounts.</p>}
          </form>
          <section aria-labelledby="dev-shortcuts" className="space-y-2">
            <h3 id="dev-shortcuts" className="font-semibold">Shortcuts</h3>
            <div className="flex flex-wrap gap-2 text-sm">
              {[
                ["/dashboard", "Account and sessions"],
                ["/admin/users", "User management"],
                ["/meetings", "Class schedule"],
                ["/meetings?view=past", "Attendance and recordings"],
                ["/join", "Device preview"],
                ...fixtures.meetings.map((meeting) => [`/m/${meeting.code}`, meeting.label]),
              ].map(([path, label]) => (
                <Link key={path} to={path} className="ui-button ui-button-secondary" onClick={() => dialog.current?.close()}>{label}</Link>
              ))}
            </div>
            <p className="text-xs text-muted">Protected classroom password <code>{fixtures.roomPassword}</code></p>
          </section>
          {inDemoRoom && (
            <section aria-labelledby="dev-room-actions" className="space-y-2">
              <h3 id="dev-room-actions" className="font-semibold">Sample room actions</h3>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="ui-button ui-button-secondary" onClick={() => void tryRoomAction(() => callActions.sendChat("Demo message from the developer menu."))}>Send chat</button>
                <button type="button" className="ui-button ui-button-secondary" onClick={() => callActions.sendReaction(REACTION_EMOJIS[0])}>Send reaction</button>
                <button type="button" className="ui-button ui-button-secondary" onClick={() => void tryRoomAction(() =>
                  callActions.questions({ action: "ask", text: "Could you show one more example?" })
                )}>Ask demo question</button>
                {canModerateRole(account.role) && <button type="button" className="ui-button ui-button-secondary" onClick={() => void tryRoomAction(() =>
                  callActions.createPoll("How clear was the example?", ["Clear", "Please repeat"], false)
                )}>Create demo poll</button>}
              </div>
            </section>
          )}
          {notice && <p role="status" className="text-sm text-secondary">{notice}</p>}
          <section aria-labelledby="dev-diagnostics" className="space-y-2">
            <h3 id="dev-diagnostics" className="font-semibold">Diagnostics</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted">Route</dt><dd className="break-all">{pathname}</dd>
              <dt className="text-muted">Account</dt><dd>{user ? `${user.role}${user.isAdmin ? " · admin" : ""}` : "Signed out"}</dd>
              <dt className="text-muted">Call</dt><dd>{account.waiting ? "Waiting room" : account.status}{account.roomId ? ` · ${account.roomId} · ${account.peers} remote peers` : ""}</dd>
              {health.map(({ name, result }) => (
                <div key={name} className="contents"><dt className="text-muted">{name}</dt><dd>{result}</dd></div>
              ))}
            </dl>
            <button type="button" className="ui-button ui-button-secondary" disabled={probing} onClick={() => void checkHealth()}>
              {probing ? "Checking…" : "Check service health"}
            </button>
          </section>
        </div>
      </dialog>
    </>
  );
}
