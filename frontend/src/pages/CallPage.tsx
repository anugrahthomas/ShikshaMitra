import { canPublishClassroomMedia, CLASSROOM_FORMAT_LABELS, usesPresenterStage } from "../call/classroomFormats.ts";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import { useDispatch, useSelector } from "react-redux";
import { AlertTriangle, Captions, Check, Copy, Loader2, Maximize, Minimize, MonitorUp, X } from "lucide-react";
import type { RoomEntryState } from "../call/joinRoom.ts";
import { callActions, startCall, stopCall } from "../call/engine.ts";
import {
  activeSpeakerPinId as findActiveSpeaker,
  resolveLargeTileId,
} from "../call/speakerView.ts";
import { CLASSROOM_ROLE_LABELS, SUBTITLE_PAIRS, canManageBreakouts, canModerateRole, canRecordRole } from "../call/protocol.ts";
import { formatBreakoutRemaining } from "../call/breakouts.ts";
import { useMediaStream } from "../call/streams.ts";
import { presenterLabel } from "../call/screenShare.ts";
import {
  layoutAutoSwitchedForShare,
  layoutRestoredAfterShare,
  screenShareErrorSet,
} from "../store/callSlice.ts";
import VideoGrid from "../components/Video/VideoGrid.tsx";
import type { Tile } from "../components/Video/VideoCard.tsx";
import Controls from "../components/Video/Controls.tsx";
import BreakoutPanel from "../components/Video/BreakoutPanel.tsx";
import ParticipantList from "../components/Video/ParticipantList.tsx";
import QuestionPanel from "../components/Video/QuestionPanel.tsx";
import PollsPanel from "../components/Video/PollsPanel.tsx";
import StatsPanel from "../components/Video/StatsPanel.tsx";
import ConnectionQualityBadge from "../components/Video/ConnectionQualityBadge.tsx";
import LayoutMenu from "../components/Video/LayoutMenu.tsx";
import Whiteboard from "../components/Whiteboard/Whiteboard.tsx";
import ReactionOverlay from "../components/Video/ReactionOverlay.tsx";
import SubtitleOverlay from "../components/Video/SubtitleOverlay.tsx";
import ChatPanel from "../components/Chat/ChatPanel.tsx";
import DirectMessagePanel from "../components/Chat/DirectMessagePanel.tsx";
import { API_URL } from "../store/authApi.ts";
import { downloadAttendanceCsv, fetchAttendanceSnapshot } from "../meetings/attendance.ts";
import { store, type AppDispatch, type RootState } from "../store/index.ts";

