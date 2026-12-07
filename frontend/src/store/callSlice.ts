import type { CameraEffect } from "../call/cameraEffects.ts";
import type { ClassroomFormat } from "../call/classroomFormats.ts";
import type { ClassroomQuestion } from "../call/questions.ts";
import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type {
  BreakoutSession,
  ChatFileAttachment,
  ClassroomRole,
  ParticipationState,
  PeerQualitySample,
  PollView,
  WaitingPeerInfo,
  WaitingReason,
  WhiteboardElement,
  WhiteboardPage,
} from "../call/protocol.ts";
import {
  capWhiteboardElements,
  normaliseWhiteboardElement,
} from "../call/whiteboard.ts";

/**
 * Serializable call UI state. Everything non-serialisable (socket, Device,
 * transports, producers, consumers, MediaStreams) lives in the CallEngine
 * (src/call/engine.ts) and the stream registry (src/call/streams.ts);
 * the engine dispatches these actions as the call evolves.
 */

export type CallStatus = "idle" | "joining" | "connected" | "reconnecting" | "failed";

export type CallLayout = "gallery" | "speaker" | "list";

/** Filmstrip placement in speaker view: down the right side, or below the large tile. */
export type SpeakerStrip = "right" | "bottom";

export interface PeerState {
  socketId: string;
  name: string;
  avatarUrl?: string;
  role: ClassroomRole;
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

/** One 1:1 direct message. `toSocketId`/`toName` name the other side
 *  of the thread (see PrivateMessageIn in protocol.ts). */
export interface DirectMessageState {
  id: string;
  socketId: string;
  name: string;
  text: string;
  at: number;
  mine: boolean;
  toSocketId: string;
  toName: string;
}

/** One DM thread, keyed by the other peer's socketId. */
export interface DirectThreadState {
  peerSocketId: string;
  peerName: string;
  messages: DirectMessageState[];
  unread: number;
  /** the peer left the room; the thread stays visible, read-only */
  peerLeft: boolean;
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
  myRole: ClassroomRole;
  roomLocked: boolean;
  /** server-side recording (Module 6): the red REC badge state */
  isRecording: boolean;
  recordingStartedAt: number | null;
  recordingStartedBy: string | null;
  /** pending waiting-room peers (moderators only; empty otherwise) */
  waitingList: WaitingPeerInfo[];
  /** true while this client is parked in the waiting room */
  waitingToJoin: boolean;
  /** why this client is waiting: "host" when the meeting requires
   *  the host to join first, "admission" for the ordinary waiting
   *  room; null when not waiting */
  waitingReason: WaitingReason | null;
  peopleOpen: boolean;
  /** set when the client is removed or the host ends the meeting */
  meetingNotice: string | null;
  /** transient mute-all toast, auto-cleared by the engine after ~4s */
  muteAllNotice: string | null;
  /** transient join/leave/mute activity notice, same pattern as
   *  muteAllNotice: set by the engine, auto-cleared after ~4s */
  activityNotice: string | null;
  micOn: boolean;
  camOn: boolean;
  cameraEffect: CameraEffect;
  /** chosen capture / output device ids (see src/call/devices.ts);
   *  undefined until the first device is acquired or picked */
  micDeviceId?: string;
  cameraDeviceId?: string;
  audioOutputDeviceId?: string;
  sharingScreen: boolean;
  /** last screen-share start failure, shown as a banner until the
   *  user dismisses it or the next start attempt clears it */
  screenShareError: string | null;
  localSpeaking: boolean;
  /** gallery grid, one large tile (pinned / active speaker) + filmstrip,
   *  or the names-only list */
  layout: CallLayout;
  /** filmstrip placement in speaker view */
  speakerStrip: SpeakerStrip;
  /** the layout menu sidebar is open (toggled from Controls) */
  layoutMenuOpen: boolean;
  /** layout to return to when the last screen share ends, after the
   *  auto-switch below moved the room to speaker view. Null when no
   *  auto-switch is in effect — a share that starts while already in
   *  speaker view saves nothing. */
  layoutBeforeShare: CallLayout | null;
  /** pinned participant: a peer socketId, "local" for this client, null = no pin */
  pinnedSocketId: string | null;
  /** peers muted locally, for this client only — never a server mute */
  peerMutedLocally: Record<string, boolean>;
  peers: PeerState[];
  chat: ChatMessageState[];
  unread: number;
  chatOpen: boolean;
  /** DM threads keyed by the other peer's socketId */
  directThreads: Record<string, DirectThreadState>;
  /** socketId of the peer whose DM thread is open, or null */
  activeDmPeerId: string | null;
  reactions: ReactionState[];
  handRaised: boolean;
  subtitles: SubtitleState[];
  subtitlesOn: boolean;
  subtitleSource: string;
  subtitleTarget: string;
  translatedVoiceOn: boolean;
  playingTranslated: boolean;
  /** elements on the current whiteboard page only, capped at 500
   *  (oldest dropped); other pages load on switch */
  whiteboardElements: WhiteboardElement[];
  /** the room's whiteboard pages, in order */
  whiteboardPages: WhiteboardPage[];
  /** the current page id, or null before the join ack names one */
  whiteboardCurrentPageId: string | null;
  /** whether students may draw (moderators are never blocked);
   *  default true, set from the join ack and the drawing broadcast */
  whiteboardDrawingEnabled: boolean;
  /** whether the whiteboard panel is open */
  whiteboardOpen: boolean;
  /** polls in the room, keyed by poll id (open and closed) */
  polls: Record<string, PollView>;
  /** whether the polls panel is open */
  pollsOpen: boolean;
  /** the option index (single-choice) or indices (multi-choice)
   *  this client voted for, per poll id */
  myVotes: Record<string, number | number[]>;
  /** teacher-controlled participation: both default true. While a
   *  flag is off, a student is blocked from that action (reactions
   *  or poll voting); moderators are never blocked. */
  participation: ParticipationState;
  questions: Record<string, ClassroomQuestion>;
  questionVotes: Record<string, boolean>;
  questionsOpen: boolean;
  format: ClassroomFormat;
  presenterIds: string[];
  /** Quality analytics (Module 6): latest 5s sample per peer.
   *  `own` is this client's outbound sample; `peers` holds one
   *  inbound sample per remote peer, keyed by socketId. Only the
   *  latest sample is kept — the engine holds the history for the
   *  end-of-call averages. */
  qualityOwn?: PeerQualitySample;
  qualityPeers: Record<string, PeerQualitySample>;
  /** whether the connection-quality panel is open */
  qualityOpen: boolean;
  /** Breakout rooms (Module 6): the active session (rooms with member
   *  socketIds + names), or null when no session is running. The main
   *  room's peer list does NOT keep moved peers, so this roster is how
   *  the host sees where everyone is. */
  breakoutSession: BreakoutSession | null;
  /** this client's own breakout room index, or null in the main room */
  myBreakoutIndex: number | null;
  /** true while the host is visiting a breakout room (visit-breakout)
   *  rather than assigned to it — the host's role does not change.
   *  Set from the visit flag on breakout-moved, cleared on the return
   *  to the main room, on recall, and on callEnded. */
  visitingBreakout: boolean;
  /** the main room id to return to on recall (null in the main room) */
  mainRoomId: string | null;
  /** whether the breakout panel is open (host only) */
  breakoutOpen: boolean;
}

const initialState: CallState = {
  status: "idle",
  error: null,
  roomId: "",
  socketId: "",
  myRole: "student",
  roomLocked: false,
  isRecording: false,
  recordingStartedAt: null,
  recordingStartedBy: null,
  waitingList: [],
  waitingToJoin: false,
  waitingReason: null,
  peopleOpen: false,
  meetingNotice: null,
  muteAllNotice: null,
  activityNotice: null,
  micOn: true,
  camOn: true,
  cameraEffect: "none",
  micDeviceId: undefined,
  cameraDeviceId: undefined,
  audioOutputDeviceId: undefined,
  sharingScreen: false,
  screenShareError: null,
  localSpeaking: false,
  layout: "gallery",
  speakerStrip: "bottom",
  layoutMenuOpen: false,
  layoutBeforeShare: null,
  pinnedSocketId: null,
  peerMutedLocally: {},
  peers: [],
  chat: [],
  unread: 0,
  chatOpen: false,
  directThreads: {},
  activeDmPeerId: null,
  reactions: [],
  handRaised: false,
  subtitles: [],
  subtitlesOn: false,
  subtitleSource: "en",
  subtitleTarget: "hi",
  translatedVoiceOn: false,
  playingTranslated: false,
  whiteboardElements: [],
  whiteboardPages: [],
  whiteboardCurrentPageId: null,
  whiteboardDrawingEnabled: true,
  whiteboardOpen: false,
  polls: {},
  pollsOpen: false,
  myVotes: {},
  participation: { reactionsEnabled: true, pollVotingEnabled: true },
  questions: {},
  questionVotes: {},
  questionsOpen: false,
  format: "interactive",
  presenterIds: [],
  qualityOwn: undefined,
  qualityPeers: {},
  qualityOpen: false,
  breakoutSession: null,
  myBreakoutIndex: null,
  visitingBreakout: false,
  mainRoomId: null,
  breakoutOpen: false,
};

function findPeer(state: CallState, socketId: string): PeerState | undefined {
  return state.peers.find((p) => p.socketId === socketId);
}

const callSlice = createSlice({
  name: "call",
  initialState,
  reducers: {
    joinStarted(state, action: PayloadAction<{ roomId: string }>) {
      // A breakout move is a leave + re-join of another room id, so the
      // breakout state must survive this reset: the session roster, this
      // client's own breakout index, whether the host is visiting, and
      // the main room id to return to. A real fresh join has no breakout
      // state, so preserving nulls changes nothing there. callEnded (a
      // real leave) still clears all.
      const breakout = {
        breakoutSession: state.breakoutSession,
        myBreakoutIndex: state.myBreakoutIndex,
        visitingBreakout: state.visitingBreakout,
        mainRoomId: state.mainRoomId,
      };
      Object.assign(state, initialState, {
        status: "joining" as CallStatus,
        roomId: action.payload.roomId,
      }, breakout);
    },
    joinConnected(state, action: PayloadAction<{ socketId: string }>) {
      state.status = "connected";
      state.error = null;
      state.socketId = action.payload.socketId;
      // Admission completes the join: this client is no longer waiting.
      state.waitingToJoin = false;
      state.waitingReason = null;
    },
    joinFailed(state, action: PayloadAction<{ error: string }>) {
      state.status = "failed";
      state.error = action.payload.error;
    },
    /** The signaling socket dropped after a successful join. Only a
     *  connected call can go reconnecting — a drop during joining or
     *  after a failure stays on the initial join's own path, so a
     *  stray disconnect can never clobber joining/failed. A rejoin
     *  that completes lands via joinConnected; one that fails lands
     *  via joinFailed. */
    connectionLost(state) {
      if (state.status === "connected") {
        state.status = "reconnecting";
      }
    },

    peerJoined(
      state,
      action: PayloadAction<{ socketId: string; name: string; avatarUrl?: string; role?: ClassroomRole }>,
    ) {
      const { socketId, name, avatarUrl, role } = action.payload;
      const existing = findPeer(state, socketId);
      if (existing) {
        // Avatar can arrive later (e.g. via new-producer) — fill it in.
        if (avatarUrl && existing.avatarUrl !== avatarUrl) existing.avatarUrl = avatarUrl;
        if (role) existing.role = role;
        return;
      }
      state.peers.push({
        socketId,
        name,
        avatarUrl,
        role: role ?? "student",
        camMuted: true,
        audioMuted: true,
        speaking: false,
        handRaised: false,
      });
    },
    peerLeft(state, action: PayloadAction<{ socketId: string }>) {
      state.peers = state.peers.filter((p) => p.socketId !== action.payload.socketId);
      state.presenterIds = state.presenterIds.filter((id) => id !== action.payload.socketId);
      // A pin on the departed peer clears here, so the view falls
      // back to the active speaker and the stored pin cannot go
      // stale; their local mute leaves with them.
      if (state.pinnedSocketId === action.payload.socketId) {
        state.pinnedSocketId = null;
      }
      delete state.peerMutedLocally[action.payload.socketId];
      // Their last stats sample leaves with them; the engine keeps
      // its own history for the end-of-call averages regardless.
      delete state.qualityPeers[action.payload.socketId];
      // A DM thread with a departed peer stays visible, marked so the
      // panel can show a "left the meeting" note and stop sending.
      const thread = state.directThreads[action.payload.socketId];
      if (thread) thread.peerLeft = true;
    },

    ownRoleSet(state, action: PayloadAction<{ role: ClassroomRole }>) {
      state.myRole = action.payload.role;
    },
    peerRoleChanged(state, action: PayloadAction<{ socketId: string; role: ClassroomRole }>) {
      const { socketId, role } = action.payload;
      if (socketId === state.socketId) {
        state.myRole = role;
        return;
      }
      const peer = findPeer(state, socketId);
      if (peer) peer.role = role;
    },
    roomLockChanged(state, action: PayloadAction<{ locked: boolean }>) {
      state.roomLocked = action.payload.locked;
    },
    waitingListSet(state, action: PayloadAction<{ waiting: WaitingPeerInfo[] }>) {
      state.waitingList = action.payload.waiting;
    },
    waitingStatusChanged(
      state,
      action: PayloadAction<{ waiting: boolean; waitingReason?: WaitingReason | null }>,
    ) {
      state.waitingToJoin = action.payload.waiting;
      // The reason arrives with the join ack; an ack without one is
      // the ordinary waiting room. Clearing the flag clears the reason.
      state.waitingReason = action.payload.waiting
        ? (action.payload.waitingReason ?? "admission")
        : null;
    },
    cameraEffectChanged(state, action: PayloadAction<CameraEffect>) {
      state.cameraEffect = action.payload;
    },
    presentersLoaded(state, action: PayloadAction<string[]>) {
      state.presenterIds = action.payload;
    },
    presenterChanged(state, action: PayloadAction<{ socketId: string; enabled: boolean }>) {
      const { socketId, enabled } = action.payload;
      state.presenterIds = state.presenterIds.filter((id) => id !== socketId);
      if (enabled) state.presenterIds.push(socketId);
    },
    classroomFormatChanged(state, action: PayloadAction<ClassroomFormat>) {
      state.format = action.payload;
    },
    questionPanelChanged(state, action: PayloadAction<boolean>) {
      state.questionsOpen = action.payload;
    },
    questionsLoaded(state, action: PayloadAction<{ questions: ClassroomQuestion[]; votedIds: string[] }>) {
      state.questions = Object.fromEntries(action.payload.questions.map((question) => [question.id, question]));
      state.questionVotes = Object.fromEntries(action.payload.votedIds.map((id) => [id, true]));
    },
    questionUpdated(state, action: PayloadAction<ClassroomQuestion>) {
      state.questions[action.payload.id] = action.payload;
    },
    questionRemoved(state, action: PayloadAction<string>) {
      delete state.questions[action.payload];
      delete state.questionVotes[action.payload];
    },
    questionVoted(state, action: PayloadAction<{ id: string; selected: boolean }>) {
      state.questionVotes[action.payload.id] = action.payload.selected;
    },
    peopleOpenChanged(state, action: PayloadAction<{ open: boolean }>) {
      state.peopleOpen = action.payload.open;
    },
    meetingNoticeSet(state, action: PayloadAction<{ notice: string | null }>) {
      state.meetingNotice = action.payload.notice;
    },
    muteAllNoticeSet(state, action: PayloadAction<{ notice: string | null }>) {
      state.muteAllNotice = action.payload.notice;
    },
    activityNoticeSet(state, action: PayloadAction<{ notice: string | null }>) {
      state.activityNotice = action.payload.notice;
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
        peer.camMuted = true;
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
        peer.audioMuted = true;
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

    /** Layout: gallery grid, one large tile + filmstrip, or the
     *  names-only list. Switching layouts never clears the pin. */
    layoutChanged(state, action: PayloadAction<{ layout: CallLayout }>) {
      state.layout = action.payload.layout;
      // A share is in effect (the auto-switch below saved a layout):
      // the user's pick becomes the layout the share-end restore
      // returns to, so picking a layout mid-share is respected and
      // never yanked back.
      if (state.layoutBeforeShare !== null) {
        state.layoutBeforeShare = action.payload.layout;
      }
    },
    /** Screen share takes the full window: the layout auto-switches
     *  to speaker view (the screen tile goes large, the rest fall to
     *  the filmstrip) and the layout it replaced is saved for the
     *  restore when the share ends. */
    layoutAutoSwitchedForShare(state, action: PayloadAction<{ from: CallLayout }>) {
      state.layoutBeforeShare = action.payload.from;
      state.layout = "speaker";
    },
    /** The last screen share ended: back to the layout the auto-switch
     *  replaced — or the layout the user picked while sharing, since
     *  layoutChanged and pinChanged rewrite the saved value. No-op
     *  when no auto-switch is in effect. */
    layoutRestoredAfterShare(state) {
      if (state.layoutBeforeShare !== null) {
        state.layout = state.layoutBeforeShare;
        state.layoutBeforeShare = null;
      }
    },
    /** Filmstrip placement in speaker view: right side, or below
     *  the large tile. Local UI only. */
    speakerStripChanged(state, action: PayloadAction<{ strip: SpeakerStrip }>) {
      state.speakerStrip = action.payload.strip;
    },
    /** The layout menu sidebar is open or closed. */
    layoutMenuOpenChanged(state, action: PayloadAction<{ open: boolean }>) {
      state.layoutMenuOpen = action.payload.open;
    },
    /** Pin a participant as the speaker-view large tile (a peer
     *  socketId, or "local" for this client); null clears the pin.
     *  Pinning switches to speaker view; unpinning leaves the layout
     *  alone. */
    pinChanged(state, action: PayloadAction<{ socketId: string | null }>) {
      state.pinnedSocketId = action.payload.socketId;
      if (action.payload.socketId !== null) {
        state.layout = "speaker";
        // Same as layoutChanged: pinning mid-share makes speaker view
        // the restore target.
        if (state.layoutBeforeShare !== null) {
          state.layoutBeforeShare = "speaker";
        }
      }
    },
    /** Mute one peer's audio locally, for this client only. The map
     *  stays sparse: unmuting deletes the entry. Never a server mute. */
    peerLocalMuteToggled(state, action: PayloadAction<{ socketId: string }>) {
      const socketId = action.payload.socketId;
      if (state.peerMutedLocally[socketId]) {
        delete state.peerMutedLocally[socketId];
      } else {
        state.peerMutedLocally[socketId] = true;
      }
    },

    micChanged(state, action: PayloadAction<{ on: boolean }>) {
      state.micOn = action.payload.on;
    },
    camChanged(state, action: PayloadAction<{ on: boolean }>) {
      state.camOn = action.payload.on;
    },
    /** A capture / output device changed (engine join or a picker
     *  switch). Only the fields present in the payload move, so one
     *  switch never clears the other devices. */
    devicesChanged(
      state,
      action: PayloadAction<{
        micDeviceId?: string;
        cameraDeviceId?: string;
        audioOutputDeviceId?: string;
      }>,
    ) {
      if (action.payload.micDeviceId !== undefined) {
        state.micDeviceId = action.payload.micDeviceId;
      }
      if (action.payload.cameraDeviceId !== undefined) {
        state.cameraDeviceId = action.payload.cameraDeviceId;
      }
      if (action.payload.audioOutputDeviceId !== undefined) {
        state.audioOutputDeviceId = action.payload.audioOutputDeviceId;
      }
    },
    screenShareChanged(state, action: PayloadAction<{ sharing: boolean }>) {
      state.sharingScreen = action.payload.sharing;
    },
    /** Screen-share start failure (or null to clear it). Set by the
     *  engine, cleared by the next start attempt or by the banner's
     *  dismiss button. */
    screenShareErrorSet(state, action: PayloadAction<{ error: string | null }>) {
      state.screenShareError = action.payload.error;
    },

    chatMessageReceived(state, action: PayloadAction<{ message: ChatMessageState }>) {
      const message = action.payload.message;
      // The server broadcasts to the whole room including the sender,
      // and a reconnect replays history — a message id already in the
      // list is a duplicate, not a new message.
      if (state.chat.some((m) => m.id === message.id)) return;
      state.chat = [...state.chat.slice(-99), message];
      // Unread caps at 100, matching the list cap — it used to grow
      // unbounded while the list dropped old messages.
      if (!message.mine && !state.chatOpen && state.unread < 100) state.unread += 1;
    },
    /** Room chat history from the join ack (or the admit ack): replaces
     *  the list outright, deduped by server id and capped at 100.
     *  Joining a room is a fresh read, so unread clears. */
    chatHistorySet(state, action: PayloadAction<{ messages: ChatMessageState[] }>) {
      const seen = new Set<string>();
      const deduped: ChatMessageState[] = [];
      for (const message of action.payload.messages) {
        if (seen.has(message.id)) continue;
        seen.add(message.id);
        deduped.push(message);
      }
      state.chat = deduped.slice(-100);
      state.unread = 0;
    },
    /** A room chat message was deleted (by its sender or a moderator):
     *  drop it from the list. Unknown ids are a no-op. */
    chatMessageDeleted(state, action: PayloadAction<{ id: string }>) {
      state.chat = state.chat.filter((m) => m.id !== action.payload.id);
    },
    chatOpenChanged(state, action: PayloadAction<{ open: boolean }>) {
      state.chatOpen = action.payload.open;
      if (action.payload.open) state.unread = 0;
    },

    // 1:1 direct messages. The server echoes a sent message back to
    // the sender as the same event, so both sides arrive here — the
    // thread key is the other peer: the sender for an incoming
    // message, the recipient (toSocketId) for my own echo.
    directMessageReceived(state, action: PayloadAction<{ message: DirectMessageState }>) {
      const message = action.payload.message;
      const otherId = message.mine ? message.toSocketId : message.socketId;
      const otherName = message.mine ? message.toName : message.name;
      let thread = state.directThreads[otherId];
      if (!thread) {
        thread = {
          peerSocketId: otherId,
          peerName: otherName,
          messages: [],
          unread: 0,
          peerLeft: false,
        };
        state.directThreads[otherId] = thread;
      } else if (otherName) {
        thread.peerName = otherName;
      }
      thread.messages = [...thread.messages.slice(-99), message];
      if (!message.mine && state.activeDmPeerId !== otherId) thread.unread += 1;
    },
    // Opening a thread creates it (empty, so the panel can render)
    // and clears its unread count.
    directThreadOpened(
      state,
      action: PayloadAction<{ peerSocketId: string; peerName: string }>,
    ) {
      const { peerSocketId, peerName } = action.payload;
      state.activeDmPeerId = peerSocketId;
      let thread = state.directThreads[peerSocketId];
      if (!thread) {
        thread = {
          peerSocketId,
          peerName,
          messages: [],
          unread: 0,
          peerLeft: false,
        };
        state.directThreads[peerSocketId] = thread;
      } else {
        thread.peerName = peerName;
      }
      thread.unread = 0;
    },
    directThreadClosed(state) {
      state.activeDmPeerId = null;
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
          role: "student",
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

    /**
     * One element landed on the board (whiteboard-element broadcast).
     * The sender sees its own element through the server echo — the
     * same pattern as chat — so sends never dispatch locally. An
     * element for another page is ignored (only the current page is
     * kept); a duplicate id is ignored (echo + reconnect replay).
     * The per-page cap drops the oldest.
     */
    whiteboardElementReceived(
      state,
      action: PayloadAction<{ element: WhiteboardElement }>,
    ) {
      const element = normaliseWhiteboardElement(action.payload.element);
      if (
        state.whiteboardCurrentPageId !== null &&
        element.pageId !== state.whiteboardCurrentPageId
      ) {
        return;
      }
      if (state.whiteboardElements.some((e) => e.id === element.id)) return;
      state.whiteboardElements = capWhiteboardElements([
        ...state.whiteboardElements,
        element,
      ]);
    },
    /** An erase removed elements (whiteboard-elements-removed). Only
     *  applies when the named page is the current page. */
    whiteboardElementsRemoved(
      state,
      action: PayloadAction<{ pageId: string; ids: string[] }>,
    ) {
      if (action.payload.pageId !== state.whiteboardCurrentPageId) return;
      const removed = new Set(action.payload.ids);
      state.whiteboardElements = state.whiteboardElements.filter(
        (e) => !removed.has(e.id),
      );
    },
    /** The current page's elements, from the join ack (or a re-sync):
     *  replaces outright, capped at 500. */
    whiteboardElementsSet(
      state,
      action: PayloadAction<{ elements: WhiteboardElement[] }>,
    ) {
      state.whiteboardElements = capWhiteboardElements(
        action.payload.elements.map(normaliseWhiteboardElement),
      );
    },
    /** The full page list (join ack, or the whiteboard-pages-set
     *  broadcast after a PDF import). When the current page is no
     *  longer in the list, fall back to the first page (or none) and
     *  drop its elements — they belong to a page that is gone. */
    whiteboardPagesSet(state, action: PayloadAction<{ pages: WhiteboardPage[] }>) {
      state.whiteboardPages = action.payload.pages;
      if (
        state.whiteboardCurrentPageId !== null &&
        !action.payload.pages.some((p) => p.id === state.whiteboardCurrentPageId)
      ) {
        state.whiteboardCurrentPageId = action.payload.pages[0]?.id ?? null;
        state.whiteboardElements = [];
      }
    },
    /** The room switched page (whiteboard-page-changed): the new
     *  current page id plus its elements. */
    whiteboardCurrentPageChanged(
      state,
      action: PayloadAction<{ pageId: string; elements: WhiteboardElement[] }>,
    ) {
      state.whiteboardCurrentPageId = action.payload.pageId;
      state.whiteboardElements = capWhiteboardElements(
        action.payload.elements.map(normaliseWhiteboardElement),
      );
    },
    /** One page was added (whiteboard-page-added). A duplicate id is
     *  ignored (broadcast + join-ack replay). */
    whiteboardPageAdded(state, action: PayloadAction<{ page: WhiteboardPage }>) {
      if (state.whiteboardPages.some((p) => p.id === action.payload.page.id)) return;
      state.whiteboardPages = [...state.whiteboardPages, action.payload.page];
    },
    /** The drawing toggle flipped (whiteboard-drawing-changed, or the
     *  join ack for the room's current flag). */
    whiteboardDrawingChanged(state, action: PayloadAction<{ enabled: boolean }>) {
      state.whiteboardDrawingEnabled = action.payload.enabled;
    },
    /** The current page was cleared (whiteboard-cleared). Only the
     *  named page clears; a clear for another page is a no-op. A
     *  payload without a pageId (older server) clears the current
     *  page, as the old broadcast did — and the payload itself is
     *  optional, so the old no-argument call still works. */
    whiteboardCleared(
      state,
      action: PayloadAction<{ pageId?: string; by?: string; at?: number } | undefined>,
    ) {
      const pageId = action.payload ? action.payload.pageId : undefined;
      if (pageId !== undefined && pageId !== state.whiteboardCurrentPageId) {
        return;
      }
      state.whiteboardElements = [];
    },
    whiteboardOpenChanged(state, action: PayloadAction<{ open: boolean }>) {
      state.whiteboardOpen = action.payload.open;
    },

    /** The room's current polls, from the join-room ack (open + closed). */
    pollsReceived(state, action: PayloadAction<{ polls: PollView[] }>) {
      const next: Record<string, PollView> = {};
      for (const poll of action.payload.polls) next[poll.id] = poll;
      state.polls = next;
    },
    /** One poll created, updated (live tallies) or closed. */
    pollReceived(state, action: PayloadAction<{ poll: PollView }>) {
      state.polls[action.payload.poll.id] = action.payload.poll;
    },
    /** This client voted — recorded locally, since the server view
     *  cannot tell one client from another (anonymous polls especially).
     *  A multi-choice vote stores the array of indices; a re-vote
     *  replaces the previous selection, same as the server. */
    pollVoted(state, action: PayloadAction<{ pollId: string; optionIndex: number | number[] }>) {
      state.myVotes[action.payload.pollId] = action.payload.optionIndex;
    },
    pollsOpenChanged(state, action: PayloadAction<{ open: boolean }>) {
      state.pollsOpen = action.payload.open;
    },
    /** Teacher-controlled participation changed — from the
     *  participation-changed broadcast, or the join ack for the
     *  room's current flags. A partial payload keeps the flag it
     *  omits; joinStarted resets both flags to true via initialState. */
    participationChanged(state, action: PayloadAction<Partial<ParticipationState>>) {
      if (action.payload.reactionsEnabled !== undefined) {
        state.participation.reactionsEnabled = action.payload.reactionsEnabled;
      }
      if (action.payload.pollVotingEnabled !== undefined) {
        state.participation.pollVotingEnabled = action.payload.pollVotingEnabled;
      }
    },

    /** The host started recording (broadcast, or the join ack for a
     *  recording already running) — everyone shows the REC badge. */
    recordingStarted(
      state,
      action: PayloadAction<{ startedAt: number; startedBy: string }>,
    ) {
      state.isRecording = true;
      state.recordingStartedAt = action.payload.startedAt;
      state.recordingStartedBy = action.payload.startedBy;
    },
    /** The host stopped recording — the badge clears; the finished
     *  recording is listed for download on the Meetings page. */
    recordingStopped(state) {
      state.isRecording = false;
      state.recordingStartedAt = null;
      state.recordingStartedBy = null;
    },

    /** Quality analytics (Module 6): one 5s tick's samples. The
     *  sample whose socketId is this client's own id is the outbound
     *  sample; the rest are per-peer inbound samples. Samples for
     *  peers who already left are ignored. */
    qualitySamplesUpdated(
      state,
      action: PayloadAction<{ samples: PeerQualitySample[] }>,
    ) {
      for (const sample of action.payload.samples) {
        if (sample.socketId === state.socketId) {
          state.qualityOwn = sample;
        } else if (findPeer(state, sample.socketId)) {
          state.qualityPeers[sample.socketId] = sample;
        }
      }
    },
    qualityOpenChanged(state, action: PayloadAction<{ open: boolean }>) {
      state.qualityOpen = action.payload.open;
    },

    /** Breakout rooms (Module 6). The session roster, from
     *  breakout-created / breakout-updated or the join-room ack. */
    breakoutSessionSet(state, action: PayloadAction<{ session: BreakoutSession | null }>) {
      state.breakoutSession = action.payload.session;
    },
    /** This client was told to move: record the new breakout index and
     *  the main room id, and keep the session copy the server sent
     *  (peers inside a breakout get no main-room broadcasts). A null
     *  index means this client is back in the main room (move-to-main)
     *  — which also ends a host visit. visit true marks a host visit
     *  (visit-breakout); any other move is not a visit. */
    breakoutMoved(
      state,
      action: PayloadAction<{
        session: BreakoutSession;
        breakoutIndex: number | null;
        mainRoomId: string;
        visit?: boolean;
      }>,
    ) {
      state.breakoutSession = action.payload.session;
      state.myBreakoutIndex = action.payload.breakoutIndex;
      state.mainRoomId = action.payload.mainRoomId;
      state.visitingBreakout = action.payload.visit === true;
    },
    /** Everyone returns to the main room; the session is over — which
     *  also ends a host visit, if one was in progress. */
    breakoutRecalled(state) {
      state.breakoutSession = null;
      state.myBreakoutIndex = null;
      state.visitingBreakout = false;
      state.mainRoomId = null;
    },
    breakoutOpenChanged(state, action: PayloadAction<{ open: boolean }>) {
      state.breakoutOpen = action.payload.open;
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
  connectionLost,
  peerJoined,
  peerLeft,
  ownRoleSet,
  peerRoleChanged,
  roomLockChanged,
  waitingListSet,
  waitingStatusChanged,
  peopleOpenChanged,
  questionPanelChanged,
  classroomFormatChanged,
  presentersLoaded,
  presenterChanged,
  cameraEffectChanged,
  questionsLoaded,
  questionUpdated,
  questionRemoved,
  questionVoted,
  meetingNoticeSet,
  muteAllNoticeSet,
  activityNoticeSet,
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
  layoutChanged,
  speakerStripChanged,
  layoutMenuOpenChanged,
  layoutAutoSwitchedForShare,
  layoutRestoredAfterShare,
  pinChanged,
  peerLocalMuteToggled,
  micChanged,
  camChanged,
  devicesChanged,
  screenShareChanged,
  screenShareErrorSet,
  chatMessageReceived,
  chatHistorySet,
  chatMessageDeleted,
  chatOpenChanged,
  directMessageReceived,
  directThreadClosed,
  directThreadOpened,
  reactionReceived,
  reactionRemoved,
  handRaiseReceived,
  subtitleReceived,
  subtitleRemoved,
  subtitlesChanged,
  translatedVoiceChanged,
  translatedAudioPlaying,
  whiteboardElementReceived,
  whiteboardElementsRemoved,
  whiteboardElementsSet,
  whiteboardPagesSet,
  whiteboardCurrentPageChanged,
  whiteboardPageAdded,
  whiteboardDrawingChanged,
  whiteboardCleared,
  whiteboardOpenChanged,
  pollsReceived,
  pollReceived,
  pollVoted,
  pollsOpenChanged,
  participationChanged,
  recordingStarted,
  recordingStopped,
  qualitySamplesUpdated,
  qualityOpenChanged,
  breakoutSessionSet,
  breakoutMoved,
  breakoutRecalled,
  breakoutOpenChanged,
  callEnded,
} = callSlice.actions;

export default callSlice.reducer;
