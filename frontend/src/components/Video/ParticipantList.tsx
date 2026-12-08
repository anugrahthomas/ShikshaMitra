import { useState } from "react";
import { Hand, MessageCircle, MicOff, MonitorUp, Users, VideoOff, X } from "lucide-react";
import {
  CLASSROOM_ROLE_LABELS,
  canAdmitAllWaitingRole,
  canManageRoles,
  canModerateRole,
  canRemoveParticipantRole,
  type ClassroomRole,
  type WaitingPeerInfo,
} from "../../call/protocol.ts";
import { filterParticipants } from "../../call/participants.ts";
import type { PeerState } from "../../store/callSlice.ts";

/** Roles the host may assign from the people list (host itself is never set). */
const ROLE_OPTIONS: ClassroomRole[] = ["co-host", "teacher", "student"];

/**
 * Role subtitle: host and co-host get a small coloured pill, teacher
 * and student keep the plain grey text label. Used for the self row
 * and every other row; the header role pill is untouched.
 */
function RoleLabel({ role }: { role: ClassroomRole }) {
  if (role === "host") {
    return (
      <span className="inline-flex rounded-full bg-amber-500/20 px-2 py-0.5 text-xs font-bold text-warning">
        Host
      </span>
    );
  }
  if (role === "co-host") {
    return (
      <span className="inline-flex rounded-full bg-sky-600/20 px-2 py-0.5 text-xs font-bold text-info">
        Co-host
      </span>
    );
  }
  return <span className="text-xs text-muted">{CLASSROOM_ROLE_LABELS[role]}</span>;
}