export default function CallPage() {
  const { roomId = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();
  const entry = location.state as RoomEntryState | null;
  const name = entry?.name ?? "";
  const initialMedia = entry?.media;
  const [copied, setCopied] = useState(false);
  // Attendance (Module 6): after the meeting ends, the media-service
  // keeps a 15-minute snapshot of the just-closed room for download.
  const [attendanceState, setAttendanceState] = useState<"idle" | "loading" | "missing">("idle");
  const downloadAttendance = async () => {
    setAttendanceState("loading");
    const report = await fetchAttendanceSnapshot(roomId);
    if (!report) {
      setAttendanceState("missing");
      return;
    }
    downloadAttendanceCsv(report);
    setAttendanceState("idle");
  };

  const user = useSelector((s: RootState) => s.auth.user);
  const call = useSelector((s: RootState) => s.call);

  // Breakout countdown tick: re-render once a second while the session
  // has a time limit, so the header chip counts down; cleaned up when
  // the limit clears, the session ends, or the page unmounts.
  const [breakoutNow, setBreakoutNow] = useState(() => Date.now());
  const breakoutEndsAt = call.breakoutSession === null ? null : call.breakoutSession.endsAt;
  useEffect(() => {
    if (breakoutEndsAt === null) return undefined;
    const timer = setInterval(() => setBreakoutNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [breakoutEndsAt]);

  const avatarUrl = user?.avatarUrl ? `${API_URL}${user.avatarUrl}` : undefined;
  const { meetingId, meetingTitle, joinToken } = entry ?? {};
  const lobbyPath = meetingId
    ? `/m/${encodeURIComponent(meetingId)}`
    : `/join?code=${encodeURIComponent(`/room/${encodeURIComponent(roomId)}`)}`;

  useEffect(() => {
    if (!name) return;
    // Read join-time credentials from the store directly: the access token
    // refreshes periodically, and must NOT re-trigger (and drop) the call.
    const s = store.getState();
    const joinAvatar = s.auth.user?.avatarUrl ? `${API_URL}${s.auth.user.avatarUrl}` : undefined;
    startCall({
      roomId,
      name,
      avatarUrl: joinAvatar,
      token: s.auth.accessToken ?? undefined,
      // The classroom role comes from the account, not the join screen:
      // a teacher account joins as teacher, everyone else as student.
      classroomRole: s.auth.user?.role ?? "student",
      // Scheduled meeting: the media-service resolves the host from it.
      meetingId,
      // Password unlock token from the link page, when there is one.
      joinToken,
      initialMedia,
      dispatch,
    });
    return () => {
      stopCall();
    };
  }, [roomId, name, dispatch, meetingId, joinToken, initialMedia]);

  const tiles = useMemo<Tile[]>(() => {
    const list: Tile[] = [];
    list.push({
      id: "local-cam",
      pinId: "local",
      name,
      streamKey: "local-cam",
      videoMuted: !call.camOn,
      audioMuted: !call.micOn,
      speaking: call.localSpeaking,
      local: true,
      handRaised: call.handRaised,
      sharing: call.sharingScreen,
      avatarUrl,
    });
    if (call.sharingScreen) {
      list.push({
        id: "local-screen",
        pinId: "local",
        name,
        streamKey: "local-screen",
        videoMuted: false,
        audioMuted: true,
        speaking: false,
        local: true,
        label: "Screen",
      });
    }
    for (const p of call.peers) {
      if (p.camProducerId) {
        list.push({
          id: `cam-${p.camProducerId}`,
          pinId: p.socketId,
          name: p.name,
          streamKey: `cam-${p.camProducerId}`,
          videoMuted: p.camMuted,
          audioMuted: p.audioMuted,
          speaking: p.speaking,
          local: false,
          handRaised: p.handRaised,
          sharing: Boolean(p.screenProducerId),
          avatarUrl: p.avatarUrl,
        });
      } else {
        list.push({
          id: `peer-${p.socketId}`,
          pinId: p.socketId,
          name: p.name,
          streamKey: null,
          videoMuted: true,
          audioMuted: p.audioMuted,
          speaking: p.speaking,
          local: false,
          handRaised: p.handRaised,
          sharing: Boolean(p.screenProducerId),
          avatarUrl: p.avatarUrl,
        });
      }
      if (p.screenProducerId) {
        list.push({
          id: `screen-${p.screenProducerId}`,
          pinId: p.socketId,
          name: p.name,
          streamKey: `screen-${p.screenProducerId}`,
          videoMuted: false,
          audioMuted: true,
          speaking: false,
          local: false,
          label: "Screen",
        });
      }
    }
    return list;
  }, [call.camOn, call.micOn, call.localSpeaking, call.sharingScreen, call.peers, call.handRaised, name, avatarUrl]);

  // Speaker view: the speaking peer (or this client), and the tile
  // shown large — a shared screen first, then the pinned tile, then
  // the active speaker, else the first tile.
  const activeSpeaker = useMemo(
    () => findActiveSpeaker(call.peers, call.localSpeaking),
    [call.peers, call.localSpeaking],
  );
  // A shared screen goes full-window: the screen tile id, for the
  // large-tile resolution below and the auto-switch effect.
  const screenTileId = useMemo(
    () => tiles.find((t) => t.label === "Screen")?.id ?? null,
    [tiles],
  );
  const largeTileId = useMemo(
    () => resolveLargeTileId(tiles, call.pinnedSocketId, activeSpeaker, screenTileId),
    [tiles, call.pinnedSocketId, activeSpeaker, screenTileId],
  );

  // When a share starts outside speaker view, switch to it (the screen
  // goes large, everyone else falls to the filmstrip, side or bottom
  // per speakerStrip) and remember the layout to restore when the last
  // share ends. A layout the user picks mid-share becomes the restore
  // target instead (see layoutChanged), so this never re-fires over
  // their choice.
  useEffect(() => {
    if (screenTileId !== null) {
      if (call.layout !== "speaker" && call.layoutBeforeShare === null) {
        dispatch(layoutAutoSwitchedForShare({ from: call.layout }));
      }
    } else if (call.layoutBeforeShare !== null) {
      dispatch(layoutRestoredAfterShare());
    }
  }, [screenTileId, call.layout, call.layoutBeforeShare, dispatch]);

  // Who is presenting right now, for the header badge: this client,
  // a peer, several peers, or nobody.
  const presenter = presenterLabel(
    call.sharingScreen,
    call.peers.filter((p) => p.screenProducerId).map((p) => p.name),
  );

  // Per-peer audio tracks, keeping each peer's socketId alongside
  // the stream key so a local per-peer mute can target its element.
  const audioTracks = useMemo(
    () =>
      call.peers.flatMap((p) =>
        p.audioProducerId
          ? [{ key: "audio-" + p.audioProducerId, socketId: p.socketId }]
          : [],
      ),
    [call.peers],
  );

  const directUnread = useMemo(() => {
    const map: Record<string, number> = {};
    for (const thread of Object.values(call.directThreads)) {
      map[thread.peerSocketId] = thread.unread;
    }
    return map;
  }, [call.directThreads]);

  const activeDmThread = call.activeDmPeerId
    ? call.directThreads[call.activeDmPeerId]
    : undefined;

  const dmUnread = useMemo(
    () => Object.values(call.directThreads).reduce((sum, thread) => sum + thread.unread, 0),
    [call.directThreads],
  );

  const [copyError, setCopyError] = useState(false);
  const copyRoom = async () => {
    setCopyError(false);
    const path = meetingId ? `/m/${encodeURIComponent(meetingId)}` : `/room/${encodeURIComponent(roomId)}`;
    try {
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopyError(true);
    }
  };

  const panels = {
    chat: [call.chatOpen, callActions.setChatOpen],
    people: [call.peopleOpen, callActions.setPeopleOpen],
    polls: [call.pollsOpen, callActions.setPollsOpen],
    questions: [call.questionsOpen, callActions.setQuestionsOpen],
    breakouts: [call.breakoutOpen, callActions.setBreakoutOpen],
    layout: [call.layoutMenuOpen, callActions.setLayoutMenuOpen],
    quality: [call.qualityOpen, callActions.setStatsOpen],
  } as const;

  const togglePanel = (panel: keyof typeof panels) => {
    const [isOpen, setOpen] = panels[panel];
    if (!isOpen) {
      Object.values(panels).forEach(([open, set]) => { if (open) set(false); });
      if (activeDmThread) callActions.closeDirectThread();
    }
    setOpen(!isOpen);
  };

  const handleLeave = () => {
    stopCall();
    navigate(meetingId ? "/meetings" : "/join", { replace: true });
  };

  // Full screen: the whole call page (header + video area + Controls
  // + side panels) is what goes full screen, so the header button
  // that toggles it stays reachable while full screen — and Escape
  // or the browser chrome still exit, with the fullscreenchange
  // listener keeping the button icon honest. The state lives here,
  // not in the slice: nothing else needs it. When the browser
  // reports no full-screen support the button is hidden (see the
  // header) and nothing here can throw.
  const callRootRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const fullscreenSupported =
    typeof document !== "undefined" && document.fullscreenEnabled;
  useEffect(() => {
    const onChange = () => {
      setIsFullscreen(document.fullscreenElement !== null);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
    };
  }, []);
  const toggleFullscreen = () => {
    const el = callRootRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (typeof el.requestFullscreen === "function") {
      void el.requestFullscreen().catch(() => {});
    }
  };

  if (!name) return <Navigate to={lobbyPath} replace />;

  if (call.waitingToJoin) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas px-4">
        <div className="w-full max-w-sm rounded-panel border border-line bg-surface p-6 text-center">
          <Loader2 className="mx-auto h-10 w-10 animate-spin text-accent-text" />
          <h1 className="mt-4 font-display text-2xl font-bold text-ink">
            {call.waitingReason === "host" ? "Waiting for the host to join" : "Waiting to be admitted"}
          </h1>
          <p className="mt-2 text-sm text-muted">
            {call.waitingReason === "host"
              ? "The host has not joined yet. You will join automatically when they do."
              : "The host will let you in soon. You will join automatically when admitted."}
          </p>
          <button
            type="button"
            onClick={handleLeave}
            className="mt-6 w-full rounded-2xl bg-soft px-6 py-3 font-display font-bold text-ink transition hover:bg-hover"
          >
            Leave
          </button>
        </div>
      </div>
    );
  }

  if (call.meetingNotice) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas px-4">
        <div className="w-full max-w-sm rounded-panel border border-line bg-surface p-6 text-center">
          <h1 className="font-display text-2xl font-bold text-ink">Meeting over</h1>
          <p className="mt-2 text-sm text-muted">{call.meetingNotice}</p>
          <button
            type="button"
            onClick={downloadAttendance}
            disabled={attendanceState === "loading"}
            className="mt-6 w-full rounded-2xl bg-soft px-6 py-3 font-display font-bold text-ink transition hover:bg-hover disabled:opacity-50"
          >
            {attendanceState === "loading" ? "Preparing attendance…" : "Download attendance (CSV)"}
          </button>
          {attendanceState === "missing" && (
            <p className="mt-2 text-xs text-muted">
              No attendance available for this room yet — it appears shortly after the room closes and is kept for 15 minutes.
            </p>
          )}
          <button
            type="button"
            onClick={() => navigate("/")}
            className="mt-3 w-full rounded-2xl bg-accent px-6 py-3 font-display font-bold text-ink transition hover:bg-accent-hover"
          >
            Back to home
          </button>
          {meetingId && (
            <Link
              to="/meetings?view=past"
              className="mt-3 block w-full rounded-2xl bg-soft px-6 py-3 text-center font-display font-bold text-ink transition hover:bg-hover"
            >
              See past classes
            </Link>
          )}
        </div>
      </div>
    );
  }

  const language = SUBTITLE_PAIRS.find((pair) => pair.source === call.subtitleSource && pair.target === call.subtitleTarget)?.targetName;
  const hasPanel = Object.values(panels).some(([open]) => open) || Boolean(activeDmThread);
  const hasPresenterPermission = call.presenterIds.includes(call.socketId);
  const staged = usesPresenterStage(call.format);
  const stageIds = new Set(call.presenterIds);
  if (staged) {
    for (const peer of call.peers) {
      if (peer.role === "host" || peer.role === "co-host") stageIds.add(peer.socketId);
    }
    if (call.myRole === "host" || call.myRole === "co-host" || hasPresenterPermission) stageIds.add("local");
  }
  const stageTiles = staged ? tiles.filter((tile) => stageIds.has(tile.pinId)) : tiles;

  return (
    <div ref={callRootRef} className="flex h-dvh flex-col overflow-hidden bg-canvas">
      {audioTracks.map((track) => (
        <AudioEl
          key={track.key}
          streamKey={track.key}
          muted={
            !!call.peerMutedLocally[track.socketId] ||
            (call.translatedVoiceOn && call.playingTranslated)
          }
          audioOutputDeviceId={call.audioOutputDeviceId}
        />
      ))}

      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-3 py-2.5 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="max-w-[55vw] truncate font-display text-base font-extrabold sm:max-w-lg sm:text-lg">{meetingTitle || "Live classroom"}</h1>
          <button
            type="button"
            onClick={copyRoom}
            title="Copy invitation link"
            aria-label="Copy invitation link"
            className="flex items-center gap-2 rounded-lg border border-line bg-soft px-2 py-1.5 text-xs font-bold text-ink transition hover:bg-hover"
          >
            <span aria-live="polite">{copied ? "Link copied" : "Copy invite"}</span>
            {copied ? <Check className="h-4 w-4 text-accent-text" /> : <Copy className="h-4 w-4 text-muted" />}
          </button>
          {call.format !== "interactive" && <span className="rounded-lg bg-soft px-2 py-1 text-xs font-bold text-accent-text">{CLASSROOM_FORMAT_LABELS[call.format]}</span>}
          {!meetingId && <span className="max-w-32 truncate font-mono text-xs text-muted" title={roomId}>{roomId}</span>}
          {copyError && <span role="status" className="text-xs text-warning">Couldn’t copy the link.</span>}
          <span className="hidden text-xs text-muted sm:inline">
            {call.peers.length + 1} participant{call.peers.length === 0 ? "" : "s"}
          </span>
          {call.myRole !== "student" && (
            <span className="rounded-full bg-emerald-600/20 px-2.5 py-1 text-xs font-semibold text-accent-text">
              {CLASSROOM_ROLE_LABELS[call.myRole]}
            </span>
          )}
          {canModerateRole(call.myRole) && call.waitingList.length > 0 && (
            <button type="button" aria-expanded={call.peopleOpen} onClick={() => togglePanel("people")} className="rounded-lg border border-line bg-soft px-2 py-1.5 text-xs font-bold text-warning hover:bg-hover">Waiting room ({call.waitingList.length})</button>
          )}
          {call.roomLocked && (
            <span className="rounded-full bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-warning">
              Locked
            </span>
          )}
          {call.isRecording && (
            <span className="flex items-center gap-1.5 rounded-full bg-red-600/20 px-2.5 py-1 text-xs font-bold text-danger">
              <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
              REC
            </span>
          )}
          {presenter && (
            <span className="flex items-center gap-1.5 rounded-full bg-sky-600/20 px-2.5 py-1 text-xs font-semibold text-info">
              <MonitorUp className="h-3.5 w-3.5" />
              {presenter}
            </span>
          )}
          {call.myBreakoutIndex !== null && (
            <span className="rounded-full bg-sky-600/20 px-2.5 py-1 text-xs font-semibold text-info">
              {call.breakoutSession?.rooms[call.myBreakoutIndex]?.name ?? "Breakout"}
            </span>
          )}
          {call.myBreakoutIndex === null && call.breakoutSession && (
            <span className="rounded-full bg-sky-600/20 px-2.5 py-1 text-xs font-semibold text-info">
              Breakouts active
            </span>
          )}
          {call.visitingBreakout && call.myBreakoutIndex !== null && (
            <span className="rounded-full bg-sky-600/20 px-2.5 py-1 text-xs font-semibold text-info">
              {"Visiting " + (call.breakoutSession?.rooms[call.myBreakoutIndex]?.name ?? "Breakout")}
            </span>
          )}
          {call.visitingBreakout && call.myBreakoutIndex !== null && (
            <button
              type="button"
              onClick={() => void callActions.returnToMain()}
              title="Return to the main room"
              className="rounded-full bg-sky-600 px-2.5 py-1 text-xs font-bold text-ink transition hover:bg-sky-500"
            >
              Return to main room
            </button>
          )}
          {call.breakoutSession && call.breakoutSession.endsAt !== null && (
            <span className="rounded-full bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-warning">
              {formatBreakoutRemaining(call.breakoutSession.endsAt, breakoutNow)}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {language && (call.subtitlesOn || call.translatedVoiceOn) && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-soft px-2 py-1 text-xs font-semibold text-accent-text">
              <Captions size={14} aria-hidden="true" />
              {call.subtitlesOn && `${language} subtitles · `}
              {call.translatedVoiceOn ? `${language} audio` : "Original audio"}
            </span>
          )}
          {call.status === "connected" && (
            <ConnectionQualityBadge
              sample={call.qualityOwn}
              open={call.qualityOpen}
              onToggle={() => togglePanel("quality")}
            />
          )}
          <span
            className={
              call.status === "connected"
                ? "flex items-center gap-1.5 text-sm font-semibold text-accent-text"
                : "flex items-center gap-1.5 text-sm font-semibold text-amber-400"
            }
          >
            <span
              className={`h-2 w-2 rounded-full ${call.status === "connected" ? "bg-emerald-400" : "bg-amber-400 animate-pulse"}`}
            />
            {call.status === "connected" ? "Connected" : call.status === "failed" ? "Failed" : call.status === "reconnecting" ? "Reconnecting…" : "Joining..."}
          </span>
          {fullscreenSupported && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title={isFullscreen ? "Exit full screen" : "Enter full screen"}
              aria-label={isFullscreen ? "Exit full screen" : "Enter full screen"}
              className="flex items-center rounded-full border border-line bg-soft p-1.5 text-secondary backdrop-blur-xl transition hover:bg-hover"
            >
              {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>
          )}
        </div>
      </header>

      <main className="relative flex min-h-0 flex-1 gap-3 p-2 sm:p-3">
        <div className="relative isolate flex min-w-0 flex-1 flex-col rounded-panel border border-line bg-canvas p-1.5 sm:p-2">
          {call.muteAllNotice && (
            <p className="mb-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-sm font-semibold text-warning">
              {call.muteAllNotice}
            </p>
          )}
          {call.activityNotice && (
            <p className="mb-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-sm font-semibold text-warning">
              {call.activityNotice}
            </p>
          )}
          {call.screenShareError && (
            <div className="mb-2 flex items-center justify-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm font-semibold text-red-200">
              <span className="text-center">{call.screenShareError}</span>
              <button
                type="button"
                onClick={() => dispatch(screenShareErrorSet({ error: null }))}
                title="Dismiss"
                aria-label="Dismiss"
                className="shrink-0 rounded-full p-1 text-danger hover:bg-red-500/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {call.status === "failed" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
              <AlertTriangle className="h-10 w-10 text-danger" />
              <p className="max-w-md font-semibold text-ink">Could not join the call</p>
              <p className="max-w-md text-sm text-muted">{call.error}</p>
              <p className="max-w-md text-xs text-muted">
                Check your connection and allow camera and microphone access if your browser asks.
              </p>
              <Link to={lobbyPath} replace className="ui-button ui-button-secondary mt-2">
                Back to join lobby
              </Link>
            </div>
          ) : call.status !== "connected" && call.status !== "reconnecting" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-muted">
              <Loader2 className="h-10 w-10 animate-spin text-accent-text" />
              <p className="text-sm font-semibold">Joining room {roomId}…</p>
              <p className="text-xs">You can turn on your mic and camera after joining.</p>
            </div>
          ) : (
            <>
              {call.status === "reconnecting" && (
                <p className="mb-2 flex items-center justify-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-sm font-semibold text-warning">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Connection lost — reconnecting… your layout, pin and muted peers will be kept.
                </p>
              )}
            {staged && stageTiles.length === 0 ? (
              <div className="grid flex-1 place-items-center text-sm text-muted">Waiting for a presenter.</div>
            ) : (
              <VideoGrid
                tiles={stageTiles}
                layout={call.layout}
                speakerStrip={call.speakerStrip}
                largeTileId={largeTileId}
                pinnedPinId={call.pinnedSocketId}
                locallyMuted={call.peerMutedLocally}
                onTogglePin={(pinId) =>
                  callActions.setPin(call.pinnedSocketId === pinId ? null : pinId)
                }
                onToggleLocalMute={callActions.togglePeerLocalMute}
              />
            )}
            </>
          )}

          <ReactionOverlay />
          {call.whiteboardOpen && (
            <Whiteboard
              elements={call.whiteboardElements}
              pages={call.whiteboardPages}
              currentPageId={call.whiteboardCurrentPageId}
              drawingEnabled={call.whiteboardDrawingEnabled}
              myRole={call.myRole}
              onClose={() => callActions.setWhiteboardOpen(false)}
              onClear={() => {
                void callActions.clearWhiteboard();
              }}
              onSendElement={(pageId, element) => callActions.sendWhiteboardElement(pageId, element)}
              onErase={(pageId, points) => callActions.eraseWhiteboard(pageId, points)}
              onUndo={() => callActions.undoWhiteboard()}
              onRedo={() => callActions.redoWhiteboard()}
              onAddPage={() => callActions.addWhiteboardPage()}
              onSwitchPage={(pageId) => callActions.switchWhiteboardPage(pageId)}
              onDeletePage={(pageId) => callActions.deleteWhiteboardPage(pageId)}
              onGetBoard={() => callActions.getWhiteboardBoard()}
              onAddPdf={(url, pageCount) => callActions.addWhiteboardPdf(url, pageCount)}
              onSetDrawing={(enabled) => callActions.setWhiteboardDrawing(enabled)}
              onUploadFile={(file) => callActions.uploadBoardFile(file)}
              fileHref={(url) => callActions.boardFileHref(url)}
            />
          )}
          <SubtitleOverlay />
        </div>

        {hasPanel && (
          <div className="call-panel">
        {call.layoutMenuOpen && (
          <LayoutMenu
            layout={call.layout}
            speakerStrip={call.speakerStrip}
            onSelectLayout={(layout, strip) => {
              callActions.setLayout(layout);
              if (strip) callActions.setSpeakerStrip(strip);
            }}
            onClose={() => callActions.setLayoutMenuOpen(false)}
          />
        )}

        {call.chatOpen && (
          <ChatPanel
            messages={call.chat}
            mySocketId={call.socketId}
            myRole={call.myRole}
            onSend={callActions.sendChat}
            onSendFile={callActions.sendChatFile}
            onClose={() => callActions.setChatOpen(false)}
          />
        )}

        {call.qualityOpen && (
          <StatsPanel
            ownName={name}
            ownSocketId={call.socketId}
            own={call.qualityOwn}
            peers={call.peers}
            stats={call.qualityPeers}
            onClose={() => callActions.setStatsOpen(false)}
          />
        )}

        {call.questionsOpen && <QuestionPanel moderator={canModerateRole(call.myRole)} onClose={() => callActions.setQuestionsOpen(false)} />}
        {call.pollsOpen && (
          <PollsPanel
            polls={Object.values(call.polls)}
            mySocketId={call.socketId}
            myVotes={call.myVotes}
            canCreate={canModerateRole(call.myRole)}
            participation={call.participation}
            isStudent={call.myRole === "student"}
            onCreate={callActions.createPoll}
            onVote={callActions.votePoll}
            onClosePoll={callActions.closePoll}
            onSetParticipation={callActions.setParticipation}
            onClose={() => callActions.setPollsOpen(false)}
          />
        )}

        {call.breakoutOpen && canManageBreakouts(call.myRole) && (
          <BreakoutPanel
            session={call.breakoutSession}
            peers={call.peers}
            mySocketId={call.socketId}
            visitingBreakout={call.visitingBreakout}
            myBreakoutIndex={call.myBreakoutIndex}
            onCreate={callActions.createBreakouts}
            onMove={callActions.moveToBreakout}
            onMoveToMain={callActions.movePeerToMain}
            onBroadcast={callActions.broadcastBreakouts}
            onRecall={() => callActions.recallBreakouts()}
            onCloseAll={() => callActions.closeBreakouts()}
            onRename={callActions.renameBreakout}
            onSetDuration={callActions.setBreakoutDuration}
            onVisit={callActions.visitBreakout}
            onReturnToMain={() => callActions.returnToMain()}
            onClose={() => callActions.setBreakoutOpen(false)}
          />
        )}

        {call.peopleOpen && (
          <ParticipantList
            presenters={staged && (call.myRole === "host" || call.myRole === "co-host") ? call.presenterIds : undefined}
            onSetPresenter={callActions.setPresenter}
            peers={call.peers}
            mySocketId={call.socketId}
            myName={name}
            myRole={call.myRole}
            roomLocked={call.roomLocked}
            onSetRole={callActions.setParticipantRole}
            onRemove={callActions.removeParticipant}
            onMuteAll={callActions.muteAllParticipants}
            onSetLock={callActions.setMeetingLock}
            onEndMeeting={() => callActions.endMeeting()}
            onClose={() => callActions.setPeopleOpen(false)}
            waiting={call.waitingList}
            onAdmit={callActions.admitWaiting}
            onDeny={callActions.denyWaiting}
            onAdmitAll={callActions.admitAllWaiting}
            onLowerHand={callActions.lowerHand}
            onMuteParticipant={callActions.muteParticipant}
            onDisableParticipantVideo={callActions.disableParticipantVideo}
            selfSpeaking={call.localSpeaking}
            selfCamOn={call.camOn}
            selfMicOn={call.micOn}
            selfHandRaised={call.handRaised}
            selfSharing={call.sharingScreen}
            directUnread={directUnread}
            onOpenDirectMessage={(socketId, peerName) => {
              callActions.setPeopleOpen(false);
              callActions.openDirectThread(socketId, peerName);
            }}
          />
        )}

        {activeDmThread && (
          <DirectMessagePanel
            peerName={activeDmThread.peerName}
            messages={activeDmThread.messages}
            mySocketId={call.socketId}
            peerLeft={activeDmThread.peerLeft}
            onSend={(text) =>
              callActions.sendPrivateMessage(activeDmThread.peerSocketId, text)
            }
            onClose={() => callActions.closeDirectThread()}
          />
        )}
          </div>
        )}
      </main>
      <Controls
        canUseMic={canPublishClassroomMedia(call.format, call.myRole, "audio", hasPresenterPermission)}
        canUseCamera={canPublishClassroomMedia(call.format, call.myRole, "video", hasPresenterPermission)}
        micOn={call.micOn}
        cameraEffect={call.cameraEffect}
        onCameraEffect={callActions.setCameraEffect}
        camOn={call.camOn}
        sharingScreen={call.sharingScreen}
        chatOpen={call.chatOpen}
        unread={call.unread}
        dmUnread={dmUnread}
        onToggleMic={callActions.toggleMic}
        onToggleCamera={callActions.toggleCamera}
        micDeviceId={call.micDeviceId}
        cameraDeviceId={call.cameraDeviceId}
        audioOutputDeviceId={call.audioOutputDeviceId}
        onSwitchMicrophone={callActions.switchMicrophone}
        onSwitchCamera={callActions.switchCamera}
        onSelectAudioOutput={callActions.setAudioOutputDevice}
        onToggleScreen={callActions.toggleScreenShare}
        onToggleChat={() => togglePanel("chat")}
        peopleOpen={call.peopleOpen}
        onTogglePeople={() => togglePanel("people")}
        onSendReaction={callActions.sendReaction}
        reactionsPaused={call.myRole === "student" && !call.participation.reactionsEnabled}
        handRaised={call.handRaised}
        onToggleHandRaise={callActions.toggleHandRaise}
        subtitlesOn={call.subtitlesOn}
        subtitleSource={call.subtitleSource}
        subtitleTarget={call.subtitleTarget}
        onToggleSubtitles={(on) => callActions.setSubtitles(on, call.subtitleSource, call.subtitleTarget)}
        onSubtitlePairChange={(source, target) => callActions.setSubtitles(true, source, target)}
        translatedVoiceOn={call.translatedVoiceOn}
        onToggleTranslatedVoice={() => callActions.setTranslatedVoice(!call.translatedVoiceOn)}
        layoutMenuOpen={call.layoutMenuOpen}
        onToggleLayoutMenu={() => togglePanel("layout")}
        whiteboardOpen={call.whiteboardOpen}
        onToggleWhiteboard={() => callActions.setWhiteboardOpen(!call.whiteboardOpen)}
        questionsOpen={call.questionsOpen}
        onToggleQuestions={() => togglePanel("questions")}
        pollsOpen={call.pollsOpen}
        openPollCount={Object.values(call.polls).filter((p) => p.status === "open").length}
        onTogglePolls={() => togglePanel("polls")}
        breakoutOpen={call.breakoutOpen}
        canManageBreakouts={canManageBreakouts(call.myRole)}
        onToggleBreakouts={() => togglePanel("breakouts")}
        isRecording={call.isRecording}
        canRecord={canRecordRole(call.myRole)}
        onToggleRecording={() => {
          if (call.isRecording) void callActions.stopRecording();
          else void callActions.startRecording();
        }}
        onLeave={handleLeave}
      />
    </div>
  );
}

function AudioEl({
  streamKey,
  muted,
  audioOutputDeviceId,
}: {
  streamKey: string;
  muted: boolean;
  audioOutputDeviceId?: string;
}) {
  const stream = useMediaStream(streamKey);
  const elRef = useRef<HTMLAudioElement | null>(null);
  // Route this peer's audio to the chosen speaker. A failed setSinkId
  // must never break audio, so failures are swallowed; browsers
  // without setSinkId (Safari) skip this entirely.
  useEffect(() => {
    const el = elRef.current;
    if (!el || !audioOutputDeviceId) return;
    const sink = el as HTMLAudioElement & {
      setSinkId?: (deviceId: string) => Promise<void>;
    };
    if (typeof sink.setSinkId !== "function") return;
    sink.setSinkId(audioOutputDeviceId).catch(() => {});
  }, [audioOutputDeviceId]);
  return (
    <audio
      autoPlay
      muted={muted}
      ref={(el) => {
        elRef.current = el;
        if (el) el.srcObject = stream;
      }}
    />
  );
}
