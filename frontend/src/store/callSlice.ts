import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { ChatFileAttachment } from "../call/protocol.ts";

/**
 * Serializable call UI state. Everything non-serialisable (socket, Device,
 * transports, producers, consumers, MediaStreams) lives in the CallEngine
 * (src/call/engine.ts) and the stream registry (src/call/streams.ts);
 * the engine dispatches these actions as the call evolves.
 */

export type CallStatus = "idle" | "joining" | "connected" | "failed";

export interface PeerState {
  socketId: string;
  name: string;
  avatarUrl?: string;
  camProducerId?: string;
  camMuted: boolean;
  screenProducerId?: string;
  audioProducerId?: string;
  audioMuted: boolean;
  speaking: boolean;
  handRaised: boolean;
}

export interface ChatMessageState {
  id: string;
  socketId: string;
  name: string;
  text: string;
  at: number;
  mine: boolean;
  /** present when the message carries a shared file */
  file?: ChatFileAttachment;
}

export interface ReactionState {
  id: string;
  socketId: string;
  name: string;
  emoji: string;
  at: number;
  mine: boolean;
}

export interface SubtitleState {
  id: string;
  socketId: string;
  name: string;
  original: string;
  translated: string;
  language: string | null;
  source: string;
  target: string;
  at: number;
  mine: boolean;
}

interface CallState {
  status: CallStatus;
  error: string | null;
  roomId: string;
  socketId: string;
  micOn: boolean;
  camOn: boolean;
  sharingScreen: boolean;
  localSpeaking: boolean;
  peers: PeerState[];
  chat: ChatMessageState[];
  unread: number;
  chatOpen: boolean;
  reactions: ReactionState[];
  handRaised: boolean;
  subtitles: SubtitleState[];
  subtitlesOn: boolean;
  subtitleSource: string;
  subtitleTarget: string;
  translatedVoiceOn: boolean;
  playingTranslated: boolean;
}

const initialState: CallState = {
  status: "idle",
  error: null,
  roomId: "",
  socketId: "",
  micOn: true,
  camOn: true,
  sharingScreen: false,
  localSpeaking: false,
  peers: [],
  chat: [],
  unread: 0,
  chatOpen: false,
  reactions: [],
  handRaised: false,
  subtitles: [],
  subtitlesOn: false,
  subtitleSource: "en",
  subtitleTarget: "hi",
  translatedVoiceOn: false,
  playingTranslated: false,
};

function findPeer(state: CallState, socketId: string): PeerState | undefined {
  return state.peers.find((p) => p.socketId === socketId);
}

