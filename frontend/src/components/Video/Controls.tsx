import type { CameraEffect } from "../../call/cameraEffects.ts";
import {
  BarChart3,
  Captions,
  Check,
  ChevronDown,
  Circle,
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
  Ellipsis,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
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
  canUseMic: boolean;
  canUseCamera: boolean;
  cameraEffect: CameraEffect;
  onCameraEffect: (effect: CameraEffect) => Promise<void>;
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
  onToggleQuestions: () => void;
  questionsOpen: boolean;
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
  canUseMic,
  canUseCamera,
  cameraEffect,
  onCameraEffect,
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
  onToggleQuestions,
  questionsOpen,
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
  // Device picker: which popover is open (mic popover also holds the
  // Speaker section), the enumerated devices, and whether a switch
  // is in flight (the picker is disabled until it lands, so two
  // tracks are never live at once).
  const [menu, setMenu] = useState<"mic" | "cam" | "language" | "more" | "reactions" | null>(null);
  const [devices, setDevices] = useState<DeviceLists>({
    audioInputs: [],
    videoInputs: [],
    audioOutputs: [],
  });
  const [cameraEffectError, setCameraEffectError] = useState("");
  const [switching, setSwitching] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  const refreshDevices = useCallback(async () => {
    setDevices(await listMediaDevices());
  }, []);

  // Opening a device menu loads the list. Refresh if the hardware changes.
  useEffect(() => {
    const onChange = () => {
      void refreshDevices();
    };
    navigator.mediaDevices?.addEventListener("devicechange", onChange);
    return () => {
      navigator.mediaDevices?.removeEventListener("devicechange", onChange);
    };
  }, [refreshDevices]);

  // Close the popover on Escape or a click outside the bar.
  useEffect(() => {
    if (!menu) return;
    popoverRef.current?.querySelector<HTMLElement>("button:not(:disabled), input, select")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenu(null);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setMenu(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [menu]);

  const openDeviceMenu = (which: "mic" | "cam") => {
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    void refreshDevices();
    setMenu((current) => (current === which ? null : which));
  };

  // A failed switch leaves the menu open so another device can be tried.
  const chooseDevice = async (kind: "mic" | "cam", device: DeviceOption) => {
    if (switching) return;
    setSwitching(true);
    try {
      if (kind === "mic") await onSwitchMicrophone(device.deviceId);
      else await onSwitchCamera(device.deviceId);
      setMenu(null);
      triggerRef.current?.focus();
    } catch {
      /* keep the menu open for another try */
    } finally {
      setSwitching(false);
    }
  };

  const chooseSpeaker = (device: DeviceOption) => {
    onSelectAudioOutput(device.deviceId);
    setMenu(null);
    triggerRef.current?.focus();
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

  const toggleMenu = (next: "language" | "more") => {
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMenu((current) => current === next ? null : next);
  };

  const runTool = (action: () => void) => {
    setMenu(null);
    triggerRef.current?.focus();
    action();
  };

  return (
    <div ref={barRef} className="relative z-30 flex justify-center border-t border-line bg-surface px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4">
      <AnimatePresence>
        {menu && (
          <motion.div
            key={menu}
            ref={popoverRef}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="absolute bottom-full right-2 mb-2 max-h-[min(55dvh,26rem)] w-72 max-w-[calc(100%-1rem)] overflow-auto rounded-panel border border-line bg-surface p-3 shadow-2xl sm:right-auto"
          >
            {menu === "mic" && (
              <>
                <DeviceSection title="Microphone" devices={devices.audioInputs} activeId={activeMicId} disabled={switching} onChoose={(d) => void chooseDevice("mic", d)} />
                {supportsAudioOutput() && (
                  <DeviceSection title="Speaker" devices={devices.audioOutputs} activeId={activeSpeakerId} disabled={false} onChoose={chooseSpeaker} />
                )}
              </>
            )}
            {menu === "cam" && (
              <DeviceSection title="Camera" devices={devices.videoInputs} activeId={activeCamId} disabled={switching} onChoose={(d) => void chooseDevice("cam", d)} />
            )}
            {menu === "cam" && (
              <label className="mt-3 block space-y-2 border-t border-line pt-3 text-sm font-semibold">
                Background effect
                <select value={cameraEffect} disabled={switching} onChange={async (event) => {
                  const effect = event.target.value as CameraEffect;
                  setSwitching(true);
                  setCameraEffectError("");
                  try {
                    await onCameraEffect(effect);
                  } catch (failure) {
                    setCameraEffectError(failure instanceof Error ? failure.message : "Couldn’t apply the effect.");
                  } finally {
                    setSwitching(false);
                  }
                }} className="ui-field">
                  <option value="none">None</option>
                  <option value="teal">Green screen · Teal</option>
                  <option value="slate">Green screen · Slate</option>
                </select>
                <span className="block text-xs font-normal text-muted">Use a plain green backdrop. Preview the effect on your own tile.</span>
                {cameraEffectError && <span role="alert" className="block text-xs text-danger">{cameraEffectError}</span>}
              </label>
            )}
            {switching && (menu === "mic" || menu === "cam") && (
              <p className="px-2 pt-1 text-xs font-semibold text-muted" role="status">Switching…</p>
            )}
            {menu === "language" && (
              <fieldset className="space-y-3">
                <legend className="mb-2 px-1 text-sm font-bold">Class language</legend>
                <label className="flex items-center justify-between rounded-xl bg-soft px-3 py-2.5 text-sm">
                  Live subtitles
                  <input type="checkbox" className="size-4 accent-accent" checked={subtitlesOn} onChange={(event) => onToggleSubtitles(event.target.checked)} />
                </label>
                {subtitlesOn && (
                  <label className="block px-1 text-sm text-secondary">
                    Subtitle language
                    <select
                      value={subtitleSource + "-" + subtitleTarget}
                      onChange={(event) => {
                        const pair = SUBTITLE_PAIRS.find((item) => item.source + "-" + item.target === event.target.value);
                        if (pair) onSubtitlePairChange(pair.source, pair.target);
                      }}
                      className="ui-field mt-1.5"
                    >
                      {SUBTITLE_PAIRS.map((pair) => (
                        <option key={pair.source + "-" + pair.target} value={pair.source + "-" + pair.target}>
                          {pair.sourceName} to {pair.targetName}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="flex items-center justify-between gap-2 rounded-xl bg-soft px-3 py-2.5 text-sm">
                  Hear translated {subtitlePair.targetName} audio
                  <input type="checkbox" className="size-4 shrink-0 accent-accent" checked={translatedVoiceOn} onChange={onToggleTranslatedVoice} />
                </label>
              </fieldset>
            )}
            {menu === "reactions" && (
              <>
                <p className="mb-2 px-1 text-sm font-bold">Send a reaction</p>
                <div className="flex flex-wrap gap-1">
                  {REACTION_EMOJIS.map((emoji) => (
                    <button key={emoji} type="button" aria-label={"Send " + emoji + " reaction"} disabled={reactionsPaused} className="grid size-10 place-items-center rounded-xl bg-soft text-lg hover:bg-hover disabled:opacity-50" onClick={() => runTool(() => onSendReaction(emoji))}>
                      {emoji}
                    </button>
                  ))}
                </div>
              </>
            )}
            {menu === "more" && (
              <div className="grid gap-0.5">
                <p className="px-2 pb-1 text-sm font-bold">Class tools</p>
                {canUseCamera && <ToolAction className="md:hidden" icon={<MonitorUp size={17} />} onClick={() => runTool(onToggleScreen)}>{sharingScreen ? "Stop sharing" : "Share screen"}</ToolAction>}
                <ToolAction className="md:hidden" icon={<Users size={17} />} onClick={() => runTool(onTogglePeople)}>{peopleOpen ? "Close people" : "People"}{dmUnread > 0 ? ` (${dmUnread})` : ""}</ToolAction>
                <ToolAction className="md:hidden" icon={<MessageCircle size={17} />} onClick={() => runTool(onToggleChat)}>{chatOpen ? "Close chat" : "Chat"}{unread > 0 ? ` (${unread})` : ""}</ToolAction>
                <ToolAction className="md:hidden" icon={<Captions size={17} />} onClick={() => setMenu("language")}>Language</ToolAction>
                <ToolAction icon={<MessageCircle size={17} />} onClick={() => runTool(onToggleQuestions)}>{questionsOpen ? "Close Q&A" : "Q&A"}</ToolAction>
                <ToolAction icon={<BarChart3 size={17} />} onClick={() => runTool(onTogglePolls)}>{pollsOpen ? "Close polls" : "Polls"}{openPollCount > 0 ? ` (${openPollCount} open)` : ""}</ToolAction>
                <ToolAction icon={<Pen size={17} />} onClick={() => runTool(onToggleWhiteboard)}>{whiteboardOpen ? "Close whiteboard" : "Whiteboard"}</ToolAction>
                <ToolAction icon={<FaceSlightlySmiling size={17} />} disabled={reactionsPaused} onClick={() => setMenu("reactions")}>{reactionsPaused ? "Reactions paused" : "Send a reaction"}</ToolAction>
                <ToolAction icon={<LayoutGrid size={17} />} onClick={() => runTool(onToggleLayoutMenu)}>{layoutMenuOpen ? "Close layout" : "Change layout"}</ToolAction>
                {canManageBreakouts && <ToolAction icon={<Split size={17} />} onClick={() => runTool(onToggleBreakouts)}>{breakoutOpen ? "Close breakout panel" : "Breakout rooms"}</ToolAction>}
                {canRecord && <ToolAction icon={<Circle size={17} fill={isRecording ? "currentColor" : "none"} />} onClick={() => runTool(onToggleRecording)}>{isRecording ? "Stop recording" : "Start recording"}</ToolAction>}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex max-w-full flex-wrap items-center justify-center gap-1 sm:gap-2" role="group" aria-label="Call controls">
        <div className="flex items-center rounded-xl border border-line bg-soft">
          <ControlButton label="Mic" disabled={!canUseMic} title={!canUseMic ? "Only presenters can use a microphone" : mute ? "Unmute microphone" : "Mute microphone"} active={mute} onClick={onToggleMic}>{mute ? <MicOff size={18} /> : <Mic size={18} />}</ControlButton>
          <button type="button" onClick={() => openDeviceMenu("mic")} aria-expanded={menu === "mic"} title="Audio devices" aria-label="Audio devices" className="grid h-10 w-7 place-items-center rounded-lg hover:bg-hover"><ChevronDown size={14} /></button>
        </div>
        {canUseCamera && <div className="flex items-center rounded-xl border border-line bg-soft">
          <ControlButton label="Camera" title={videoOff ? "Turn camera on" : "Turn camera off"} active={videoOff} onClick={onToggleCamera}>{videoOff ? <VideoOff size={18} /> : <Video size={18} />}</ControlButton>
          <button type="button" onClick={() => openDeviceMenu("cam")} aria-expanded={menu === "cam"} title="Camera devices" aria-label="Camera devices" className="grid h-10 w-7 place-items-center rounded-lg hover:bg-hover"><ChevronDown size={14} /></button>
        </div>}

        {canUseCamera && <ControlButton className="max-md:hidden" label="Share" title={sharingScreen ? "Stop sharing screen" : "Share screen"} active={sharingScreen} onClick={onToggleScreen}><MonitorUp size={18} /></ControlButton>}
        <ControlButton label="Raise hand" title={handRaised ? "Lower hand" : "Raise hand"} active={handRaised} onClick={onToggleHandRaise}><Hand size={18} /></ControlButton>
        <ControlButton className="max-md:hidden" label="People" active={peopleOpen} count={dmUnread} onClick={onTogglePeople}><Users size={18} /></ControlButton>
        <ControlButton className="max-md:hidden" label="Chat" active={chatOpen} count={chatOpen ? 0 : unread} onClick={onToggleChat}><MessageCircle size={18} /></ControlButton>
        <ControlButton className="max-md:hidden" label="Language" expanded={menu === "language"} onClick={() => toggleMenu("language")}><Captions size={18} /></ControlButton>
        <ControlButton label="More" title="More class tools" expanded={menu === "more"} count={openPollCount} mobileCount={openPollCount + dmUnread + (chatOpen ? 0 : unread)} onClick={() => toggleMenu("more")}><Ellipsis size={20} /></ControlButton>
        <ControlButton label="Leave" title="Leave call" className="bg-danger-fill text-on-accent hover:bg-danger-hover" onClick={onLeave}><Phone size={17} className="rotate-135" /></ControlButton>
      </div>
    </div>
  );
};

function ControlButton({ children, label, title = label, active, expanded, count = 0, mobileCount, disabled, onClick, className = "" }: {
  children: ReactNode;
  label: string;
  title?: string;
  disabled?: boolean;
  active?: boolean;
  expanded?: boolean;
  count?: number;
  mobileCount?: number;
  onClick: () => void;
  className?: string;
}) {
  const badgeClass = "absolute -right-0.5 -top-1 min-w-4 rounded-full bg-accent px-1 py-0.5 text-center text-[10px] leading-3 text-on-accent";
  return (
    <button
      type="button"
      title={title}
      aria-label={(mobileCount ?? count) > 0 ? `${title} (${mobileCount ?? count})` : title}
      aria-pressed={active}
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
      className={`relative inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold transition-colors hover:bg-hover disabled:opacity-50 sm:px-3 ${active || expanded ? "bg-hover text-accent-text" : ""} ${className}`}
    >
      {children}
      <span className={label === "Leave" ? "max-[350px]:sr-only" : "max-lg:sr-only"}>{label}</span>
      {count > 0 && <span aria-hidden="true" className={`${badgeClass} ${mobileCount === undefined ? "" : "max-md:hidden"}`}>{count > 99 ? "99+" : count}</span>}
      {mobileCount !== undefined && mobileCount > 0 && <span aria-hidden="true" className={`${badgeClass} md:hidden`}>{mobileCount > 99 ? "99+" : mobileCount}</span>}
    </button>
  );
}

function ToolAction({ icon, children, onClick, disabled, className = "" }: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm hover:bg-soft disabled:opacity-50 ${className}`}>
      {icon}
      <span>{children}</span>
    </button>
  );
}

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
      <p className="px-2 pb-1 text-xs font-bold tracking-wide text-muted uppercase">
        {title}
      </p>
      {devices.length === 0 ? (
        <p className="px-2 py-1.5 text-sm text-muted">
          {"No " + title.toLowerCase() + " found"}
        </p>
      ) : (
        devices.map((d) => (
          <button
            key={d.deviceId}
            type="button"
            disabled={disabled}
            onClick={() => onChoose(d)}
            className="flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm text-ink hover:bg-soft disabled:opacity-50"
          >
            <span className="min-w-0 flex-1 truncate">{d.label}</span>
            {d.deviceId === activeId && (
              <Check size={16} className="shrink-0 text-accent-text" />
            )}
          </button>
        ))
      )}
    </div>
  );
}

export default Controls;
