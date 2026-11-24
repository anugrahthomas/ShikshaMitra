import {
  Captions,
  CaptionsOff,
  ChevronUp,
  Ear,
  Ellipsis,
  EllipsisVertical,
  FaceSlightlySmiling,
  Hand,
  MessageCircle,
  MessageCircleOff,
  Mic,
  MicOff,
  MonitorUp,
  Phone,
  Video,
  VideoOff,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import {
  REACTION_EMOJIS,
  SUBTITLE_PAIRS,
  type ReactionEmoji,
} from "../../call/protocol.ts";

export interface ControlsProps {
  micOn: boolean;
  camOn: boolean;
  sharingScreen: boolean;
  chatOpen: boolean;
  unread: number;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleScreen: () => void;
  onToggleChat: () => void;
  onSendReaction: (emoji: ReactionEmoji) => void;
  handRaised: boolean;
  onToggleHandRaise: () => void;
  subtitlesOn: boolean;
  subtitleSource: string;
  subtitleTarget: string;
  onToggleSubtitles: (on: boolean) => void;
  onSubtitlePairChange: (source: string, target: string) => void;
  translatedVoiceOn: boolean;
  onToggleTranslatedVoice: () => void;
  onLeave: () => void;
}

const Controls = ({
  micOn,
  camOn,
  sharingScreen,
  chatOpen,
  unread,
  onToggleMic,
  onToggleCamera,
  onToggleScreen,
  onToggleChat,
  onSendReaction,
  handRaised,
  onToggleHandRaise,
  subtitlesOn,
  subtitleSource,
  subtitleTarget,
  onToggleSubtitles,
  onSubtitlePairChange,
  translatedVoiceOn,
  onToggleTranslatedVoice,
  onLeave,
}: ControlsProps) => {
  const [reactions, setReactions] = useState(false);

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
      {/* Relative wrapper: anchors the emoji panel without clipping it. */}
      <div className="relative w-fit max-w-full">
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
              className={`pl-2 sm:pl-4 w-fit flex items-center justify-center rounded-full gap-1 sm:gap-2 ${mute ? "bg-red-700 hover:bg-red-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              <button className="cursor-pointer">
                <Ellipsis size={20} />
                {/* <AudioLines /> */}
              </button>
              {/* <ChevronUp /> */}
              {/* <ChevronDown /> */}
              <button
                onClick={onToggleMic}
                title={mute ? "Unmute microphone" : "Mute microphone"}
                className={`p-3 sm:p-4 rounded-full cursor-pointer ${mute ? "bg-red-500 hover:bg-red-600" : "bg-black/50 hover:bg-white/20"}`}
              >
                {mute ? <MicOff size={20} /> : <Mic size={20} />}
              </button>
            </div>

            <div
              className={`pl-2 sm:pl-4 w-fit flex items-center justify-center rounded-full gap-1 sm:gap-2 ${videoOff ? "bg-red-700 hover:bg-red-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              <button className="cursor-pointer">
                <ChevronUp size={18} />
              </button>
              {/* <ChevronDown /> */}
              <button
                onClick={onToggleCamera}
                title={videoOff ? "Turn camera on" : "Turn camera off"}
                className={`p-3 sm:p-4 rounded-full cursor-pointer ${videoOff ? "bg-red-500 hover:bg-red-600" : "bg-black/50 hover:bg-white/20"}`}
              >
                {videoOff ? <VideoOff size={20} /> : <Video size={20} />}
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
              className={`p-3 sm:p-4 rounded-full cursor-pointer ${translatedVoiceOn ? "bg-sky-600 hover:bg-sky-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              <Ear size={20} />
            </button>

            <button
              onClick={onToggleChat}
              title={chatOpen ? "Close chat" : "Open chat"}
              className={`relative p-3 sm:p-4 rounded-full cursor-pointer ${chatOpen ? "bg-sky-600 hover:bg-sky-800" : "bg-white/10 hover:bg-black/40"}`}
            >
              {!chatOpen ? <MessageCircleOff size={20} /> : <MessageCircle size={20} />}
              {chatOpen && unread > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1 text-[11px] font-bold text-zinc-900">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </button>

            <button className="px-1.5 py-3 sm:px-2 sm:py-4 rounded-full bg-white/10 hover:bg-black/40 cursor-pointer">
              <EllipsisVertical size={20} />
            </button>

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

export default Controls;
