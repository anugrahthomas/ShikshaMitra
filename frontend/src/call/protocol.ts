import type { types as mc } from "mediasoup-client";

/** Mirror of the media-service signaling protocol (see its README). */

export type MediaKind = "audio" | "video";

export interface ServerProducerInfo {
  producerId: string;
  socketId: string;
  kind: MediaKind;
  name: string;
  source?: string;
  /** current mute state, so late joiners render it correctly */
  paused?: boolean;
  /** absolute avatar URL of the producing peer, if they set one */
  avatarUrl?: string;
}

export interface PeerInfo {
  socketId: string;
  name: string;
  /** absolute avatar URL of the peer, if they set one */
  avatarUrl?: string;
}

export interface JoinAck {
  ok: boolean;
  error?: string;
  routerRtpCapabilities?: mc.RtpCapabilities;
  producers?: ServerProducerInfo[];
  peers?: PeerInfo[];
}

export interface TransportParams {
  id: string;
  iceParameters: mc.IceParameters;
  iceCandidates: mc.IceCandidate[];
  dtlsParameters: mc.DtlsParameters;
}

export interface ConsumeAck {
  ok: boolean;
  error?: string;
  id?: string;
  kind?: MediaKind;
  rtpParameters?: mc.RtpParameters;
}

export interface ChatMessageIn {
  socketId: string;
  name: string;
  text: string;
  at: number;
  /** present when the message carries a shared file */
  file?: ChatFileAttachment;
}

/** A file shared in the room chat. `url` is the gateway path
 *  (/api/media/chat-files/<id>); prefix it with the media base URL. */
export interface ChatFileAttachment {
  id: string;
  name: string;
  size: number;
  mime: string;
  url: string;
}

/** The emoji set in the Controls reaction tray — the server allowlists these. */
export const REACTION_EMOJIS = ["👍", "👎", "👏", "😂", "🥲", "😭", "🥳", "🥰", "😡", "☠️"] as const;

export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export interface ReactionIn {
  socketId: string;
  name: string;
  emoji: string;
  at: number;
}

export interface HandRaiseIn {
  socketId: string;
  name: string;
  raised: boolean;
  at: number;
}

/**
 * Live subtitles: the pairs the AI service supports, English and Hindi
 * in both directions. Milestone 5 adds language detection and pa->en;
 * the selector renders this list.
 */
export const SUBTITLE_PAIRS = [
  { source: "en", target: "hi", sourceName: "English", targetName: "Hindi" },
  { source: "hi", target: "en", sourceName: "Hindi", targetName: "English" },
] as const;

export interface SubtitleSegment {
  start: number;
  end: number;
  text: string;
}

export interface SubtitleIn {
  id: string;
  socketId: string;
  name: string;
  original: string;
  translated: string;
  language: string | null;
  segments: SubtitleSegment[];
  source: string;
  target: string;
  at: number;
}

export interface SubtitleAudioIn {
  id: string;
  socketId: string;
  name: string;
  /** raw WAV bytes from the AI service (Piper), as received over Socket.IO */
  audio: ArrayBuffer;
  at: number;
}
