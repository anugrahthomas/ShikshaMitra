import {
  BarChart3,
  Captions,
  CaptionsOff,
  Check,
  ChevronDown,
  Circle,
  Ear,
  FaceSlightlySmiling,
  Hand,
  LayoutGrid,
  MessageCircle,
  Mic,
  MicOff,
  MonitorUp,
  Pen,
  Phone,
  Split,
  Users,
  Video,
  VideoOff,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  REACTION_EMOJIS,
  SUBTITLE_PAIRS,
  type ReactionEmoji,
} from "../../call/protocol.ts";
import {
  listMediaDevices,
  pickStoredOrDefault,
  supportsAudioOutput,
  type DeviceLists,
  type DeviceOption,
} from "../../call/devices.ts";

export interface ControlsProps {
  micOn: boolean;
  camOn: boolean;
  sharingScreen: boolean;
  chatOpen: boolean;
  unread: number;
  /** total unread direct messages across all threads (badge on People) */
  dmUnread?: number;
  peopleOpen: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleScreen: () => void;
  onToggleChat: () => void;
  onTogglePeople: () => void;
  onSendReaction: (emoji: ReactionEmoji) => void;
  /** true when this client is a student and the teacher paused
   *  reactions — the reaction button is disabled (moderators keep it) */
  reactionsPaused?: boolean;
  handRaised: boolean;
  onToggleHandRaise: () => void;
  subtitlesOn: boolean;
  subtitleSource: string;
  subtitleTarget: string;
  onToggleSubtitles: (on: boolean) => void;
  onSubtitlePairChange: (source: string, target: string) => void;
  translatedVoiceOn: boolean;
  onToggleTranslatedVoice: () => void;
  whiteboardOpen: boolean;
  onToggleWhiteboard: () => void;
  pollsOpen: boolean;
  openPollCount: number;
  onTogglePolls: () => void;
  /** breakout rooms (Module 6): host-only button + panel state */
  breakoutOpen: boolean;
  canManageBreakouts: boolean;
  onToggleBreakouts: () => void;
  /** recording (Module 6): the REC badge state, and the host-only toggle */
  isRecording: boolean;
  canRecord: boolean;
  onToggleRecording: () => void;
  /** layout menu: the sidebar is open, and the toggle. The menu
   *  itself lives in CallPage (a side panel like StatsPanel); this
   *  button only opens and closes it. Full screen moved out of this
   *  bar entirely — it is a header button now (see CallPage). */
  layoutMenuOpen: boolean;
  onToggleLayoutMenu: () => void;
  /** device selection: the live device ids from the call slice, and
   *  the engine switchers (replaceTrack; the switch promises reject
   *  when the new device cannot be captured) */
  micDeviceId?: string;
  cameraDeviceId?: string;
  audioOutputDeviceId?: string;
  onSwitchMicrophone: (deviceId: string) => Promise<void>;
  onSwitchCamera: (deviceId: string) => Promise<void>;
  onSelectAudioOutput: (deviceId: string) => void;
  onLeave: () => void;
}