export default function ParticipantList({
  presenters,
  onSetPresenter,
  peers,
  mySocketId,
  myName,
  myRole,
  roomLocked,
  onSetRole,
  onRemove,
  onMuteAll,
  onSetLock,
  onEndMeeting,
  onClose,
  directUnread,
  onOpenDirectMessage,
  waiting,
  onAdmit,
  onDeny,
  onAdmitAll,
  onLowerHand,
  onMuteParticipant,
  onDisableParticipantVideo,
  selfSpeaking,
  selfCamOn,
  selfMicOn,
  selfHandRaised,
  selfSharing,
}: {
  peers: PeerState[];
  presenters?: string[];
  onSetPresenter?: (socketId: string, enabled: boolean) => Promise<void>;
  mySocketId: string;
  myName: string;
  myRole: ClassroomRole;
  roomLocked: boolean;
  onSetRole: (socketId: string, role: ClassroomRole) => Promise<void>;
  onRemove: (socketId: string) => Promise<void>;
  onMuteAll: () => Promise<void>;
  onSetLock: (locked: boolean) => Promise<void>;
  onEndMeeting: () => void;
  onClose: () => void;
  /** unread DM count per peer socketId (badge on the Message button) */
  directUnread: Record<string, number>;
  onOpenDirectMessage: (socketId: string, name: string) => void;
  /** peers waiting to be admitted (moderators only; empty otherwise) */
  waiting: WaitingPeerInfo[];
  onAdmit: (socketId: string) => Promise<void>;
  onDeny: (socketId: string) => Promise<void>;
  /** admit every waiting peer at once (host/co-host only) */
  onAdmitAll: () => Promise<unknown>;
  /** moderator only: lower one participant's raised hand */
  onLowerHand: (socketId: string) => Promise<void>;
  /** moderator only: mute one participant (server-side) */
  onMuteParticipant: (socketId: string) => Promise<void>;
  /** moderator only: turn off one participant's camera (server-side) */
  onDisableParticipantVideo: (socketId: string) => Promise<void>;
  /** live self state, from the call slice via CallPage */
  selfSpeaking: boolean;
  selfCamOn: boolean;
  selfMicOn: boolean;
  selfHandRaised: boolean;
  selfSharing: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const moderator = canModerateRole(myRole);
  const host = canManageRoles(myRole);
  const canAdmitAll = canAdmitAllWaitingRole(myRole);

  const run = async (fn: () => Promise<unknown>) => {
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
  // Search filters the other participants only — the self row always
  // stays visible, whatever the query.
  const trimmedQuery = query.trim();
  const filtered = filterParticipants(others, query);

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col overflow-hidden rounded-panel border border-line bg-surface shadow-2xl backdrop-blur-xl">
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold text-ink">
          <Users className="h-4 w-4" /> People · {peers.length + 1}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close people"
          className="rounded-full p-1.5 text-muted transition hover:bg-soft hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="border-b border-line px-4 py-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search participants"
          aria-label="Search participants"
          className="w-full rounded-xl border border-line bg-soft px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus-visible:outline-2"
        />
      </div>

      {moderator && (
        <div className="flex flex-wrap gap-2 border-b border-line px-4 py-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(onMuteAll)}
            className="rounded-xl bg-soft px-3 py-2 text-xs font-bold text-ink transition hover:bg-hover disabled:opacity-40"
          >
            Mute all
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => onSetLock(!roomLocked))}
            className="rounded-xl bg-soft px-3 py-2 text-xs font-bold text-ink transition hover:bg-hover disabled:opacity-40"
          >
            {roomLocked ? "Unlock meeting" : "Lock meeting"}
          </button>
          {host && (
            <button
              type="button"
              onClick={onEndMeeting}
              className="rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-ink transition hover:bg-red-500"
            >
              End meeting
            </button>
          )}
        </div>
      )}
      {moderator && waiting.length > 0 && (
        <div className="border-b border-line px-4 py-3">
          <h3 className="text-xs font-bold uppercase tracking-wide text-muted">
            Waiting to join · {waiting.length}
          </h3>
          {canAdmitAll && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(onAdmitAll)}
              className="mt-2 w-full rounded-xl bg-accent px-3 py-2 text-xs font-bold text-ink transition hover:bg-accent-hover disabled:opacity-40"
            >
              Admit all ({waiting.length})
            </button>
          )}
          <div className="mt-2 space-y-2">
            {waiting.map((w) => (
              <div key={w.socketId} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                  {w.name}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => onAdmit(w.socketId))}
                  className="rounded-lg bg-accent px-2.5 py-1.5 text-xs font-bold text-ink transition hover:bg-accent-hover disabled:opacity-40"
                >
                  Admit
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => onDeny(w.socketId))}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-danger hover:bg-red-500/10 disabled:opacity-40"
                >
                  Deny
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {error && <p className="px-4 pt-2 text-xs text-danger">{error}</p>}

      <div className="slim-scroll flex-1 space-y-1 overflow-y-auto px-2 py-2">
        <div className="flex items-center gap-3 rounded-xl px-2 py-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-ink">
            {myName.slice(0, 2).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-ink">{myName} (you)</span>
            <span className="mt-0.5 block">
              <RoleLabel role={myRole} />
            </span>
          </span>
          {selfSharing && (
            <span
              title={myName + " is sharing their screen"}
              className="flex shrink-0 items-center gap-1 rounded-lg bg-sky-600/90 px-2 py-0.5 text-xs font-bold text-ink"
            >
              <MonitorUp className="h-3 w-3" /> Sharing
            </span>
          )}
          {selfSpeaking && (
            <span
              title={myName + " is speaking"}
              className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400"
            />
          )}
          {selfHandRaised && <Hand className="h-4 w-4 shrink-0 text-amber-400" />}
          {!selfCamOn && (
            <span title="Camera off" className="shrink-0 text-muted">
              <VideoOff className="h-4 w-4" />
            </span>
          )}
          {!selfMicOn && <MicOff className="h-4 w-4 shrink-0 text-muted" />}
        </div>
        {trimmedQuery !== "" && filtered.length === 0 && (
          <p className="px-4 py-3 text-sm text-muted">
            No participants match &quot;{trimmedQuery}&quot;
          </p>
        )}
        {filtered.map((p) => (
          <div key={p.socketId} className="rounded-xl px-2 py-2 hover:bg-soft">
            <div className="flex items-center gap-3">
              {p.avatarUrl ? (
                <img src={p.avatarUrl} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
              ) : (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-hover text-xs font-bold text-ink">
                  {p.name.slice(0, 2).toUpperCase()}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink">{p.name}</span>
                <span className="mt-0.5 block">
                  <RoleLabel role={p.role} />
                </span>
              </span>
              {p.screenProducerId && (
                <span
                  title={p.name + " is sharing their screen"}
                  className="flex shrink-0 items-center gap-1 rounded-lg bg-sky-600/90 px-2 py-0.5 text-xs font-bold text-ink"
                >
                  <MonitorUp className="h-3 w-3" /> Sharing
                </span>
              )}
              {p.speaking && (
                <span
                  title={p.name + " is speaking"}
                  className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400"
                />
              )}
              {p.handRaised && (
                <span title={p.name + " raised their hand"} className="shrink-0 text-amber-400">
                  <Hand className="h-4 w-4" />
                </span>
              )}
              {p.camMuted && (
                <span title="Camera off" className="shrink-0 text-muted">
                  <VideoOff className="h-4 w-4" />
                </span>
              )}
              {p.audioMuted && <MicOff className="h-4 w-4 shrink-0 text-muted" />}
              <button
                type="button"
                onClick={() => onOpenDirectMessage(p.socketId, p.name)}
                aria-label={"Message " + p.name}
                title={"Send a private message to " + p.name}
                className="relative shrink-0 rounded-full p-1.5 text-muted transition hover:bg-soft hover:text-ink"
              >
                <MessageCircle className="h-4 w-4" />
                {(directUnread[p.socketId] ?? 0) > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-ink">
                    {(directUnread[p.socketId] ?? 0) > 99 ? "99+" : directUnread[p.socketId]}
                  </span>
                )}
              </button>
            </div>
            {presenters && onSetPresenter && p.role !== "host" && p.role !== "co-host" && (
              <button type="button" disabled={busy} className="mt-1 rounded-lg px-2 py-1 text-xs font-semibold text-accent-text hover:bg-soft" onClick={() => void run(() => onSetPresenter(p.socketId, !presenters.includes(p.socketId)))}>
                {presenters.includes(p.socketId) ? "Return to audience" : "Invite to present"}
              </button>
            )}
            {moderator && (
              <div className="mt-2 flex flex-wrap items-center gap-2 pl-12">
                {host && (
                  <select
                    value={p.role}
                    disabled={busy}
                    onChange={(e) =>
                      void run(() => onSetRole(p.socketId, e.target.value as ClassroomRole))
                    }
                    title="Change role"
                    className="cursor-pointer rounded-lg border border-line bg-soft px-2 py-1.5 text-xs font-semibold text-ink"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r} value={r} className="text-zinc-900">
                        {CLASSROOM_ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                )}
                {canRemoveParticipantRole(myRole, p.role) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => onRemove(p.socketId))}
                    className="rounded-lg px-2 py-1.5 text-xs font-semibold text-danger hover:bg-red-500/10 disabled:opacity-40"
                  >
                    Remove
                  </button>
                )}
                {p.handRaised && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => onLowerHand(p.socketId))}
                    className="rounded-lg px-2 py-1.5 text-xs font-semibold text-warning hover:bg-amber-500/10 disabled:opacity-40"
                  >
                    Lower hand
                  </button>
                )}
                {!p.audioMuted ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => onMuteParticipant(p.socketId))}
                    className="rounded-lg px-2 py-1.5 text-xs font-semibold text-secondary hover:bg-soft disabled:opacity-40"
                  >
                    Mute
                  </button>
                ) : (
                  <span className="rounded-lg px-2 py-1.5 text-xs font-semibold text-muted">
                    Muted
                  </span>
                )}
                {!p.camMuted ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => onDisableParticipantVideo(p.socketId))}
                    className="rounded-lg px-2 py-1.5 text-xs font-semibold text-secondary hover:bg-soft disabled:opacity-40"
                  >
                    Disable camera
                  </button>
                ) : (
                  <span className="rounded-lg px-2 py-1.5 text-xs font-semibold text-muted">
                    Camera off
                  </span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </aside>
  );
}