const callSlice = createSlice({
  name: "call",
  initialState,
  reducers: {
    joinStarted(state, action: PayloadAction<{ roomId: string }>) {
      Object.assign(state, initialState, {
        status: "joining" as CallStatus,
        roomId: action.payload.roomId,
      });
    },
    joinConnected(state, action: PayloadAction<{ socketId: string }>) {
      state.status = "connected";
      state.error = null;
      state.socketId = action.payload.socketId;
    },
    joinFailed(state, action: PayloadAction<{ error: string }>) {
      state.status = "failed";
      state.error = action.payload.error;
    },

    peerJoined(
      state,
      action: PayloadAction<{ socketId: string; name: string; avatarUrl?: string }>,
    ) {
      const { socketId, name, avatarUrl } = action.payload;
      const existing = findPeer(state, socketId);
      if (existing) {
        // Avatar can arrive later (e.g. via new-producer) — fill it in.
        if (avatarUrl && existing.avatarUrl !== avatarUrl) existing.avatarUrl = avatarUrl;
        return;
      }
      state.peers.push({
        socketId,
        name,
        avatarUrl,
        camMuted: false,
        audioMuted: false,
        speaking: false,
        handRaised: false,
      });
    },
    peerLeft(state, action: PayloadAction<{ socketId: string }>) {
      state.peers = state.peers.filter((p) => p.socketId !== action.payload.socketId);
    },

    peerCamStarted(
      state,
      action: PayloadAction<{ socketId: string; producerId: string; muted: boolean }>,
    ) {
      const peer = findPeer(state, action.payload.socketId);
      if (peer) {
        peer.camProducerId = action.payload.producerId;
        peer.camMuted = action.payload.muted;
      }
    },
    peerCamMuted(
      state,
      action: PayloadAction<{ socketId: string; producerId: string; muted: boolean }>,
    ) {
      const peer = findPeer(state, action.payload.socketId);
      if (peer && peer.camProducerId === action.payload.producerId) {
        peer.camMuted = action.payload.muted;
      }
    },
    peerCamStopped(
      state,
      action: PayloadAction<{ socketId: string; producerId: string }>,
    ) {
      const peer = findPeer(state, action.payload.socketId);
      if (peer && peer.camProducerId === action.payload.producerId) {
        peer.camProducerId = undefined;
        peer.camMuted = false;
      }
    },
    peerScreenStarted(
      state,
      action: PayloadAction<{ socketId: string; producerId: string }>,
    ) {
      const peer = findPeer(state, action.payload.socketId);
      if (peer) peer.screenProducerId = action.payload.producerId;
    },
    peerScreenStopped(
      state,
      action: PayloadAction<{ socketId: string; producerId: string }>,
    ) {
      const peer = findPeer(state, action.payload.socketId);
      if (peer && peer.screenProducerId === action.payload.producerId) {
        peer.screenProducerId = undefined;
      }
    },
    peerAudioStarted(
      state,
      action: PayloadAction<{ socketId: string; producerId: string; muted: boolean }>,
    ) {
      const peer = findPeer(state, action.payload.socketId);
      if (peer) {
        peer.audioProducerId = action.payload.producerId;
        peer.audioMuted = action.payload.muted;
      }
    },
    peerAudioMuted(state, action: PayloadAction<{ socketId: string; muted: boolean }>) {
      const peer = findPeer(state, action.payload.socketId);
      if (peer) peer.audioMuted = action.payload.muted;
    },
    peerAudioStopped(
      state,
      action: PayloadAction<{ socketId: string; producerId: string }>,
    ) {
      const peer = findPeer(state, action.payload.socketId);
      if (peer && peer.audioProducerId === action.payload.producerId) {
        peer.audioProducerId = undefined;
      }
    },

    speakersUpdated(state, action: PayloadAction<{ socketId: string | null }>) {
      for (const peer of state.peers) {
        peer.speaking = peer.socketId === action.payload.socketId;
      }
    },
    localSpeakingChanged(state, action: PayloadAction<{ speaking: boolean }>) {
      state.localSpeaking = action.payload.speaking;
    },

    micChanged(state, action: PayloadAction<{ on: boolean }>) {
      state.micOn = action.payload.on;
    },
    camChanged(state, action: PayloadAction<{ on: boolean }>) {
      state.camOn = action.payload.on;
    },
    screenShareChanged(state, action: PayloadAction<{ sharing: boolean }>) {
      state.sharingScreen = action.payload.sharing;
    },

    chatMessageReceived(state, action: PayloadAction<{ message: ChatMessageState }>) {
      state.chat = [...state.chat.slice(-99), action.payload.message];
      if (!action.payload.message.mine && !state.chatOpen) state.unread += 1;
    },
    chatOpenChanged(state, action: PayloadAction<{ open: boolean }>) {
      state.chatOpen = action.payload.open;
      if (action.payload.open) state.unread = 0;
    },

    reactionReceived(state, action: PayloadAction<{ reaction: ReactionState }>) {
      // Cap the floating list so a reaction storm cannot grow it unbounded.
      state.reactions = [...state.reactions.slice(-19), action.payload.reaction];
    },
    reactionRemoved(state, action: PayloadAction<{ id: string }>) {
      state.reactions = state.reactions.filter((r) => r.id !== action.payload.id);
    },

    handRaiseReceived(
      state,
      action: PayloadAction<{ socketId: string; name: string; raised: boolean }>,
    ) {
      const { socketId, name, raised } = action.payload;
      // The server echoes to the sender too, so own state arrives here.
      if (socketId === state.socketId) {
        state.handRaised = raised;
        return;
      }
      const peer = findPeer(state, socketId);
      if (peer) peer.handRaised = raised;
      else {
        state.peers.push({
          socketId,
          name,
          camMuted: false,
          audioMuted: false,
          speaking: false,
          handRaised: raised,
        });
      }
    },

    subtitleReceived(state, action: PayloadAction<{ subtitle: SubtitleState }>) {
      // Cap the list so a fast speaker cannot grow it unbounded; each
      // subtitle removes itself from the overlay after ~8s.
      state.subtitles = [...state.subtitles.slice(-4), action.payload.subtitle];
    },
    subtitleRemoved(state, action: PayloadAction<{ id: string }>) {
      state.subtitles = state.subtitles.filter((s) => s.id !== action.payload.id);
    },
    subtitlesChanged(
      state,
      action: PayloadAction<{ on: boolean; source: string; target: string }>,
    ) {
      state.subtitlesOn = action.payload.on;
      state.subtitleSource = action.payload.source;
      state.subtitleTarget = action.payload.target;
      if (!action.payload.on) state.subtitles = [];
    },

    translatedVoiceChanged(state, action: PayloadAction<{ on: boolean }>) {
      state.translatedVoiceOn = action.payload.on;
    },
    translatedAudioPlaying(state, action: PayloadAction<{ playing: boolean }>) {
      state.playingTranslated = action.payload.playing;
    },

    callEnded() {
      return initialState;
    },
  },
});

export const {
  joinStarted,
  joinConnected,
  joinFailed,
  peerJoined,
  peerLeft,
  peerCamStarted,
  peerCamMuted,
  peerCamStopped,
  peerScreenStarted,
  peerScreenStopped,
  peerAudioStarted,
  peerAudioMuted,
  peerAudioStopped,
  speakersUpdated,
  localSpeakingChanged,
  micChanged,
  camChanged,
  screenShareChanged,
  chatMessageReceived,
  chatOpenChanged,
  reactionReceived,
  reactionRemoved,
  handRaiseReceived,
  subtitleReceived,
  subtitleRemoved,
  subtitlesChanged,
  translatedVoiceChanged,
  translatedAudioPlaying,
  callEnded,
} = callSlice.actions;

export default callSlice.reducer;
