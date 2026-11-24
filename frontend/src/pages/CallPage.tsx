import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { useDispatch, useSelector } from "react-redux";
import { AlertTriangle, Check, Copy, Loader2 } from "lucide-react";
import { callActions, startCall, stopCall } from "../call/engine.ts";
import { useMediaStream } from "../call/streams.ts";
import VideoGrid from "../components/Video/VideoGrid.tsx";
import type { Tile } from "../components/Video/VideoCard.tsx";
import Controls from "../components/Video/Controls.tsx";
import ReactionOverlay from "../components/Video/ReactionOverlay.tsx";
import SubtitleOverlay from "../components/Video/SubtitleOverlay.tsx";
import ChatPanel from "../components/Chat/ChatPanel.tsx";
import { API_URL } from "../store/authApi.ts";
import { store, type AppDispatch, type RootState } from "../store/index.ts";

export default function CallPage() {
  const { roomId = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();
  const [name, setName] = useState<string>(
    () => (location.state as { name?: string } | null)?.name ?? "",
  );
  const [draftName, setDraftName] = useState("");
  const [copied, setCopied] = useState(false);

  const user = useSelector((s: RootState) => s.auth.user);
  const call = useSelector((s: RootState) => s.call);

  const avatarUrl = user?.avatarUrl ? `${API_URL}${user.avatarUrl}` : undefined;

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
      dispatch,
    });
    return () => {
      stopCall();
    };
  }, [roomId, name, dispatch]);

  const tiles = useMemo<Tile[]>(() => {
    const list: Tile[] = [];
    list.push({
      id: "local-cam",
      name,
      streamKey: "local-cam",
      videoMuted: !call.camOn,
      audioMuted: !call.micOn,
      speaking: call.localSpeaking,
      local: true,
      handRaised: call.handRaised,
      avatarUrl,
    });
    if (call.sharingScreen) {
      list.push({
        id: "local-screen",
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
          name: p.name,
          streamKey: `cam-${p.camProducerId}`,
          videoMuted: p.camMuted,
          audioMuted: p.audioMuted,
          speaking: p.speaking,
          local: false,
          handRaised: p.handRaised,
          avatarUrl: p.avatarUrl,
        });
      } else {
        list.push({
          id: `peer-${p.socketId}`,
          name: p.name,
          streamKey: null,
          videoMuted: true,
          audioMuted: p.audioMuted,
          speaking: p.speaking,
          local: false,
          handRaised: p.handRaised,
          avatarUrl: p.avatarUrl,
        });
      }
      if (p.screenProducerId) {
        list.push({
          id: `screen-${p.screenProducerId}`,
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

  const audioKeys = useMemo(
    () => call.peers.flatMap((p) => (p.audioProducerId ? [`audio-${p.audioProducerId}`] : [])),
    [call.peers],
  );

  const copyRoom = async () => {
    try {
      await navigator.clipboard.writeText(roomId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  const handleLeave = () => {
    stopCall();
    navigate("/");
  };

  if (!name) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4">
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-zinc-900 p-6">
          <h1 className="font-display text-2xl font-bold text-white">Joining room {roomId}</h1>
          <p className="mt-1 text-sm text-zinc-400">What should others call you?</p>
          <input
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && draftName.trim() && setName(draftName.trim())}
            placeholder="Your name"
            maxLength={40}
            autoFocus
            className="mt-4 w-full rounded-xl border border-white/10 bg-zinc-800 px-4 py-3 text-white placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={!draftName.trim()}
            onClick={() => setName(draftName.trim())}
            className="mt-4 w-full rounded-2xl bg-emerald-600 px-6 py-3 font-display font-bold text-white transition hover:bg-emerald-500 disabled:opacity-40"
          >
            Join
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col bg-zinc-950">
      {audioKeys.map((key) => (
        <AudioEl
          key={key}
          streamKey={key}
          muted={call.translatedVoiceOn && call.playingTranslated}
        />
      ))}

      <header className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={copyRoom}
            title="Copy room code"
            className="flex items-center gap-2 rounded-full border border-white/10 bg-white/10 px-4 py-1.5 font-mono text-sm font-bold tracking-widest text-white backdrop-blur-xl transition hover:bg-white/20"
          >
            {roomId}
            {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4 text-zinc-400" />}
          </button>
          <span className="text-sm text-zinc-400">
            {call.peers.length + 1} participant{call.peers.length === 0 ? "" : "s"}
          </span>
        </div>
        <span
          className={
            call.status === "connected"
              ? "flex items-center gap-1.5 text-sm font-semibold text-emerald-400"
              : "flex items-center gap-1.5 text-sm font-semibold text-amber-400"
          }
        >
          <span
            className={`h-2 w-2 rounded-full ${call.status === "connected" ? "bg-emerald-400" : "bg-amber-400 animate-pulse"}`}
          />
          {call.status === "connected" ? "Connected" : call.status === "failed" ? "Failed" : "Joining..."}
        </span>
      </header>

      <div className="flex min-h-0 flex-1 gap-3 px-4 pb-4">
        <div className="relative flex min-w-0 flex-1 flex-col">
          {call.status === "failed" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
              <AlertTriangle className="h-10 w-10 text-red-400" />
              <p className="max-w-md font-semibold text-white">Could not join the call</p>
              <p className="max-w-md text-sm text-zinc-400">{call.error}</p>
              <p className="max-w-md text-xs text-zinc-500">
                Is the media-service running? Camera/mic permission needs a secure context (localhost or HTTPS).
              </p>
              <Link to="/" className="mt-2 rounded-xl bg-zinc-800 px-5 py-2.5 text-sm font-bold text-white hover:bg-zinc-700">
                Back
              </Link>
            </div>
          ) : call.status !== "connected" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-zinc-400">
              <Loader2 className="h-10 w-10 animate-spin text-emerald-400" />
              <p className="text-sm font-semibold">Joining room {roomId}…</p>
              <p className="text-xs">Allow camera & microphone when the browser asks.</p>
            </div>
          ) : (
            <VideoGrid tiles={tiles} />
          )}

          <ReactionOverlay />
          <SubtitleOverlay />
          <Controls
            micOn={call.micOn}
            camOn={call.camOn}
            sharingScreen={call.sharingScreen}
            chatOpen={call.chatOpen}
            unread={call.unread}
            onToggleMic={callActions.toggleMic}
            onToggleCamera={callActions.toggleCamera}
            onToggleScreen={callActions.toggleScreenShare}
            onToggleChat={() => callActions.setChatOpen(!call.chatOpen)}
            onSendReaction={callActions.sendReaction}
            handRaised={call.handRaised}
            onToggleHandRaise={callActions.toggleHandRaise}
            subtitlesOn={call.subtitlesOn}
            subtitleSource={call.subtitleSource}
            subtitleTarget={call.subtitleTarget}
            onToggleSubtitles={(on) => callActions.setSubtitles(on, call.subtitleSource, call.subtitleTarget)}
            onSubtitlePairChange={(source, target) => callActions.setSubtitles(true, source, target)}
            translatedVoiceOn={call.translatedVoiceOn}
            onToggleTranslatedVoice={() => callActions.setTranslatedVoice(!call.translatedVoiceOn)}
            onLeave={handleLeave}
          />
        </div>

        {call.chatOpen && (
          <ChatPanel
            messages={call.chat}
            mySocketId={call.socketId}
            onSend={callActions.sendChat}
            onSendFile={callActions.sendChatFile}
            onClose={() => callActions.setChatOpen(false)}
          />
        )}
      </div>
    </div>
  );
}

function AudioEl({ streamKey, muted }: { streamKey: string; muted: boolean }) {
  const stream = useMediaStream(streamKey);
  return (
    <audio
      autoPlay
      muted={muted}
      ref={(el) => {
        if (el) el.srcObject = stream;
      }}
    />
  );
}