const Controls = ({
  micOn,
  camOn,
  sharingScreen,
  chatOpen,
  unread,
  dmUnread = 0,
  peopleOpen,
  onToggleMic,
  onToggleCamera,
  onToggleScreen,
  onToggleChat,
  onTogglePeople,
  onSendReaction,
  reactionsPaused = false,
  handRaised,
  onToggleHandRaise,
  subtitlesOn,
  subtitleSource,
  subtitleTarget,
  onToggleSubtitles,
  onSubtitlePairChange,
  translatedVoiceOn,
  onToggleTranslatedVoice,
  whiteboardOpen,
  onToggleWhiteboard,
  pollsOpen,
  openPollCount,
  onTogglePolls,
  breakoutOpen,
  canManageBreakouts,
  onToggleBreakouts,
  isRecording,
  canRecord,
  onToggleRecording,
  layoutMenuOpen,
  onToggleLayoutMenu,
  micDeviceId,
  cameraDeviceId,
  audioOutputDeviceId,
  onSwitchMicrophone,
  onSwitchCamera,
  onSelectAudioOutput,
  onLeave,
}: ControlsProps) => {
  const [reactions, setReactions] = useState(false);
  // Device picker: which popover is open (mic popover also holds the
  // Speaker section), the enumerated devices, and whether a switch
  // is in flight (the picker is disabled until it lands, so two
  // tracks are never live at once).
  const [deviceMenu, setDeviceMenu] = useState<"mic" | "cam" | null>(null);
  const [devices, setDevices] = useState<DeviceLists>({
    audioInputs: [],
    videoInputs: [],
    audioOutputs: [],
  });
  const [switching, setSwitching] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);

  const refreshDevices = useCallback(async () => {
    setDevices(await listMediaDevices());
  }, []);

  // Lists refresh on mount and whenever a device is plugged in or
  // removed while the bar is up.
  useEffect(() => {
    void refreshDevices();
    const onChange = () => {
      void refreshDevices();
    };
    navigator.mediaDevices?.addEventListener("devicechange", onChange);
    return () => {
      navigator.mediaDevices?.removeEventListener("devicechange", onChange);
    };
  }, [refreshDevices]);

  // Close the device popover on Escape or a click outside the bar.
  useEffect(() => {
    if (!deviceMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDeviceMenu(null);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setDeviceMenu(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [deviceMenu]);

  const openDeviceMenu = (which: "mic" | "cam") => {
    void refreshDevices();
    setDeviceMenu((current) => (current === which ? null : which));
  };

  // A failed switch leaves the menu open so another device can be tried.
  const chooseDevice = async (kind: "mic" | "cam", device: DeviceOption) => {
    if (switching) return;
    setSwitching(true);
    try {
      if (kind === "mic") await onSwitchMicrophone(device.deviceId);
      else await onSwitchCamera(device.deviceId);
      setDeviceMenu(null);
    } catch {
      /* keep the menu open for another try */
    } finally {
      setSwitching(false);
    }
  };

  const chooseSpeaker = (device: DeviceOption) => {
    onSelectAudioOutput(device.deviceId);
    setDeviceMenu(null);
  };

  // The live device, for the checkmark: the stored choice when it is
  // still plugged in, else the browser default, else the first device.
  const activeMicId = pickStoredOrDefault(devices.audioInputs, micDeviceId)?.deviceId;
  const activeCamId = pickStoredOrDefault(devices.videoInputs, cameraDeviceId)?.deviceId;
  const activeSpeakerId = pickStoredOrDefault(
    devices.audioOutputs,
    audioOutputDeviceId,
  )?.deviceId;

  // Drive the visuals from the real call state, not local toggles.
  const mute = !micOn;
  const videoOff = !camOn;
  const subtitlePair =
    SUBTITLE_PAIRS.find((p) => p.source === subtitleSource && p.target === subtitleTarget) ??
    SUBTITLE_PAIRS[0];

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3 }}
      exit={{ opacity: 0, scale: 0 }}
      className="absolute bottom-4 w-full flex justify-center items-center px-2"
    >
      {/* Relative wrapper: anchors the emoji panel and the device
          popovers without clipping them. */}
      <div ref={barRef} className="relative w-fit max-w-full">
        <AnimatePresence>
          {deviceMenu && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="absolute left-0 bottom-full z-10 mb-2 w-72 max-w-[calc(100vw-2rem)] rounded-3xl bg-zinc-900 p-3 shadow-2xl shadow-black/50 ring-1 ring-white/10"
            >
              {deviceMenu === "mic" ? (
                <>
                  <DeviceSection
                    title="Microphone"
                    devices={devices.audioInputs}
                    activeId={activeMicId}
                    disabled={switching}
                    onChoose={(d) => void chooseDevice("mic", d)}
                  />
                  {supportsAudioOutput() && (
                    <DeviceSection
                      title="Speaker"
                      devices={devices.audioOutputs}
                      activeId={activeSpeakerId}
                      disabled={false}
                      onChoose={chooseSpeaker}
                    />
                  )}
                </>
              ) : (
                <DeviceSection
                  title="Camera"
                  devices={devices.videoInputs}
                  activeId={activeCamId}
                  disabled={switching}
                  onChoose={(d) => void chooseDevice("cam", d)}
                />
              )}
              {switching && (
                <p className="px-2 pt-1 text-xs font-semibold text-zinc-400">Switching…</p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {reactions && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="absolute inset-x-0 -top-16 z-10 p-3 sm:p-4 rounded-t-4xl bg-black/20"
            >
              <div className="flex items-center gap-3 overflow-x-auto">
                {REACTION_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    title={"Send " + emoji + " reaction"}
                    onClick={() => {
                      if (reactionsPaused) return;
                      onSendReaction(emoji);
                      setReactions(false);
                    }}
                    className="h-8 w-8 shrink-0 flex items-center justify-center bg-white/10 hover:bg-black/40 rounded-full cursor-pointer scale-130"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Scrolls horizontally on narrow screens so all 9 buttons stay reachable. */}
        <div className="max-w-full overflow-x-auto">
          <div
            className={`p-2 sm:p-4 w-fit flex gap-2 sm:gap-4 items-center bg-black/20 backdrop-blur-xs text-white shadow-2xs shadow-white/10 border-t border-white/5 ${reactions ? "rounded-b-4xl" : "rounded-full"}`}
          >
            <div
              className={`pr-1 sm:pr-2 w-fit flex items-center justify-center rounded-full gap-1 sm:gap-2 ${mute ? "bg-red-700 hover:bg-red-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              <button
                onClick={onToggleMic}
                title={mute ? "Unmute microphone" : "Mute microphone"}
                className={`p-3 sm:p-4 rounded-full cursor-pointer ${mute ? "bg-red-500 hover:bg-red-600" : "bg-black/50 hover:bg-white/20"}`}
              >
                {mute ? <MicOff size={20} /> : <Mic size={20} />}
              </button>
              <button
                type="button"
                onClick={() => openDeviceMenu("mic")}
                title="Choose microphone and speaker"
                aria-label="Choose microphone and speaker"
                aria-expanded={deviceMenu === "mic"}
                className="p-2 rounded-full cursor-pointer bg-black/50 hover:bg-white/20"
              >
                <ChevronDown size={16} />
              </button>
            </div>

            <div
              className={`pr-1 sm:pr-2 w-fit flex items-center justify-center rounded-full gap-1 sm:gap-2 ${videoOff ? "bg-red-700 hover:bg-red-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              <button
                onClick={onToggleCamera}
                title={videoOff ? "Turn camera on" : "Turn camera off"}
                className={`p-3 sm:p-4 rounded-full cursor-pointer ${videoOff ? "bg-red-500 hover:bg-red-600" : "bg-black/50 hover:bg-white/20"}`}
              >
                {videoOff ? <VideoOff size={20} /> : <Video size={20} />}
              </button>
              <button
                type="button"
                onClick={() => openDeviceMenu("cam")}
                title="Choose camera"
                aria-label="Choose camera"
                aria-expanded={deviceMenu === "cam"}
                className="p-2 rounded-full cursor-pointer bg-black/50 hover:bg-white/20"
              >
                <ChevronDown size={16} />
              </button>
            </div>

            <button
              onClick={onToggleScreen}
              title={sharingScreen ? "Stop sharing screen" : "Share screen"}
              className={`p-3 sm:p-4 rounded-full cursor-pointer ${sharingScreen ? "bg-sky-600 hover:bg-sky-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              <MonitorUp size={20} />
            </button>

            <button
              className={`p-3 sm:p-4 rounded-full cursor-pointer ${reactions ? "bg-amber-800 hover:bg-yellow-800" : "bg-white/10 hover:bg-black/40"}`}
              onClick={() => setReactions(!reactions)}
              disabled={reactionsPaused}
              title={reactionsPaused ? "Reactions are paused by the teacher" : "Send a reaction"}
            >
              <FaceSlightlySmiling size={20} />
            </button>

            <button
              onClick={onToggleHandRaise}
              title={handRaised ? "Lower hand" : "Raise hand"}
              className={`p-3 sm:p-4 rounded-full cursor-pointer ${handRaised ? "bg-sky-600 hover:bg-sky-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              <Hand size={20} />
            </button>

            <button
              onClick={() => onToggleSubtitles(!subtitlesOn)}
              title={
                subtitlesOn
                  ? "Turn live subtitles off"
                  : "Turn live subtitles on (" +
                    subtitlePair.sourceName +
                    " speech to " +
                    subtitlePair.targetName +
                    ")"
              }
              className={`p-3 sm:p-4 rounded-full cursor-pointer ${subtitlesOn ? "bg-emerald-600 hover:bg-emerald-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              {subtitlesOn ? <Captions size={20} /> : <CaptionsOff size={20} />}
            </button>

            {subtitlesOn && (
              <select
                value={subtitleSource + "-" + subtitleTarget}
                onChange={(e) => {
                  const pair = SUBTITLE_PAIRS.find(
                    (p) => p.source + "-" + p.target === e.target.value,
                  );
                  if (pair) onSubtitlePairChange(pair.source, pair.target);
                }}
                title="Subtitle language"
                className="cursor-pointer rounded-full bg-white/10 px-3 py-3 text-sm font-semibold text-white outline-none hover:bg-black/40"
              >
                {SUBTITLE_PAIRS.map((p) => (
                  <option
                    key={p.source + "-" + p.target}
                    value={p.source + "-" + p.target}
                    className="text-zinc-900"
                  >
                    {p.sourceName} to {p.targetName}
                  </option>
                ))}
              </select>
            )}

            <button
              onClick={onToggleTranslatedVoice}
              title={translatedVoiceOn ? "Hear the original audio" : "Hear the translated " + subtitlePair.targetName + " voice"}
              className={`p-3 sm:p-4 rounded-full cursor-pointer ${translatedVoiceOn ? "bg-indigo-600 hover:bg-indigo-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              <Ear size={20} />
            </button>

            <button
              onClick={onToggleChat}
              title={chatOpen ? "Close chat" : "Open chat"}
              className={`relative p-3 sm:p-4 rounded-full cursor-pointer ${chatOpen ? "bg-blue-600 hover:bg-blue-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              {chatOpen ? <X size={20} /> : <MessageCircle size={20} />}
              {!chatOpen && unread > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1 text-[11px] font-bold text-zinc-900">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </button>

            <button
              onClick={onTogglePolls}
              title={pollsOpen ? "Close polls" : "Open polls"}
              className={`relative p-3 sm:p-4 rounded-full cursor-pointer ${pollsOpen ? "bg-fuchsia-600 hover:bg-fuchsia-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              <BarChart3 size={20} />
              {!pollsOpen && openPollCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1 text-[11px] font-bold text-zinc-900">
                  {openPollCount > 99 ? "99+" : openPollCount}
                </span>
              )}
            </button>

            {canManageBreakouts && (
              <button
                onClick={onToggleBreakouts}
                title={breakoutOpen ? "Close breakout rooms" : "Open breakout rooms"}
                className={`p-3 sm:p-4 rounded-full cursor-pointer ${breakoutOpen ? "bg-violet-600 hover:bg-violet-800" : "bg-white/10 hover:bg-black/40"}`}
              >
                <Split size={20} />
              </button>
            )}

            <button
              onClick={onTogglePeople}
              title={peopleOpen ? "Close people" : "Open people"}
              className={`relative p-3 sm:p-4 rounded-full cursor-pointer ${peopleOpen ? "bg-sky-600 hover:bg-sky-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              <Users size={20} />
              {dmUnread > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-600 px-1 text-[11px] font-bold text-white">
                  {dmUnread > 99 ? "99+" : dmUnread}
                </span>
              )}
            </button>

            <button
              onClick={onToggleLayoutMenu}
              title={layoutMenuOpen ? "Close layout menu" : "Change layout"}
              aria-label={layoutMenuOpen ? "Close layout menu" : "Layout menu"}
              className={`p-3 sm:p-4 rounded-full cursor-pointer ${layoutMenuOpen ? "bg-purple-600 hover:bg-purple-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              <LayoutGrid size={20} />
            </button>

            <button
              onClick={onToggleWhiteboard}
              title={whiteboardOpen ? "Close whiteboard" : "Open whiteboard"}
              className={`p-3 sm:p-4 rounded-full cursor-pointer ${whiteboardOpen ? "bg-sky-600 hover:bg-sky-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              <Pen size={20} />
            </button>

            {canRecord && (
              <button
                onClick={onToggleRecording}
                title={isRecording ? "Stop recording" : "Start recording"}
                className={`p-3 sm:p-4 rounded-full cursor-pointer ${isRecording ? "bg-red-600 hover:bg-red-800" : "bg-white/10 hover:bg-black/40"}`}
              >
                <Circle size={20} fill={isRecording ? "currentColor" : "none"} />
              </button>
            )}

            <button
              onClick={onLeave}
              title="Leave call"
              className="px-5 py-3 sm:px-8 sm:py-4 bg-red-600 hover:bg-red-800 rounded-full cursor-pointer"
            >
              <Phone size={20} className="rotate-135" />
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
};

/** One labelled list inside a device popover, with a checkmark on
 *  the active device. */
function DeviceSection({
  title,
  devices,
  activeId,
  disabled,
  onChoose,
}: {
  title: string;
  devices: DeviceOption[];
  activeId?: string;
  disabled: boolean;
  onChoose: (device: DeviceOption) => void;
}) {
  return (
    <div className="py-1">
      <p className="px-2 pb-1 text-xs font-bold tracking-wide text-zinc-400 uppercase">
        {title}
      </p>
      {devices.length === 0 ? (
        <p className="px-2 py-1.5 text-sm text-zinc-500">
          {"No " + title.toLowerCase() + " found"}
        </p>
      ) : (
        devices.map((d) => (
          <button
            key={d.deviceId}
            type="button"
            disabled={disabled}
            onClick={() => onChoose(d)}
            className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm text-white hover:bg-white/10 disabled:opacity-50"
          >
            <span className="min-w-0 flex-1 truncate">{d.label}</span>
            {d.deviceId === activeId && (
              <Check size={16} className="shrink-0 text-emerald-400" />
            )}
          </button>
        ))
      )}
    </div>
  );
}

export default Controls;
