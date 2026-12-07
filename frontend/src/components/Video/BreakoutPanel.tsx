import { useEffect, useState } from "react";
import { Split, X } from "lucide-react";
import {
  BREAKOUT_MAX_COUNT,
  BREAKOUT_MIN_COUNT,
  type BreakoutSession,
} from "../../call/protocol.ts";
import {
  formatBreakoutRemaining,
  parseBreakoutDurationMinutes,
} from "../../call/breakouts.ts";
import type { PeerState } from "../../store/callSlice.ts";

/**
 * Breakout rooms (Module 6), host only. Before a session: pick how
 * many rooms (1-8), an optional time limit (1-180 minutes, blank =
 * no limit), then either auto-split everyone evenly or assign peers
 * by hand — a peer left on "Stay in main room" is not moved.
 * While a session runs: the roster per room (this is how the host
 * sees where everyone is — moved peers left the main room's peer
 * list), rename rooms, visit a room (the host moves in as a visitor,
 * role unchanged), move peers between rooms, in from the main room,
 * or back to the main room one at a time, change or clear the time
 * limit, broadcast a message to all breakouts, and recall everyone
 * to the main room — or close all rooms to end the session at once.
 */
export default function BreakoutPanel({
  session,
  peers,
  mySocketId,
  visitingBreakout,
  myBreakoutIndex,
  onCreate,
  onMove,
  onMoveToMain,
  onBroadcast,
  onRecall,
  onCloseAll,
  onRename,
  onSetDuration,
  onVisit,
  onReturnToMain,
  onClose,
}: {
  session: BreakoutSession | null;
  /** peers currently in the main room (moved peers are not in this list) */
  peers: PeerState[];
  mySocketId: string;
  /** true while the host is visiting a breakout room */
  visitingBreakout: boolean;
  /** this client's own breakout room index, or null in the main room */
  myBreakoutIndex: number | null;
  onCreate: (
    count: number,
    assignments?: Record<string, number>,
    durationMinutes?: number,
  ) => Promise<void>;
  onMove: (socketId: string, breakoutIndex: number) => Promise<void>;
  onMoveToMain: (socketId: string) => Promise<void>;
  onBroadcast: (text: string) => Promise<void>;
  onRecall: () => Promise<void>;
  onCloseAll: () => Promise<void>;
  onRename: (breakoutIndex: number, name: string) => Promise<void>;
  onSetDuration: (minutes: number) => Promise<void>;
  onVisit: (breakoutIndex: number) => Promise<void>;
  onReturnToMain: () => Promise<void>;
  onClose: () => void;
}) {
  const [count, setCount] = useState(2);
  // Time limit for the new session, minutes: "" means no limit.
  const [durationText, setDurationText] = useState("");
  // Per-peer room pick before creation: "" means stay in the main room.
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [broadcastText, setBroadcastText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Room being renamed (index), and the draft name while editing.
  const [renamingIndex, setRenamingIndex] = useState<number | null>(null);
  const [renameText, setRenameText] = useState("");
  // New time limit for the running session, minutes.
  const [durationEditText, setDurationEditText] = useState("");

  // Countdown tick: re-render once a second while the session has a
  // time limit, so the remaining time counts down; cleaned up when
  // the limit clears, the session ends, or the panel unmounts.
  const [now, setNow] = useState(() => Date.now());
  const endsAt = session === null ? null : session.endsAt;
  useEffect(() => {
    if (endsAt === null) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [endsAt]);
  const remaining = session === null ? null : formatBreakoutRemaining(session.endsAt, now);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "that did not work");
    } finally {
      setBusy(false);
    }
  };

  const others = peers
    .filter((p) => p.socketId !== mySocketId)
    .sort((a, b) => a.name.localeCompare(b.name));

  const createDurationMinutes = (): number | undefined | null => {
    const trimmed = durationText.trim();
    if (trimmed === "") return undefined;
    return parseBreakoutDurationMinutes(durationText);
  };

  const create = (withAssignments: boolean) => {
    const minutes = createDurationMinutes();
    if (minutes === null) {
      setError("Time limit must be 1 to 180 minutes, or blank for no limit");
      return;
    }
    if (withAssignments) {
      const assignments: Record<string, number> = {};
      for (const [socketId, pick] of Object.entries(picks)) {
        if (pick !== "") assignments[socketId] = Number(pick);
      }
      void run(() => onCreate(count, assignments, minutes));
    } else {
      void run(() => onCreate(count, undefined, minutes));
    }
  };

  const applyDuration = () => {
    const minutes = parseBreakoutDurationMinutes(durationEditText);
    if (durationEditText.trim() === "" || minutes === null) {
      setError("Enter a time limit of 1 to 180 minutes");
      return;
    }
    void run(() => onSetDuration(minutes));
  };

  // Peers in the main room who are in no breakout room of the session.
  const inSession = new Set<string>();
  for (const room of session?.rooms ?? []) {
    for (const m of room.members) inSession.add(m.socketId);
  }
  const stillMain = others.filter((p) => !inSession.has(p.socketId));

  const visitingRoomName =
    visitingBreakout && myBreakoutIndex !== null
      ? (session?.rooms[myBreakoutIndex]?.name ?? "a breakout room")
      : null;

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col overflow-hidden rounded-3xl border border-white/10 bg-zinc-950/70 shadow-2xl backdrop-blur-xl">
      <header className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white">
          <Split className="h-4 w-4" /> Breakout rooms
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close breakout rooms"
          className="rounded-full p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {error && <p className="px-4 pt-2 text-xs text-red-400">{error}</p>}

      <div className="slim-scroll flex-1 space-y-4 overflow-y-auto px-4 py-3">
        {!session && (
          <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-3">
            <h3 className="text-sm font-bold text-white">New breakout session</h3>
            <div className="flex items-center gap-3">
              <span className="text-sm text-zinc-400">Rooms</span>
              <button
                type="button"
                disabled={busy || count <= BREAKOUT_MIN_COUNT}
                onClick={() => setCount(count - 1)}
                aria-label="Fewer rooms"
                className="rounded-lg bg-zinc-800 px-3 py-1.5 text-sm font-bold text-white transition hover:bg-zinc-700 disabled:opacity-40"
              >
                -
              </button>
              <span className="w-6 text-center text-sm font-bold text-white">{count}</span>
              <button
                type="button"
                disabled={busy || count >= BREAKOUT_MAX_COUNT}
                onClick={() => setCount(count + 1)}
                aria-label="More rooms"
                className="rounded-lg bg-zinc-800 px-3 py-1.5 text-sm font-bold text-white transition hover:bg-zinc-700 disabled:opacity-40"
              >
                +
              </button>
              <span className="text-xs text-zinc-500">1 to 8</span>
            </div>
            <label className="block space-y-1">
              <span className="text-sm text-zinc-400">Time limit (minutes, optional)</span>
              <input
                type="number"
                min={1}
                max={180}
                value={durationText}
                disabled={busy}
                onChange={(e) => setDurationText(e.target.value)}
                placeholder="No limit"
                className="w-full rounded-xl border border-white/10 bg-zinc-800 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <p className="text-xs text-zinc-500">
              Blank means no time limit. With a limit, everyone returns to the main room when the time is up.
            </p>
            {others.length === 0 ? (
              <p className="text-sm text-zinc-400">
                Nobody else is here yet — rooms will open empty and people can be moved in as they join.
              </p>
            ) : (
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wide text-zinc-400">
                  Assign (optional)
                </p>
                {others.map((p) => (
                  <div key={p.socketId} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
                      {p.name}
                    </span>
                    <select
                      value={picks[p.socketId] ?? ""}
                      disabled={busy}
                      onChange={(e) =>
                        setPicks({ ...picks, [p.socketId]: e.target.value })
                      }
                      title={"Assign " + p.name + " to a breakout room"}
                      className="cursor-pointer rounded-lg border border-white/10 bg-zinc-800 px-2 py-1.5 text-xs font-semibold text-white outline-none"
                    >
                      <option value="" className="text-zinc-900">
                        Stay in main room
                      </option>
                      {Array.from({ length: count }, (_, i) => (
                        <option key={i} value={String(i)} className="text-zinc-900">
                          {"Breakout " + (i + 1)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
                <p className="text-xs text-zinc-500">
                  Anyone left on "Stay in main room" is not moved. You stay in the main room.
                </p>
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => create(false)}
                className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:opacity-40"
              >
                Auto-split
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => create(true)}
                className="flex-1 rounded-xl bg-zinc-800 px-3 py-2 text-xs font-bold text-white transition hover:bg-zinc-700 disabled:opacity-40"
              >
                Create with assignments
              </button>
            </div>
          </div>
        )}

        {session && (
          <div className="space-y-3">
            {visitingRoomName !== null && (
              <div className="space-y-2 rounded-2xl border border-sky-500/30 bg-sky-500/10 p-3">
                <p className="text-sm font-bold text-sky-200">
                  {"You are visiting " + visitingRoomName}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(onReturnToMain)}
                  className="w-full rounded-xl bg-sky-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-sky-500 disabled:opacity-40"
                >
                  Return to main room
                </button>
              </div>
            )}

            <div className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-3">
              <h3 className="text-sm font-bold text-white">Time limit</h3>
              <p className="text-sm text-zinc-300">
                {remaining === null
                  ? "No time limit — rooms stay open until you recall everyone, close all rooms, or end the meeting."
                  : "Time remaining: " + remaining}
              </p>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={durationEditText}
                  disabled={busy}
                  onChange={(e) => setDurationEditText(e.target.value)}
                  placeholder="Minutes (1-180)"
                  aria-label="New time limit in minutes"
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-zinc-800 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={applyDuration}
                  className="shrink-0 rounded-xl bg-zinc-800 px-3 py-2 text-xs font-bold text-white transition hover:bg-zinc-700 disabled:opacity-40"
                >
                  Set
                </button>
                <button
                  type="button"
                  disabled={busy || session.endsAt === null}
                  onClick={() => void run(() => onSetDuration(0))}
                  title="Clear the time limit"
                  className="shrink-0 rounded-xl bg-zinc-800 px-3 py-2 text-xs font-bold text-white transition hover:bg-zinc-700 disabled:opacity-40"
                >
                  Clear
                </button>
              </div>
            </div>

            {session.rooms.map((room) => (
              <div key={room.index} className="rounded-2xl border border-white/10 bg-white/5 p-3">
                {renamingIndex === room.index ? (
                  <div className="flex items-center gap-2">
                    <input
                      value={renameText}
                      disabled={busy}
                      onChange={(e) => setRenameText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          void run(async () => {
                            await onRename(room.index, renameText);
                            setRenamingIndex(null);
                          });
                        } else if (e.key === "Escape") {
                          setRenamingIndex(null);
                        }
                      }}
                      maxLength={40}
                      aria-label="Room name"
                      autoFocus
                      className="min-w-0 flex-1 rounded-xl border border-white/10 bg-zinc-800 px-3 py-1.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await onRename(room.index, renameText);
                          setRenamingIndex(null);
                        })
                      }
                      className="shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:opacity-40"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setRenamingIndex(null)}
                      className="shrink-0 rounded-lg bg-zinc-800 px-2.5 py-1.5 text-xs font-bold text-white transition hover:bg-zinc-700 disabled:opacity-40"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <h3 className="min-w-0 flex-1 truncate text-sm font-bold text-white">
                      {room.name} · {room.members.length}
                    </h3>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setRenamingIndex(room.index);
                        setRenameText(room.name);
                      }}
                      title={"Rename " + room.name}
                      className="shrink-0 rounded-lg bg-zinc-800 px-2 py-1 text-xs font-semibold text-zinc-300 transition hover:bg-zinc-700 hover:text-white disabled:opacity-40"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      disabled={busy || (visitingBreakout && myBreakoutIndex === room.index)}
                      onClick={() => void run(() => onVisit(room.index))}
                      title={"Visit " + room.name}
                      className="shrink-0 rounded-lg bg-zinc-800 px-2 py-1 text-xs font-semibold text-zinc-300 transition hover:bg-zinc-700 hover:text-white disabled:opacity-40"
                    >
                      {visitingBreakout && myBreakoutIndex === room.index ? "Visiting" : "Visit"}
                    </button>
                  </div>
                )}
                {room.members.length === 0 ? (
                  <p className="mt-1 text-xs text-zinc-500">Empty</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {room.members.map((m) => (
                      <div key={m.socketId} className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
                          {m.name}
                        </span>
                        <select
                          value={String(room.index)}
                          disabled={busy}
                          onChange={(e) => {
                            const value = e.target.value;
                            if (value === "main") {
                              void run(() => onMoveToMain(m.socketId));
                            } else if (Number(value) !== room.index) {
                              void run(() => onMove(m.socketId, Number(value)));
                            }
                          }}
                          title={"Move " + m.name + " to another breakout room or back to the main room"}
                          className="cursor-pointer rounded-lg border border-white/10 bg-zinc-800 px-2 py-1.5 text-xs font-semibold text-white outline-none"
                        >
                          <option value="main" className="text-zinc-900">
                            Main room
                          </option>
                          {session.rooms.map((r) => (
                            <option key={r.index} value={String(r.index)} className="text-zinc-900">
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {stillMain.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                <h3 className="text-sm font-bold text-white">Still in main room</h3>
                <div className="mt-2 space-y-2">
                  {stillMain.map((p) => (
                    <div key={p.socketId} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
                        {p.name}
                      </span>
                      <select
                        value=""
                        disabled={busy}
                        onChange={(e) =>
                          e.target.value !== "" &&
                          void run(() => onMove(p.socketId, Number(e.target.value)))
                        }
                        title={"Move " + p.name + " to a breakout room"}
                        className="cursor-pointer rounded-lg border border-white/10 bg-zinc-800 px-2 py-1.5 text-xs font-semibold text-white outline-none"
                      >
                        <option value="" className="text-zinc-900">
                          Move to…
                        </option>
                        {session.rooms.map((r) => (
                          <option key={r.index} value={String(r.index)} className="text-zinc-900">
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-3">
              <h3 className="text-sm font-bold text-white">Broadcast to all breakouts</h3>
              <input
                value={broadcastText}
                onChange={(e) => setBroadcastText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && broadcastText.trim()) {
                    void run(async () => {
                      await onBroadcast(broadcastText.trim());
                      setBroadcastText("");
                    });
                  }
                }}
                placeholder="Message for every breakout room"
                maxLength={1000}
                className="w-full rounded-xl border border-white/10 bg-zinc-800 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={busy || !broadcastText.trim()}
                onClick={() =>
                  void run(async () => {
                    await onBroadcast(broadcastText.trim());
                    setBroadcastText("");
                  })
                }
                className="w-full rounded-xl bg-zinc-800 px-3 py-2 text-xs font-bold text-white transition hover:bg-zinc-700 disabled:opacity-40"
              >
                Send to all breakouts
              </button>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(onRecall)}
                className="flex-1 rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-40"
              >
                Recall everyone to the main room
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(onCloseAll)}
                title="End the session immediately"
                className="flex-1 rounded-xl bg-red-600 px-3 py-2.5 text-sm font-bold text-white transition hover:bg-red-500 disabled:opacity-40"
              >
                Close all rooms
              </button>
            </div>
            <p className="text-xs text-zinc-500">
              Recall brings everyone back and leaves the session to end on the server&apos;s own path; Close all ends the session right away.
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
