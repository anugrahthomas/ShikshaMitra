import { createCameraEffect, supportsCameraEffects, type CameraEffect, type CameraEffectOutput } from "./cameraEffects.ts";
import { canPublishClassroomMedia } from "./classroomFormats.ts";
import type { ClassroomQuestion, QuestionAction, QuestionResponse } from "./questions.ts";
import { entryInputKinds, type EntryMedia } from "./joinRoom.ts";
import { Device, types as mc } from "mediasoup-client";
import { io, type Socket } from "socket.io-client";
import { store, type AppDispatch } from "../store/index.ts";
import {
  breakoutMoved,
  breakoutOpenChanged,
  breakoutRecalled,
  breakoutSessionSet,
  callEnded,
  camChanged,
  devicesChanged,
  chatMessageReceived,
  chatHistorySet,
  chatMessageDeleted,
  chatOpenChanged,
  directMessageReceived,
  directThreadClosed,
  directThreadOpened,
  handRaiseReceived,
  meetingNoticeSet,
  muteAllNoticeSet,
  activityNoticeSet,
  ownRoleSet,
  peerRoleChanged,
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
  pollReceived,
  pollVoted,
  pollsOpenChanged,
  pollsReceived,
  participationChanged,
  qualityOpenChanged,
  qualitySamplesUpdated,
  reactionReceived,
  recordingStarted,
  recordingStopped,
  roomLockChanged,
  subtitleReceived,
  subtitlesChanged,
  translatedVoiceChanged,
  translatedAudioPlaying,
  waitingListSet,
  waitingStatusChanged,
  whiteboardCleared,
  whiteboardCurrentPageChanged,
  whiteboardDrawingChanged,
  whiteboardElementReceived,
  whiteboardElementsRemoved,
  whiteboardElementsSet,
  whiteboardOpenChanged,
  whiteboardPageAdded,
  whiteboardPagesSet,
  connectionLost,
  joinConnected,
  joinFailed,
  joinStarted,
  layoutChanged,
  layoutMenuOpenChanged,
  localSpeakingChanged,
  micChanged,
  peerAudioMuted,
  peerAudioStarted,
  peerAudioStopped,
  peerCamMuted,
  peerCamStarted,
  peerCamStopped,
  peerJoined,
  peerLeft,
  peerLocalMuteToggled,
  pinChanged,
  peerScreenStarted,
  peerScreenStopped,
  screenShareChanged,
  screenShareErrorSet,
  speakersUpdated,
  speakerStripChanged,
} from "../store/callSlice.ts";
import type { CallLayout, SpeakerStrip } from "../store/callSlice.ts";
import { streamRegistry } from "./streams.ts";
import { shouldReconnectOnDisconnect, snapshotViewState } from "./reconnect.ts";
import {
  getStoredDeviceId,
  storeDeviceId,
  type StoredDeviceKind,
} from "./devices.ts";
import {
  QUALITY_MAX_SAMPLES_PER_PEER,
  QUALITY_SAMPLE_INTERVAL_MS,
  extractRtcStats,
  sampleFromStats,
  summarizeSamples,
  type RtcStatEntry,
} from "./quality.ts";
import { SubtitleCapture } from "./subtitles.ts";
import { isScreenShareSupported, screenShareErrorMessage } from "./screenShare.ts";
import { chatFileHref, checkChatFile, chatFilesUploadUrl } from "./chatFiles.ts";
import {
  boardFileHref,
  boardFilesUploadUrl,
  checkBoardFile,
  type BoardFileAttachment,
} from "./boardFiles.ts";
import { validateWhiteboardBoardSnapshot } from "./boardExport.ts";
import type {
  AdmitAllWaitingAck,
  BreakoutAck,
  BreakoutBroadcastIn,
  BreakoutCreatedIn,
  BreakoutMovedIn,
  BreakoutRecalledIn,
  BreakoutSession,
  BreakoutUpdatedIn,
  ChatMessageIn,
  ChatMessageDeletedIn,
  ClassroomRole,
  HandRaiseIn,
  MeetingEndedIn,
  MeetingLockedIn,
  MuteAllIn,
  ParticipantMutedIn,
  ParticipantVideoDisabledIn,
  PeerLeftIn,
  NotAdmittedIn,
  WaitingClosedIn,
  WaitingUpdatedIn,
  ParticipationAck,
  ParticipationChangedIn,
  PollAck,
  PollCreateOptions,
  PollIn,
  SetParticipationPatch,
  PeerQualitySample,
  PollView,
  PrivateMessageIn,
  QualitySummary,
  ReactionIn,
  RecordingAck,
  RecordingStartedIn,
  RecordingStoppedIn,
  RemovedIn,
  RoleChangedIn,
  SubtitleIn,
  SubtitleAudioIn,
  WhiteboardAck,
  WhiteboardBoardAck,
  WhiteboardBoardPage,
  WhiteboardClearedIn,
  WhiteboardDrawingChangedIn,
  WhiteboardElementAck,
  WhiteboardElementIn,
  WhiteboardElementInput,
  WhiteboardElementsRemovedIn,
  WhiteboardEraseAck,
  WhiteboardPage,
  WhiteboardPageAck,
  WhiteboardPageAddedIn,
  WhiteboardPageChangedIn,
  WhiteboardPagesSetIn,
  WhiteboardPoint,
  WhiteboardUndoRedoAck,
  ConsumeAck,
  JoinAck,
  MediaKind,
  PeerInfo,
  ServerProducerInfo,
  TransportParams,
} from "./protocol.ts";
import {
  BREAKOUT_DURATION_MAX_MINUTES,
  buildJoinRoomPayload,
} from "./protocol.ts";
import { normalizeBreakoutName } from "./breakouts.ts";
import { buildCreatePollPayload } from "./polls.ts";

const MEDIA_URL =
  (import.meta.env.VITE_MEDIA_URL as string | undefined) ?? "https://localhost:4001";
const ACK_TIMEOUT_MS = 10000;

interface ProducerMeta {
  socketId: string;
  kind: MediaKind;
  source?: string;
}

export interface StartCallOpts {
  roomId: string;
  name: string;
  avatarUrl?: string;
  /** JWT access token — sent on join-room so the media-service can verify identity */
  token?: string;
  /** classroom role asked for on join: teacher or student (host is first joiner) */
  classroomRole?: "teacher" | "student";
  /** scheduled meeting code — the media-service resolves the host from it */
  meetingId?: string;
  /** join token from verify-password (link page) — the media-service
   *  demands it for password meetings; in memory only, never stored */
  joinToken?: string;
  initialMedia?: EntryMedia;
  cameraEffect?: CameraEffect;
  dispatch: AppDispatch;
}

/** socket.emit wrapped in a promise; rejects on { ok:false } or timeout. */
function emitAck<T>(socket: Socket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        reject(new Error(`${event} timed out`));
      }
    }, ACK_TIMEOUT_MS);
    socket.emit(event, payload, (res: any) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (res?.ok) resolve(res as T);
      else reject(new Error(res?.error ?? `${event} failed`));
    });
  });
}

/** Flatten a mediasoup-client getStats() report into plain entries
 *  for the pure helpers in ./quality.ts. */
function statsEntries(report: RTCStatsReport): RtcStatEntry[] {
  const out: RtcStatEntry[] = [];
  report.forEach((stat) => {
    out.push(stat as unknown as RtcStatEntry);
  });
  return out;
}

/** getStats() on a closing producer/consumer/transport throws — a
 *  failed tick must not abort the whole sampling round. */
async function safeStats(get: () => Promise<RTCStatsReport>): Promise<RtcStatEntry[]> {
  try {
    return statsEntries(await get());
  } catch {
    return [];
  }
}

/**
 * Owns the whole call: socket.io signaling, mediasoup Device,
 * send/recv transports, producers/consumers and chat.
 *
 * Non-serialisable objects (socket, Device, transports, producers,
 * consumers) live here; every UI-visible change is dispatched to the
 * Redux call slice, and MediaStreams go through the stream registry.
 */
export class CallEngine {
  private socket: Socket | null = null;
  private device: Device | null = null;
  private sendTransport: mc.Transport | null = null;
  private recvTransport: mc.Transport | null = null;
  private producers: { audio?: mc.Producer; video?: mc.Producer; screen?: mc.Producer } = {};
  private consumers = new Map<string, { consumer: mc.Consumer; producerId: string }>();
  private producerMeta = new Map<string, ProducerMeta>();
  private consuming = new Set<string>();
  private joined = false;
  private cancelled = false;
  /** True between a qualifying disconnect and the rejoin it triggers:
   *  set by onSocketDisconnect, cleared by onSocketConnect or
   *  leave(). It is what tells a reconnect apart from the first
   *  connect, so the engine can rejoin on the socket's own
   *  "connect" event without touching the socket.io manager. */
  private reconnectPending = false;
  /** Resolves the promise join() awaits while parked in the waiting room. */
  private admitResolve: ((ack: JoinAck | null) => void) | null = null;
  /** An "admitted" ack that arrived before join() started awaiting it
   *  (a moderator can admit within milliseconds of the waiting list
   *  broadcast, before our own join ack is processed). */
  private admittedAck: JoinAck | null = null;
  private handRaised = false;
  /** Epoch ms of the last reaction sent: the client-side 500 ms
   *  throttle in sendReaction, mirroring the server-side gap so the
   *  tray cannot spam it. */
  private lastReactionAt = 0;
  /** Timer clearing the transient activity notice; a new notice
   *  clears the previous timer first, so a second notice cannot be
   *  cleared early by the first timer. */
  private activityNoticeTimer: ReturnType<typeof setTimeout> | null = null;
  /** A screen-share start is in flight (picker open or produce()
   *  resolving). The producers.screen guard alone cannot stop two
   *  rapid toggles opening two pickers — both pass it before the
   *  first produce() resolves — so this flag serialises starts. */
  private screenShareStarting = false;
  private subtitleCapture: SubtitleCapture | null = null;
  private subtitlesOn = false;
  private subtitleSource = "en";
  private subtitleTarget = "hi";
  private localAudioTrack: MediaStreamTrack | null = null;
  private cameraInput: MediaStreamTrack | null = null;
  private cameraOutput: CameraEffectOutput | undefined;
  private cameraEffect: CameraEffect = "none";
  private cameraChanging = false;
  private readonly startingInputs = new Set<"audio" | "video">();
  private readonly pendingLocalStreams = new Set<MediaStream>();
  private translatedVoiceOn = false;
  private audioQueue: ArrayBuffer[] = [];
  private audioPlaying = false;
  private currentAudio: HTMLAudioElement | null = null;
  /** Quality analytics (Module 6): one 5s sampling timer. The
   *  previous byte counter per sample target (own outbound, one
   *  entry per remote peer's inbound) so bitrates are deltas;
   *  the per-peer sample history (capped) for the end-of-call
   *  averages; and whether this client already sent its final
   *  quality-report, so leave() and endMeeting() never double-send. */
  private qualityTimer: ReturnType<typeof setInterval> | null = null;
  private qualityPrevBytes = new Map<string, { bytes: number; at: number }>();
  private qualitySamples = new Map<string, PeerQualitySample[]>();
  private qualityReportSent = false;

  private opts: StartCallOpts;

  constructor(opts: StartCallOpts) {
    this.opts = opts;
    this.cameraEffect = opts.cameraEffect ?? "none";
  }

  private get dispatch(): AppDispatch {
    return this.opts.dispatch;
  }

  /**
   * Show a transient join/leave/mute notice, auto-cleared after ~4s
   * (same pattern as the mute-all notice, but with the timer held on
   * the engine so a new notice replaces the old timer instead of
   * racing it).
   */
  private setActivityNotice(notice: string): void {
    if (this.activityNoticeTimer) clearTimeout(this.activityNoticeTimer);
    this.dispatch(activityNoticeSet({ notice }));
    this.activityNoticeTimer = setTimeout(() => {
      this.activityNoticeTimer = null;
      this.dispatch(activityNoticeSet({ notice: null }));
    }, 4000);
  }

  /* ---------------- join / leave ---------------- */

  async join(): Promise<void> {
    if (this.joined) return;
    this.joined = true;
    const { roomId, name, avatarUrl, token } = this.opts;
    const dispatch = this.dispatch;
    dispatch(joinStarted({ roomId }));
    dispatch(micChanged({ on: false }));
    dispatch(camChanged({ on: false }));
    dispatch(cameraEffectChanged(this.cameraEffect));

    try {
      const socket: Socket = io(MEDIA_URL, { transports: ["websocket", "polling"] });
      this.socket = socket;
      // Reconnection: a drop after a successful join shows
      // "Reconnecting…" and, when the transport comes back, the
      // engine tears down and re-joins the same room (see
      // onSocketDisconnect / onSocketConnect below). Registered
      // before the first connect so no drop is missed; the handlers
      // no-op until the call is connected, and socket.io keeps its
      // default reconnection (on, infinite attempts, exponential
      // backoff) — unchanged, there is no concrete reason to tune it.
      socket.on("disconnect", (reason: string) => this.onSocketDisconnect(socket, reason));
      socket.on("connect", () => this.onSocketConnect(socket));
      await new Promise<void>((resolve, reject) => {
        socket.once("connect", () => resolve());
        socket.once("connect_error", (err: Error) => {
          // "websocket error" is all socket.io says for a dead TLS handshake
          // or refused connection — make it actionable.
          const detail =
            err?.message === "websocket error"
              ? `signaling websocket to ${MEDIA_URL} failed — is the gateway running, and is its certificate trusted in this browser? (open ${MEDIA_URL}/health here and accept it)`
              : (err?.message ?? "signaling connection failed");
          reject(new Error(detail));
        });
        setTimeout(() => reject(new Error("signaling connection timed out")), ACK_TIMEOUT_MS);
      });
      if (this.cancelled) return;

      socket.on("class-presenter", (change: { socketId: string; enabled: boolean }) => dispatch(presenterChanged(change)));
      // Waiting room: wired before join-room, so a waiting peer hears
      // admission/denial and moderators hear list updates. "admitted"
      // carries the full join ack and resolves the promise join()
      // awaits below; "not-admitted" and "waiting-closed" end the call
      // with a notice, like "removed".
      socket.on("waiting-updated", (msg: WaitingUpdatedIn) => {
        dispatch(waitingListSet({ waiting: msg.waiting ?? [] }));
      });
      socket.on("admitted", (ack: JoinAck) => {
        if (this.admitResolve) {
          const resolve = this.admitResolve;
          this.admitResolve = null;
          resolve(ack);
        } else {
          // join() has not started awaiting yet — hold the ack for it.
          this.admittedAck = ack;
        }
      });
      socket.on("not-admitted", (msg: NotAdmittedIn) => {
        this.leave();
        dispatch(
          meetingNoticeSet({ notice: "You were not admitted to the meeting by " + msg.by + "." }),
        );
      });
      socket.on("waiting-closed", (_msg: WaitingClosedIn) => {
        this.leave();
        dispatch(
          meetingNoticeSet({ notice: "The meeting ended before you were admitted." }),
        );
      });

      let joinAck = await emitAck<JoinAck>(
        socket,
        "join-room",
        buildJoinRoomPayload({
          roomId,
          name,
          avatarUrl,
          token,
          role: this.opts.classroomRole ?? "student",
          meetingId: this.opts.meetingId,
          joinToken: this.opts.joinToken,
        }),
      );
      if (joinAck.waiting) {
        // Parked in the waiting room: the socket stays open but no
        // media starts yet. The code below runs through the admitted
        // ack as a normal join once a moderator admits us; leaving
        // (or a denial) resolves null instead and join() returns.
        dispatch(ownRoleSet({ role: joinAck.role ?? "student" }));
        dispatch(
          waitingStatusChanged({ waiting: true, waitingReason: joinAck.waitingReason ?? "admission" }),
        );
        const admittedAck =
          this.admittedAck ??
          (await new Promise<JoinAck | null>((resolve) => {
            this.admitResolve = resolve;
          }));
        this.admittedAck = null;
        if (!admittedAck || this.cancelled) return;
        joinAck = admittedAck;
        dispatch(waitingStatusChanged({ waiting: false }));
      }
      if (!joinAck.routerRtpCapabilities) throw new Error("no RTP capabilities from server");
      dispatch(ownRoleSet({ role: joinAck.role ?? "student" }));
      dispatch(classroomFormatChanged(joinAck.format ?? "interactive"));
      dispatch(presentersLoaded(joinAck.presenterIds ?? []));
      // Moderators get the pending waiting-room peers in the join ack.
      if (joinAck.waitingList) dispatch(waitingListSet({ waiting: joinAck.waitingList }));
      // The room's current polls (open + closed) arrive in the join ack.
      dispatch(pollsReceived({ polls: joinAck.polls ?? [] }));
      // The room's current participation flags arrive in the join ack
      // too — including the admitted ack, which replaces joinAck above
      // for waiting-room joins. Absent means both flags are on.
      if (joinAck.participation) {
        dispatch(participationChanged(joinAck.participation));
      }
      // The room chat history arrives in the join ack; the admit ack
      // carries it too, since it replaces joinAck above when waiting.
      dispatch(
        chatHistorySet({
          messages: (joinAck.chatHistory ?? []).map((msg) => ({
            ...msg,
            id: msg.id,
            mine: msg.socketId === socket.id,
          })),
        }),
      );
      // A breakout session already running in this room arrives in the
      // join ack too, so a late joiner to the main room sees the roster.
      if (joinAck.breakoutSession) {
        dispatch(breakoutSessionSet({ session: joinAck.breakoutSession }));
      }
      // A recording already running when this client joins.
      if (joinAck.recording?.isRecording && joinAck.recording.startedAt) {
        dispatch(
          recordingStarted({
            startedAt: joinAck.recording.startedAt,
            startedBy: joinAck.recording.startedBy ?? "Host",
          }),
        );
      }
      // The whiteboard pages, the current page and its elements, and
      // the drawing flag arrive in the join ack (the admit ack carries
      // them too, since it replaces joinAck above for waiting-room
      // joins). Absent fields keep the joinStarted defaults: no pages,
      // no current page, no elements, drawing on.
      if (joinAck.whiteboardPages) {
        dispatch(whiteboardPagesSet({ pages: joinAck.whiteboardPages }));
      }
      if (joinAck.whiteboardCurrentPageId !== undefined) {
        dispatch(
          whiteboardCurrentPageChanged({
            pageId: joinAck.whiteboardCurrentPageId,
            elements: joinAck.whiteboardElements ?? [],
          }),
        );
      } else if (joinAck.whiteboardElements) {
        dispatch(whiteboardElementsSet({ elements: joinAck.whiteboardElements }));
      }
      if (joinAck.whiteboardDrawingEnabled !== undefined) {
        dispatch(whiteboardDrawingChanged({ enabled: joinAck.whiteboardDrawingEnabled }));
      }

      const device = new Device();
      await device.load({ routerRtpCapabilities: joinAck.routerRtpCapabilities });
      this.device = device;

      const wireTransport = async (direction: "send" | "recv"): Promise<mc.Transport> => {
        const params = await emitAck<TransportParams>(socket, "create-transport", { direction });
        const transport =
          direction === "send"
            ? device.createSendTransport(params)
            : device.createRecvTransport(params);
        transport.on("connect", ({ dtlsParameters }, callback, errback) => {
          emitAck(socket, "connect-transport", { transportId: transport.id, dtlsParameters })
            .then(() => callback())
            .catch(errback);
        });
        transport.on("connectionstatechange", (state) => {
          if (state === "failed" || state === "closed") {
            console.warn(`${direction} transport ${state}`);
          }
        });
        return transport;
      };

      const sendTransport = await wireTransport("send");
      sendTransport.on(
        "produce",
        ({ kind, rtpParameters, appData }, callback, errback) => {
          emitAck<{ producerId: string }>(socket, "produce", {
            transportId: sendTransport.id,
            kind,
            rtpParameters,
            appData,
          })
            .then(({ producerId }) => callback({ id: producerId }))
            .catch(errback);
        },
      );
      this.sendTransport = sendTransport;
      this.recvTransport = await wireTransport("recv");

      // Only request inputs explicitly enabled at entry. Each device can
      // fail independently while the participant still joins the room.
      const unavailable: string[] = [];
      for (const kind of entryInputKinds(this.opts.initialMedia)) {
        if (this.cancelled) return;
        if (!this.mayPublish(kind)) continue;
        await this.startLocalInput(kind).catch(() => unavailable.push(kind === "audio" ? "microphone" : "camera"));
      }
      if (this.cancelled) return;
      this.recordDevice("speaker", getStoredDeviceId("speaker") ?? undefined);

      // Existing peers + their producers.
      if (this.cancelled) return;
      for (const peer of joinAck.peers ?? []) {
        if (peer.socketId !== socket.id) {
          dispatch(
            peerJoined({ socketId: peer.socketId, name: peer.name, avatarUrl: peer.avatarUrl, role: peer.role }),
          );
        }
      }
      for (const info of joinAck.producers ?? []) {
        void this.consumeProducer(info);
      }

      // Live server events.
      socket.on("peer-joined", ({ socketId: id, name: n, avatarUrl: a, role }: PeerInfo) => {
        dispatch(peerJoined({ socketId: id, name: n, avatarUrl: a, role }));
        this.setActivityNotice(n + " joined");
      });
      socket.on("peer-left", (msg: PeerLeftIn) => {
        const id = msg.socketId;
        // Resolve the name BEFORE peerLeft removes the peer from state.
        const leftName =
          msg.name ??
          store.getState().call.peers.find((p) => p.socketId === id)?.name ??
          "A participant";
        for (const [producerId, meta] of this.producerMeta) {
          if (meta.socketId === id) this.dropProducer(producerId);
        }
        dispatch(peerLeft({ socketId: id }));
        this.setActivityNotice(leftName + " left");
      });
      socket.on("new-producer", (info: ServerProducerInfo) => {
        dispatch(
          peerJoined({ socketId: info.socketId, name: info.name, avatarUrl: info.avatarUrl, role: info.role }),
        );
        void this.consumeProducer(info);
      });
      socket.on("producer-closed", ({ producerId }: { producerId: string }) => {
        if (this.producers.audio?.id === producerId) {
          this.producers.audio.close();
          this.producers.audio = undefined;
          this.localAudioTrack = null;
          dispatch(micChanged({ on: false }));
          this.syncSubtitleCapture();
        } else if (this.producers.video?.id === producerId) {
          this.producers.video.close();
          this.producers.video = undefined;
          this.cameraOutput?.stop();
          this.cameraOutput = undefined;
          this.cameraInput?.stop();
          this.cameraInput = null;
          dispatch(camChanged({ on: false }));
        } else if (this.producers.screen?.id === producerId) {
          this.stopScreenShare();
        } else {
          this.dropProducer(producerId);
        }
      });
      socket.on("consumer-closed", ({ consumerId }: { consumerId: string }) => {
        const entry = this.consumers.get(consumerId);
        if (entry) this.dropProducer(entry.producerId);
      });
      const pausedHandler =
        (paused: boolean) =>
        ({ producerId }: { producerId: string }) => {
          // Own producer first: producerMeta only ever holds remote
          // producers, so the lookup below can never match it. A host
          // mute-all pauses my producer server-side; pause the local
          // producer too, so one tap unmutes afterwards — and sync the
          // own mic UI, which otherwise never updates.
          const ownAudioId = this.producers.audio?.id;
          if (ownAudioId && producerId === ownAudioId) {
            if (paused) {
              void this.producers.audio?.pause();
              dispatch(micChanged({ on: false }));
            } else {
              void this.producers.audio?.resume();
              dispatch(micChanged({ on: true }));
            }
            return;
          }
          // Own camera, mirror of the audio path above: a moderator
          // disabling my camera pauses my producer server-side, and
          // the local client is not in peers[], so the peerCamMuted
          // lookup below could never match it — without this, my own
          // camera UI never updated and one tap could not turn it
          // back on. Pausing the local producer keeps the toggle
          // working the same way as the mic after a mute-all.
          const ownVideoId = this.producers.video?.id;
          if (ownVideoId && producerId === ownVideoId) {
            if (paused) {
              void this.producers.video?.pause();
              dispatch(camChanged({ on: false }));
            } else {
              void this.producers.video?.resume();
              dispatch(camChanged({ on: true }));
            }
            return;
          }
          const meta = this.producerMeta.get(producerId);
          if (!meta) return;
          if (meta.kind === "audio") {
            dispatch(peerAudioMuted({ socketId: meta.socketId, muted: paused }));
          } else if (meta.source !== "screen") {
            dispatch(
              peerCamMuted({ socketId: meta.socketId, producerId, muted: paused }),
            );
          }
        };
      socket.on("producer-paused", pausedHandler(true));
      socket.on("producer-resumed", pausedHandler(false));
      socket.on("active-speaker", ({ producerId }: { producerId: string | null }) => {
        const localAudioId = this.producers.audio?.id;
        dispatch(localSpeakingChanged({ speaking: !!producerId && producerId === localAudioId }));
        const socketId = producerId ? (this.producerMeta.get(producerId)?.socketId ?? null) : null;
        dispatch(speakersUpdated({ socketId }));
      });
      socket.on("chat-message", (msg: ChatMessageIn) => {
        const mine = msg.socketId === socket.id;
        dispatch(
          chatMessageReceived({
            message: {
              ...msg,
              // Prefer the server-assigned id: it is what dedup and
              // delete key on. The synthesized id is only a fallback
              // for a server that does not send one yet.
              id:
                msg.id ??
                msg.at + "-" + msg.socketId + "-" + Math.random().toString(36).slice(2, 8),
              mine,
            },
          }),
        );
      });
      socket.on("chat-message-deleted", (msg: ChatMessageDeletedIn) => {
        dispatch(chatMessageDeleted({ id: msg.id }));
      });
      socket.on("private-message", (msg: PrivateMessageIn) => {
        const mine = msg.socketId === socket.id;
        dispatch(
          directMessageReceived({
            message: {
              ...msg,
              id: msg.at + "-" + msg.socketId + "-" + Math.random().toString(36).slice(2, 8),
              mine,
            },
          }),
        );
      });
      socket.on("reaction", (msg: ReactionIn) => {
        const mine = msg.socketId === socket.id;
        dispatch(
          reactionReceived({
            reaction: {
              ...msg,
              id: msg.at + "-" + msg.socketId + "-" + Math.random().toString(36).slice(2, 8),
              mine,
            },
          }),
        );
      });
      socket.on("hand-raise", (msg: HandRaiseIn) => {
        dispatch(
          handRaiseReceived({
            socketId: msg.socketId,
            name: msg.name,
            raised: msg.raised,
          }),
        );
      });
      socket.on("role-changed", (msg: RoleChangedIn) => {
        dispatch(peerRoleChanged({ socketId: msg.socketId, role: msg.role }));
      });
      socket.on("meeting-locked", (msg: MeetingLockedIn) => {
        dispatch(roomLockChanged({ locked: msg.locked }));
      });
      socket.on("poll-created", (msg: PollIn) => {
        dispatch(pollReceived({ poll: msg.poll }));
      });
      socket.on("poll-updated", (msg: PollIn) => {
        dispatch(pollReceived({ poll: msg.poll }));
      });
      socket.on("poll-closed", (msg: PollIn) => {
        dispatch(pollReceived({ poll: msg.poll }));
      });
      socket.on("class-question-updated", ({ question }: { question: ClassroomQuestion }) => dispatch(questionUpdated(question)));
      socket.on("class-question-removed", ({ id }: { id: string }) => dispatch(questionRemoved(id)));
      socket.on("participation-changed", (msg: ParticipationChangedIn) => {
        dispatch(
          participationChanged({
            reactionsEnabled: msg.reactionsEnabled,
            pollVotingEnabled: msg.pollVotingEnabled,
          }),
        );
      });
      socket.on("removed", (msg: RemovedIn) => {
        // leave() resets the call state; the notice is set after it, so it survives.
        this.leave();
        dispatch(
          meetingNoticeSet({ notice: "You were removed from the meeting by " + msg.by + "." }),
        );
      });
      socket.on("meeting-ended", (msg: MeetingEndedIn) => {
        this.leave();
        dispatch(meetingNoticeSet({ notice: "The meeting was ended by " + msg.by + "." }));
      });
      socket.on("mute-all", (msg: MuteAllIn) => {
        dispatch(
          muteAllNoticeSet({
            notice: msg.by + " muted everyone (" + msg.count + " participants).",
          }),
        );
        setTimeout(() => {
          dispatch(muteAllNoticeSet({ notice: null }));
        }, 4000);
      });
      socket.on("participant-muted", (msg: ParticipantMutedIn) => {
        this.setActivityNotice(msg.by + " muted " + msg.name);
      });
      socket.on("participant-video-disabled", (msg: ParticipantVideoDisabledIn) => {
        this.setActivityNotice(msg.by + " turned off " + msg.name + "'s camera");
      });
      socket.on("subtitle", (msg: SubtitleIn) => {
        // Subtitles are a per-listener choice: they only reach Redux when
        // this client has them on. The speaker's capture only runs when
        // the speaker has them on, so a room with subtitles off sends no
        // audio anywhere.
        if (!this.subtitlesOn) return;
        const mine = msg.socketId === socket.id;
        dispatch(
          subtitleReceived({
            subtitle: {
              ...msg,
              mine,
            },
          }),
        );
      });
      // Whiteboard (interactive board): the server broadcasts every
      // change to the whole room including the sender, so the sender
      // sees its own element through this echo — the same pattern as
      // chat and reactions, no local dispatch on send. The old
      // whiteboard-stroke event is gone on this client: the server
      // wraps it into a stroke element and broadcasts whiteboard-element.
      socket.on("whiteboard-element", (msg: WhiteboardElementIn) => {
        dispatch(whiteboardElementReceived({ element: msg.element }));
      });
      socket.on("whiteboard-elements-removed", (msg: WhiteboardElementsRemovedIn) => {
        dispatch(whiteboardElementsRemoved({ pageId: msg.pageId, ids: msg.ids }));
      });
      socket.on("whiteboard-cleared", (msg: WhiteboardClearedIn) => {
        dispatch(whiteboardCleared({ pageId: msg.pageId, by: msg.by, at: msg.at }));
      });
      socket.on("whiteboard-page-added", (msg: WhiteboardPageAddedIn) => {
        dispatch(whiteboardPageAdded({ page: msg.page }));
      });
      socket.on("whiteboard-page-changed", (msg: WhiteboardPageChangedIn) => {
        dispatch(
          whiteboardCurrentPageChanged({ pageId: msg.pageId, elements: msg.elements }),
        );
      });
      socket.on("whiteboard-pages-set", (msg: WhiteboardPagesSetIn) => {
        dispatch(whiteboardPagesSet({ pages: msg.pages }));
      });
      socket.on("whiteboard-drawing-changed", (msg: WhiteboardDrawingChangedIn) => {
        dispatch(whiteboardDrawingChanged({ enabled: msg.enabled }));
      });
      socket.on("subtitle-audio", (msg: SubtitleAudioIn) => {
        // Translated voice is a per-listener choice: clips only play
        // when this client has it on. The queue is capped so a fast
        // speaker cannot pile up stale clips.
        if (!this.translatedVoiceOn) return;
        this.audioQueue.push(msg.audio);
        if (this.audioQueue.length > 3) this.audioQueue.shift();
        this.playNextTranslatedClip();
      });
      socket.on("recording-started", (msg: RecordingStartedIn) => {
        dispatch(recordingStarted({ startedAt: msg.startedAt, startedBy: msg.startedBy }));
      });
      socket.on("recording-stopped", (_msg: RecordingStoppedIn) => {
        dispatch(recordingStopped());
      });
      // Breakout rooms (Module 6): session broadcasts reach the main
      // room only; a move/recall instruction reaches one peer directly
      // (or a whole breakout room). A move is a leave + re-join of the
      // breakout room id through the normal join path — see switchRoom.
      socket.on("breakout-created", (msg: BreakoutCreatedIn) => {
        dispatch(breakoutSessionSet({ session: msg.session }));
      });
      socket.on("breakout-updated", (msg: BreakoutUpdatedIn) => {
        dispatch(breakoutSessionSet({ session: msg.session }));
      });
      socket.on("breakout-moved", (msg: BreakoutMovedIn) => {
        // breakoutIndex null = back in the main room (move-to-main);
        // visit true = the host visiting a breakout (visit-breakout).
        this.switchRoom(msg.roomId, msg.session, msg.breakoutIndex, msg.visit);
      });
      socket.on("breakout-recalled", (msg: BreakoutRecalledIn) => {
        // Main-room peers just clear the session (the host is never
        // moved); a peer inside a breakout returns to the main room.
        // The notice goes after the switch: switchRoom tears the old
        // engine down (callEnded wipes Redux), so a notice set before
        // it would be lost.
        if (store.getState().call.myBreakoutIndex !== null) {
          this.switchRoom(msg.mainRoomId, null, null);
        } else {
          dispatch(breakoutRecalled());
        }
        if (msg.reason === "time-up") {
          this.setActivityNotice("Breakout time is up — everyone is back in the main room");
        }
      });
      socket.on("breakout-broadcast", (msg: BreakoutBroadcastIn) => {
        // Chat-style: the host's message renders in the room chat, with
        // the unread badge when the panel is closed — same as chat.
        dispatch(
          chatMessageReceived({
            message: {
              ...msg,
              id: msg.at + "-" + msg.socketId + "-" + Math.random().toString(36).slice(2, 8),
              mine: false,
            },
          }),
        );
      });

      if (this.cancelled) return;
      dispatch(joinConnected({ socketId: socket.id ?? "" }));
      if (unavailable.length > 0) {
        this.setActivityNotice(`Couldn’t start your ${unavailable.join(" or ")}. Check device permissions and try again.`);
      }
      this.syncSubtitleCapture();
      this.startQualitySampling();
    } catch (err) {
      if (!this.cancelled) {
        // A failure after join-room (device load, transport setup,
        // getUserMedia) must not leave this client in the room as a
        // ghost peer with no media: disconnect first, then report.
        // leave() flips `cancelled`, so clear it again afterwards —
        // this engine is spent either way, a re-join starts a new one.
        if (this.socket) {
          this.leave();
          this.cancelled = false;
        }
        dispatch(joinFailed({ error: err instanceof Error ? err.message : String(err) }));
      }
    }
  }

  leave(): void {
    this.cancelled = true;
    // A pending activity-notice timer must not fire after the call
    // ends and clear a later call's notice.
    if (this.activityNoticeTimer) {
      clearTimeout(this.activityNoticeTimer);
      this.activityNoticeTimer = null;
    }
    // Quality: send the final averaged report on the still-open
    // socket before anything is torn down, then stop the sampler
    // so no tick fires mid-teardown. Best-effort — a missing report
    // just means this peer is absent from the room summary.
    this.sendQualityReport();
    this.stopQualitySampling();
    // Unpark join() if it is awaiting admission in the waiting room.
    if (this.admitResolve) {
      const resolve = this.admitResolve;
      this.admitResolve = null;
      resolve(null);
    }
    this.admittedAck = null;
    // Leaving cancels any pending rejoin: a socket that reconnects
    // after this must not resurrect the call.
    this.reconnectPending = false;
    this.subtitleCapture?.stop();
    this.subtitleCapture = null;
    this.subtitlesOn = false;
    this.subtitleSource = "en";
    this.subtitleTarget = "hi";
    this.localAudioTrack = null;
    this.cameraOutput?.stop();
    this.cameraOutput = undefined;
    this.cameraInput?.stop();
    this.cameraInput = null;
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio = null;
    }
    this.audioQueue = [];
    this.audioPlaying = false;
    this.translatedVoiceOn = false;
    for (const p of [this.producers.audio, this.producers.video, this.producers.screen]) {
      try {
        p?.close();
      } catch {
        /* ignore */
      }
    }
    this.producers = {};
    for (const { consumer } of this.consumers.values()) {
      try {
        consumer.close();
      } catch {
        /* ignore */
      }
    }
    this.consumers.clear();
    this.producerMeta.clear();
    this.consuming.clear();
    try {
      this.sendTransport?.close();
    } catch {
      /* ignore */
    }
    try {
      this.recvTransport?.close();
    } catch {
      /* ignore */
    }
    this.sendTransport = null;
    this.recvTransport = null;
    this.device = null;
    for (const stream of this.pendingLocalStreams) {
      stream.getTracks().forEach((track) => track.stop());
    }
    this.pendingLocalStreams.clear();
    streamRegistry.clear();
    const socket = this.socket;
    this.socket = null;
    if (this.qualityReportSent && socket?.connected) {
      // Give the quality-report a moment to flush before the socket
      // goes away; the server stores it on arrival.
      setTimeout(() => socket.disconnect(), 300);
    } else {
      socket?.disconnect();
    }
    this.joined = false;
    this.handRaised = false;
    this.dispatch(callEnded());
  }

  /* ---------------- reconnection ---------------- */

  /**
   * The signaling socket dropped after a successful join. socket.io
   * keeps retrying the transport with its defaults; when it comes
   * back, onSocketConnect below drives the rejoin. Deliberate
   * disconnects and drops before the first successful join never
   * reach here (see the guards, and shouldReconnectOnDisconnect
   * in ./reconnect.ts). While reconnecting, the Leave button still
   * works: leave() sets cancelled and clears reconnectPending, so
   * no rejoin can follow it.
   */
  private onSocketDisconnect(socket: Socket, reason: string): void {
    if (this.cancelled || this.socket !== socket) return;
    if (!shouldReconnectOnDisconnect(reason)) return;
    if (store.getState().call.status !== "connected") return;
    if (this.reconnectPending) return;
    this.reconnectPending = true;
    this.dispatch(connectionLost());
  }

  /**
   * The socket connected again after a drop. The "connect" event
   * fires on every (re)connection, and the reconnectPending flag is
   * what tells a reconnect apart from the first connect — the
   * manager's "reconnect" event would work too, but this hook needs
   * no manager access and cannot fire before join() has seen the
   * first connect. The rejoin is a full teardown-and-rejoin, the
   * same pattern switchRoom uses: the server already removed this
   * peer when the socket dropped, so the old transports and
   * producers are stale and must not survive.
   */
  private onSocketConnect(socket: Socket): void {
    if (!this.reconnectPending || this.cancelled || this.socket !== socket) return;
    this.reconnectPending = false;
    this.rejoinAfterReconnect();
  }

  /**
   * Rejoin the same room after a transport drop. Layout, filmstrip,
   * pin and per-peer local mutes are snapshotted before the teardown and
   * restored after startCall: join() dispatches joinStarted
   * synchronously inside startCall, so these dispatches land in the
   * fresh state and survive. The pin is restored only in speaker view —
   * pinning switches the layout to speaker, so restoring a pin over a
   * list or gallery layout would silently flip the layout back. Device ids are NOT restored here — the
   * fresh join re-populates them from localStorage. The access token
   * is read live from the store (it refreshes periodically) instead
   * of reusing the possibly stale join-time token. If the rejoin
   * itself fails, join() reports joinFailed and the call shows the
   * existing failed UI. Chat, polls, whiteboard and breakout state
   * are not carried across — the fresh join re-fetches them from the
   * join ack — and a pinned peer who never returns leaves a stale
   * pin that resolveLargeTileId simply falls through. Preserve the mic
   * and camera state so reconnecting does not turn a muted device on.
   */
  private rejoinAfterReconnect(): void {
    const { call, auth } = store.getState();
    const view = snapshotViewState(call);
    const token = auth.accessToken ?? this.opts.token;
    const opts: StartCallOpts = { ...this.opts, token, cameraEffect: this.cameraEffect, initialMedia: { micOn: call.micOn, camOn: call.camOn } };
    const dispatch = this.dispatch;
    this.leave();
    startCall(opts);
    dispatch(layoutChanged({ layout: view.layout }));
    dispatch(speakerStripChanged({ strip: view.speakerStrip }));
    if (view.layout === "speaker" && view.pinnedSocketId !== null) {
      dispatch(pinChanged({ socketId: view.pinnedSocketId }));
    }
    for (const socketId of view.mutedSocketIds) {
      dispatch(peerLocalMuteToggled({ socketId }));
    }
  }

  /* ---------------- media ---------------- */

  private async consumeProducer(info: ServerProducerInfo): Promise<void> {
    const socket = this.socket;
    const device = this.device;
    const recvTransport = this.recvTransport;
    if (!socket || !device || !recvTransport) return;
    if (this.consuming.has(info.producerId) || this.producerMeta.has(info.producerId)) return;
    this.consuming.add(info.producerId);
    try {
      const ack = await emitAck<ConsumeAck>(socket, "consume", {
        transportId: recvTransport.id,
        producerId: info.producerId,
        rtpCapabilities: device.rtpCapabilities,
      });
      if (!ack.id || !ack.kind || !ack.rtpParameters) throw new Error("bad consume ack");
      const consumer = await recvTransport.consume({
        id: ack.id,
        producerId: info.producerId,
        kind: ack.kind,
        rtpParameters: ack.rtpParameters,
      });
      this.producerMeta.set(info.producerId, {
        socketId: info.socketId,
        kind: ack.kind,
        source: info.source,
      });
      this.consumers.set(consumer.id, { consumer, producerId: info.producerId });
      const stream = new MediaStream([consumer.track]);
      this.dispatch(
        peerJoined({ socketId: info.socketId, name: info.name, avatarUrl: info.avatarUrl, role: info.role }),
      );
      if (ack.kind === "video") {
        if (info.source === "screen") {
          streamRegistry.set(`screen-${info.producerId}`, stream);
          this.dispatch(
            peerScreenStarted({ socketId: info.socketId, producerId: info.producerId }),
          );
        } else {
          streamRegistry.set(`cam-${info.producerId}`, stream);
          this.dispatch(
            peerCamStarted({
              socketId: info.socketId,
              producerId: info.producerId,
              muted: info.paused ?? false,
            }),
          );
        }
      } else {
        streamRegistry.set(`audio-${info.producerId}`, stream);
        this.dispatch(
          peerAudioStarted({
            socketId: info.socketId,
            producerId: info.producerId,
            muted: info.paused ?? false,
          }),
        );
      }
      await emitAck(socket, "resume-consumer", { consumerId: consumer.id });
    } catch (err) {
      console.warn("consume failed", info.producerId, err);
    } finally {
      this.consuming.delete(info.producerId);
    }
  }

  /** Remove every trace of a producer (tile, audio element, consumer). */
  private dropProducer(producerId: string): void {
    const meta = this.producerMeta.get(producerId);
    this.producerMeta.delete(producerId);
    for (const [consumerId, entry] of this.consumers) {
      if (entry.producerId === producerId) {
        try {
          entry.consumer.close();
        } catch {
          /* already closed */
        }
        this.consumers.delete(consumerId);
      }
    }
    if (!meta) return;
    if (meta.kind === "audio") {
      streamRegistry.remove(`audio-${producerId}`);
      this.dispatch(peerAudioStopped({ socketId: meta.socketId, producerId }));
    } else if (meta.source === "screen") {
      streamRegistry.remove(`screen-${producerId}`);
      this.dispatch(peerScreenStopped({ socketId: meta.socketId, producerId }));
    } else {
      streamRegistry.remove(`cam-${producerId}`);
      this.dispatch(peerCamStopped({ socketId: meta.socketId, producerId }));
    }
  }

  /* ---------------- actions ---------------- */

  private mayPublish(kind: "audio" | "video"): boolean {
    const { format, myRole, presenterIds } = store.getState().call;
    return canPublishClassroomMedia(format, myRole, kind, presenterIds.includes(this.socket?.id ?? ""));
  }

  private async startLocalInput(kind: "audio" | "video"): Promise<void> {
    const transport = this.sendTransport;
    if (!transport || this.cancelled || this.producers[kind] || this.startingInputs.has(kind)) return;
    this.startingInputs.add(kind);

    let stream: MediaStream | undefined;
    let effect: CameraEffectOutput | undefined;
    try {
      const isAudio = kind === "audio";
      const deviceKind = isAudio ? "mic" : "cam";
      const deviceId = getStoredDeviceId(deviceKind);
      const preferredDevice = deviceId ? { deviceId: { ideal: deviceId } } : {};
      const constraints = isAudio
        ? { audio: deviceId ? preferredDevice : true }
        : { video: { ...preferredDevice, width: { ideal: 1280 }, height: { ideal: 720 } } };
      stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (this.cancelled) return;
      this.pendingLocalStreams.add(stream);
      const track = stream.getTracks().find((item) => item.kind === kind);
      if (!track) throw new Error(`No ${kind} track available`);

      if (!isAudio && this.cameraEffect !== "none") effect = await createCameraEffect(track, this.cameraEffect);
      if (this.cancelled || !this.mayPublish(kind)) return;
      const outgoing = effect?.track ?? track;
      const producer = await transport.produce(isAudio
        ? { track, appData: { source: "mic" } }
        : {
          track: outgoing,
          stopTracks: false,
          appData: { source: "cam" },
          encodings: [
            { maxBitrate: 100_000, scalabilityMode: "S1T3" },
            { maxBitrate: 300_000, scalabilityMode: "S1T3" },
            { maxBitrate: 900_000, scalabilityMode: "S1T3" },
          ],
          codecOptions: { videoGoogleStartBitrate: 1000 },
        });

      if (this.cancelled) {
        producer.close();
        return;
      }
      this.producers[kind] = producer;
      this.replaceLocalTrack(null, outgoing);
      if (!isAudio) {
        this.cameraInput = track;
        this.cameraOutput = effect;
        effect = undefined;
      }
      this.pendingLocalStreams.delete(stream);
      stream = undefined; // The registry owns the track after publication.
      if (isAudio) this.localAudioTrack = track;
      this.recordDevice(deviceKind, track.getSettings().deviceId);
      this.dispatch(isAudio ? micChanged({ on: true }) : camChanged({ on: true }));
    } finally {
      effect?.stop();
      if (stream) {
        this.pendingLocalStreams.delete(stream);
        stream.getTracks().forEach((track) => track.stop());
      }
      this.startingInputs.delete(kind);
    }
  }

  private async toggleLocalInput(kind: "audio" | "video"): Promise<void> {
    if (store.getState().call.status !== "connected" || !this.mayPublish(kind)) return;
    const producer = this.producers[kind];
    const isAudio = kind === "audio";
    try {
      if (!producer) {
        await this.startLocalInput(kind);
      } else {
        const on = producer.paused;
        if (on) producer.resume();
        else producer.pause();
        this.dispatch(isAudio ? micChanged({ on }) : camChanged({ on }));
        if (this.socket) {
          void emitAck(this.socket, on ? "resume-producer" : "pause-producer", { producerId: producer.id }).catch(() => {});
        }
      }
      if (isAudio && !this.cancelled) this.syncSubtitleCapture();
    } catch {
      if (!this.cancelled) this.setActivityNotice(`Couldn’t start your ${isAudio ? "microphone" : "camera"}. Check your browser permissions.`);
    }
  }

  toggleMic(): Promise<void> {
    return this.toggleLocalInput("audio");
  }

  toggleCamera(): Promise<void> {
    return this.toggleLocalInput("video");
  }

  /** Remember a device choice in Redux and localStorage. A missing id
   *  (no track acquired, nothing stored) is a no-op. */
  private recordDevice(kind: StoredDeviceKind, deviceId: string | undefined): void {
    if (!deviceId) return;
    storeDeviceId(kind, deviceId);
    if (kind === "mic") this.dispatch(devicesChanged({ micDeviceId: deviceId }));
    else if (kind === "cam") this.dispatch(devicesChanged({ cameraDeviceId: deviceId }));
    else this.dispatch(devicesChanged({ audioOutputDeviceId: deviceId }));
  }

  /** Swap one track of the "local-cam" registry stream in place, so
   *  the local preview follows a mic/camera switch without the
   *  stream (or the call) being re-created. */
  private replaceLocalTrack(
    oldTrack: MediaStreamTrack | null | undefined,
    newTrack: MediaStreamTrack,
  ): void {
    const local = streamRegistry.get("local-cam") ?? new MediaStream();
    if (oldTrack) local.removeTrack(oldTrack);
    local.addTrack(newTrack);
    streamRegistry.set("local-cam", local);
  }

  /** Switch microphone without rejoining: capture from the new device
   *  and replaceTrack on the mic producer. A paused producer (mic off)
   *  stays paused across replaceTrack, so a switch while muted stays
   *  muted; no pause/resume signalling is sent. Throws when the new
   *  device cannot be captured — the old track keeps running. */
  async switchMicrophone(deviceId: string): Promise<void> {
    const producer = this.producers.audio;
    if (!producer) {
      this.recordDevice("mic", deviceId);
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: { ideal: deviceId } },
    });
    const [newTrack] = stream.getAudioTracks();
    if (!newTrack) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const oldTrack = this.localAudioTrack;
    try {
      await producer.replaceTrack({ track: newTrack });
    } catch (err) {
      newTrack.stop();
      throw err;
    }
    this.localAudioTrack = newTrack;
    this.replaceLocalTrack(oldTrack, newTrack);
    oldTrack?.stop();
    this.recordDevice("mic", newTrack.getSettings().deviceId);
    // The subtitle capture holds the old track: restart it so live
    // subtitles keep capturing from the new mic (a no-op when
    // subtitles are off or the mic is paused).
    this.subtitleCapture?.stop();
    this.subtitleCapture = null;
    this.syncSubtitleCapture();
  }

  /** Switch camera without rejoining: same replaceTrack pattern as
   *  the microphone. No renegotiation, no room change. */
  async switchCamera(deviceId: string): Promise<void> {
    const producer = this.producers.video;
    if (!producer) {
      this.recordDevice("cam", deviceId);
      return;
    }
    if (this.cameraChanging) throw new Error("The camera is already being changed.");
    this.cameraChanging = true;
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, deviceId: { ideal: deviceId } },
      });
      const [source] = stream.getVideoTracks();
      if (!source || this.cancelled) return;
      this.pendingLocalStreams.add(stream);
      await this.replaceCameraOutput(source, this.cameraEffect, producer);
      this.pendingLocalStreams.delete(stream);
      stream = undefined;
      this.recordDevice("cam", source.getSettings().deviceId);
    } finally {
      this.cameraChanging = false;
      if (stream) {
        this.pendingLocalStreams.delete(stream);
        stream.getTracks().forEach((track) => track.stop());
      }
    }
  }

  async setCameraEffect(effect: CameraEffect): Promise<void> {
    if (!this.mayPublish("video")) return;
    if (effect !== "none" && !supportsCameraEffects()) throw new Error("Camera effects are unavailable in this browser.");
    if (this.cameraChanging || this.startingInputs.has("video")) throw new Error("The camera is already being changed.");
    if (effect === this.cameraEffect) return;
    this.cameraChanging = true;
    try {
      if (this.cameraInput && this.producers.video) {
        await this.replaceCameraOutput(this.cameraInput, effect, this.producers.video);
      }
      this.cameraEffect = effect;
      this.dispatch(cameraEffectChanged(effect));
    } finally {
      this.cameraChanging = false;
    }
  }

  private async replaceCameraOutput(source: MediaStreamTrack, effect: CameraEffect, producer: mc.Producer): Promise<void> {
    const next = effect === "none" ? undefined : await createCameraEffect(source, effect);
    const outgoing = next?.track ?? source;
    const previous = this.cameraOutput?.track ?? this.cameraInput;
    try {
      if (this.cancelled || this.producers.video !== producer) throw new Error("The camera is no longer connected.");
      await producer.replaceTrack({ track: outgoing });
      if (this.cancelled || this.producers.video !== producer) throw new Error("The camera is no longer connected.");
    } catch (failure) {
      next?.stop();
      throw failure;
    }

    this.replaceLocalTrack(previous, outgoing);
    this.cameraOutput?.stop();
    if (source !== this.cameraInput) this.cameraInput?.stop();
    this.cameraInput = source;
    this.cameraOutput = next;
  }

  /** Choose the audio-output device. There is no producer involved:
   *  the choice is remembered and the peer audio elements apply it
   *  with setSinkId (see AudioEl in CallPage). */
  setAudioOutputDevice(deviceId: string): void {
    this.recordDevice("speaker", deviceId);
  }

  private stopScreenShare(): void {
    const producer = this.producers.screen;
    if (producer) {
      try {
        producer.close();
      } catch {
        /* ignore */
      }
      this.producers.screen = undefined;
    }
    const stream = streamRegistry.get("local-screen");
    streamRegistry.remove("local-screen");
    stream?.getTracks().forEach((t) => t.stop());
    this.dispatch(screenShareChanged({ sharing: false }));
  }

  private async startScreenShare(): Promise<void> {
    const sendTransport = this.sendTransport;
    if (!sendTransport || !this.mayPublish("video") || this.producers.screen || this.screenShareStarting) return;
    if (!isScreenShareSupported()) {
      this.dispatch(
        screenShareErrorSet({
          error: "Screen sharing is not available in this browser. Try a recent Chrome, Edge or Firefox.",
        }),
      );
      return;
    }
    this.screenShareStarting = true;
    this.dispatch(screenShareErrorSet({ error: null }));
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const [track] = stream.getVideoTracks();
      if (!track) {
        stream.getTracks().forEach((t) => t.stop());
        this.dispatch(
          screenShareErrorSet({
            error: "No screen was selected. Try again and pick a screen, window or tab.",
          }),
        );
        return;
      }
      const producer = await sendTransport.produce({
        track,
        appData: { source: "screen" },
        encodings: [{ maxBitrate: 2_500_000 }],
        codecOptions: { videoGoogleStartBitrate: 1000 },
      });
      this.producers.screen = producer;
      streamRegistry.set("local-screen", stream);
      this.dispatch(screenShareChanged({ sharing: true }));
      track.onended = () => this.stopScreenShare();
    } catch (err) {
      // A failed produce() leaves the captured track running, so the
      // browser keeps showing its sharing indicator with no tile and
      // no state — stop the capture before reporting the failure.
      stream?.getTracks().forEach((t) => t.stop());
      this.dispatch(screenShareErrorSet({ error: screenShareErrorMessage(err) }));
    } finally {
      this.screenShareStarting = false;
    }
  }

  async toggleScreenShare(): Promise<void> {
    if (this.producers.screen) this.stopScreenShare();
    else await this.startScreenShare();
  }

  /**
   * Send a room chat message. Returns true only when the server acked
   * it — false on an ack error, a timeout, no socket, or empty text —
   * so the UI can surface a send failure instead of silently
   * dropping the message. The server echoes the message back to the
   * room (including the sender), so there is no local dispatch here.
   */
  async sendChat(text: string): Promise<boolean> {
    const socket = this.socket;
    const clean = text.trim();
    if (!socket || !clean) return false;
    try {
      await emitAck(socket, "chat-message", { text: clean });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Delete one room chat message by its server id. Returns true only
   * when the server acked it; the server then broadcasts
   * chat-message-deleted to the room, which is what removes it from
   * the list — no local dispatch here. Delete is sender- or
   * moderator-only; the server enforces it.
   */
  async deleteChatMessage(id: string): Promise<boolean> {
    const socket = this.socket;
    if (!socket || !id) return false;
    try {
      await emitAck(socket, "delete-chat-message", { id });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Send a 1:1 direct message. Throws on rejection (recipient left
   * the room, empty text) so the UI can show the reason. The server
   * echoes the message back to the sender, so there is no local
   * dispatch here — same pattern as room chat.
   */
  async sendPrivateMessage(toSocketId: string, text: string): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    const clean = text.trim();
    if (!clean) return;
    await emitAck(socket, "private-message", { toSocketId, text: clean });
  }

  openDirectThread(peerSocketId: string, peerName: string): void {
    this.dispatch(directThreadOpened({ peerSocketId, peerName }));
  }

  closeDirectThread(): void {
    this.dispatch(directThreadClosed());
  }

  /**
   * Share a file in the room chat. The file goes up over HTTP (multipart
   * to the media-service through the gateway); the service broadcasts a
   * chat-message carrying the file back to the room, so the sender sees
   * it through the same echo as text — no local dispatch here. Throws on
   * a rejected file or a failed upload so the UI can show the reason.
   */
  async sendChatFile(file: File): Promise<void> {
    const socket = this.socket;
    if (!socket || !file) return;
    const problem = checkChatFile(file);
    if (problem) throw new Error(problem);
    const form = new FormData();
    form.append("file", file);
    form.append("roomId", this.opts.roomId);
    form.append("socketId", socket.id ?? "");
    // Logged-in uploaders identify with their access token (read live
    // from the store, as the RTK Query baseQuery does); guests send no
    // header and keep the socketId-in-room check on the server.
    const token = store.getState().auth.accessToken;
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = "Bearer " + token;
    const res = await fetch(chatFilesUploadUrl(), { method: "POST", headers, body: form });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? "file upload failed");
    }
  }

  async sendReaction(emoji: string): Promise<void> {
    const socket = this.socket;
    if (!socket || !emoji) return;
    // Client-side 500 ms throttle: ignore a send within 500 ms of the
    // previous one. The server enforces the same gap; this just stops
    // the tray spamming it.
    const now = Date.now();
    if (now - this.lastReactionAt < 500) return;
    this.lastReactionAt = now;
    // The server echoes the reaction back to the whole room (including us),
    // so there is no local dispatch here — same pattern as chat.
    await emitAck(socket, "reaction", { emoji }).catch(() => {});
  }

  async toggleHandRaise(): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    const raised = !this.handRaised;
    this.handRaised = raised;
    // The server echoes hand-raise back to the whole room (including us),
    // which is what updates Redux — same pattern as reactions.
    await emitAck(socket, "hand-raise", { raised }).catch(() => {
      this.handRaised = !raised;
    });
  }

  /**
   * Live subtitles on/off. Capture only runs while subtitles are on, the
   * mic is live (producer unpaused) and the local audio track is live.
   * The server echoes subtitles back to the whole room (including us),
   * same pattern as reactions.
   */
  setSubtitles(on: boolean, source: string = "en", target: string = "hi"): void {
    this.subtitlesOn = on;
    this.subtitleSource = source;
    this.subtitleTarget = target;
    this.dispatch(subtitlesChanged({ on, source, target }));
    this.syncSubtitleCapture();
  }

  private syncSubtitleCapture(): void {
    const socket = this.socket;
    const track = this.localAudioTrack;
    const micLive = !!this.producers.audio && !this.producers.audio.paused;
    if (!this.subtitlesOn || !socket || !track || track.readyState !== "live" || !micLive) {
      this.subtitleCapture?.stop();
      this.subtitleCapture = null;
      return;
    }
    if (this.subtitleCapture) return;
    const capture = new SubtitleCapture(new MediaStream([track]), {
      onAudio: (blob) => {
        // "busy" just means another speaker's chunk is being processed —
        // the next 4s chunk follows, so it is not an error.
        socket.emit(
          "audio-chunk",
          { audio: blob, source: this.subtitleSource, target: this.subtitleTarget },
          () => {},
        );
      },
    });
    this.subtitleCapture = capture;
    capture.start();
  }

  /**
   * Translated voice on/off (Milestone 4). The choice is reported to
   * the media-service so it only synthesizes when at least one peer in
   * the room wants clips. Peer audio is ducked while a clip plays (see
   * translatedAudioPlaying).
   */
  setTranslatedVoice(on: boolean): void {
    this.translatedVoiceOn = on;
    this.dispatch(translatedVoiceChanged({ on }));
    const socket = this.socket;
    if (socket) {
      emitAck(socket, "translated-voice", { on }).catch(() => {});
    }
    if (!on) {
      this.audioQueue = [];
    }
  }

  /** Play queued Hindi clips one at a time, in arrival order. */
  private playNextTranslatedClip(): void {
    if (this.audioPlaying || this.audioQueue.length === 0) return;
    const data = this.audioQueue.shift();
    if (!data) return;
    const url = URL.createObjectURL(new Blob([data], { type: "audio/wav" }));
    const audio = new Audio(url);
    this.currentAudio = audio;
    this.audioPlaying = true;
    this.dispatch(translatedAudioPlaying({ playing: true }));
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      URL.revokeObjectURL(url);
      if (this.currentAudio === audio) this.currentAudio = null;
      this.audioPlaying = false;
      this.dispatch(translatedAudioPlaying({ playing: false }));
      this.playNextTranslatedClip();
    };
    audio.onended = done;
    audio.onerror = done;
    audio.play().catch(() => done());
  }

  setChatOpen(open: boolean): void {
    this.dispatch(chatOpenChanged({ open }));
  }

  setPeopleOpen(open: boolean): void {
    this.dispatch(peopleOpenChanged({ open }));
  }

  async setPresenter(socketId: string, enabled: boolean): Promise<void> {
    if (!this.socket) throw new Error("No active classroom.");
    await emitAck(this.socket, "set-class-presenter", { socketId, enabled });
  }

  async questions(action: QuestionAction): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("Join a classroom first.");
    const response = await emitAck<QuestionResponse>(socket, "class-questions", action);
    if (this.cancelled) return;
    if (action.action === "list") {
      this.dispatch(questionsLoaded({ questions: response.questions ?? [], votedIds: response.votedIds ?? [] }));
    } else if (action.action === "vote") {
      this.dispatch(questionVoted({ id: action.id, selected: action.selected }));
    }
  }

  setPollsOpen(open: boolean): void {
    this.dispatch(pollsOpenChanged({ open }));
  }

  /* ---------------- breakout rooms ---------------- */

  /**
   * A breakout move is a leave + re-join of the new room id through
   * the normal join path: tear this engine down (socket disconnect,
   * callEnded wipes Redux) and start a fresh engine for the new room
   * (meetingId is dropped — it must equal the room id, and a breakout
   * room id is not a meeting). The breakout state is re-applied after
   * the fresh join starts: join() dispatches joinStarted synchronously
   * inside startCall, so these dispatches land in the fresh state and
   * survive. On recall, session is null and the fresh state is already
   * clear. Moving re-acquires camera/mic, so there is a brief blackout.
   */
  private switchRoom(
    newRoomId: string,
    session: BreakoutSession | null,
    breakoutIndex: number | null,
    visit?: boolean,
  ): void {
    const call = store.getState().call;
    const mainRoomId = call.mainRoomId ?? this.opts.roomId;
    const opts: StartCallOpts = {
      ...this.opts,
      roomId: newRoomId,
      meetingId: undefined,
      cameraEffect: this.cameraEffect, initialMedia: { micOn: call.micOn, camOn: call.camOn },
    };
    const dispatch = this.dispatch;
    this.leave();
    startCall(opts);
    if (session) {
      // A null index is a return to the main room (move-to-main): the
      // session stays (other rooms keep running) and the main room id
      // is the room just joined. A visit rides along as the flag.
      dispatch(breakoutSessionSet({ session }));
      dispatch(
        breakoutMoved({
          session,
          breakoutIndex,
          mainRoomId: breakoutIndex === null ? newRoomId : mainRoomId,
          visit,
        }),
      );
    }
  }

  /**
   * Breakout rooms (Module 6). Host only; each method throws on
   * rejection so the UI can show the reason. Creating a session tells
   * every assigned peer to move via breakout-moved; the host stays in
   * the main room and keeps the roster in breakoutSession.
   */
  async createBreakouts(
    count: number,
    assignments?: Record<string, number>,
    durationMinutes?: number,
  ): Promise<BreakoutSession> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    // durationMinutes is omitted entirely when absent (no limit) —
    // the wire payload never carries an explicit undefined.
    const payload: { count: number; assignments?: Record<string, number>; durationMinutes?: number } = {
      count,
      assignments,
    };
    if (durationMinutes !== undefined) payload.durationMinutes = durationMinutes;
    const ack = await emitAck<BreakoutAck>(socket, "create-breakouts", payload);
    if (!ack.session) throw new Error("bad create-breakouts ack");
    this.dispatch(breakoutSessionSet({ session: ack.session }));
    return ack.session;
  }

  /**
   * Rename one breakout room (host only). The name is trimmed and
   * checked client-side (1-40 chars, the server rule) before sending;
   * the new name arrives for everyone via breakout-updated.
   */
  async renameBreakout(breakoutIndex: number, name: string): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    const clean = normalizeBreakoutName(name);
    if (clean === null) throw new Error("Room name must be 1 to 40 characters");
    await emitAck(socket, "rename-breakout", { breakoutIndex, name: clean });
  }

  /**
   * Re-arm (1-180 minutes) or clear (0 = no limit) the running
   * session's time limit (host only). The new endsAt arrives for
   * everyone via breakout-updated.
   */
  async setBreakoutDuration(minutes: number): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > BREAKOUT_DURATION_MAX_MINUTES) {
      throw new Error("Time limit must be 0 to 180 minutes");
    }
    await emitAck(socket, "set-breakout-duration", { minutes });
  }

  /**
   * End the session immediately (host only): everyone is recalled to
   * the main room AND the rooms close. Unlike recallBreakouts, which
   * returns everyone and leaves teardown to the server's natural path.
   */
  async closeBreakouts(): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    await emitAck(socket, "close-breakouts", {});
  }

  /**
   * Move one peer back to the main room (host only). The target gets
   * breakout-moved with breakoutIndex null; the ack may carry the
   * updated session for the host's roster.
   */
  async movePeerToMain(socketId: string): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    const ack = await emitAck<BreakoutAck>(socket, "move-to-main", { socketId });
    if (ack.session) this.dispatch(breakoutSessionSet({ session: ack.session }));
  }

  /**
   * Visit a breakout room (host only): the host moves into it like any
   * peer, flagged as a visit (breakout-moved with visit true). The
   * host's role does not change. Return with returnToMain().
   */
  async visitBreakout(breakoutIndex: number): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    await emitAck(socket, "visit-breakout", { breakoutIndex });
  }

  /**
   * Return to the main room — the host's own move-to-main, used by
   * the "Return to main room" button while visiting a breakout.
   */
  async returnToMain(): Promise<void> {
    const socketId = store.getState().call.socketId;
    if (!socketId) throw new Error("not in a call");
    await this.movePeerToMain(socketId);
  }

  async moveToBreakout(socketId: string, breakoutIndex: number): Promise<BreakoutSession> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    const ack = await emitAck<BreakoutAck>(socket, "move-to-breakout", { socketId, breakoutIndex });
    if (!ack.session) throw new Error("bad move-to-breakout ack");
    this.dispatch(breakoutSessionSet({ session: ack.session }));
    return ack.session;
  }

  async broadcastBreakouts(text: string): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    await emitAck(socket, "broadcast-breakouts", { text: text.trim() });
  }

  async recallBreakouts(): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    await emitAck(socket, "recall-breakouts", {});
  }

  setBreakoutOpen(open: boolean): void {
    this.dispatch(breakoutOpenChanged({ open }));
  }

  /* ---------------- quality analytics ---------------- */

  setStatsOpen(open: boolean): void {
    this.dispatch(qualityOpenChanged({ open }));
  }

  private startQualitySampling(): void {
    this.stopQualitySampling();
    this.qualityTimer = setInterval(() => {
      void this.sampleQuality().catch(() => {});
    }, QUALITY_SAMPLE_INTERVAL_MS);
  }

  private stopQualitySampling(): void {
    if (this.qualityTimer) {
      clearInterval(this.qualityTimer);
      this.qualityTimer = null;
    }
    this.qualityPrevBytes.clear();
  }

  private recordQualitySample(sample: PeerQualitySample): void {
    const list = this.qualitySamples.get(sample.socketId) ?? [];
    list.push(sample);
    this.qualitySamples.set(sample.socketId, list.slice(-QUALITY_MAX_SAMPLES_PER_PEER));
  }

  /** Average every peer's samples into the end-of-call summary, or
   *  undefined when nothing was ever sampled. */
  private buildQualitySummary(): QualitySummary | undefined {
    const byPeer: Array<{ socketId: string; name: string; samples: PeerQualitySample[] }> = [];
    for (const [socketId, samples] of this.qualitySamples) {
      byPeer.push({ socketId, name: samples[0]?.name ?? "Peer", samples });
    }
    return summarizeSamples(byPeer, Date.now());
  }

  /**
   * Send the final averaged report to the media-service, once.
   * Fire-and-forget: the server acks, but leave() and endMeeting()
   * must not wait on it — the socket is about to go away either way.
   * The server stores one view per sender and merges them at room
   * close into the attendance report's `qualitySummary` field.
   */
  private sendQualityReport(): void {
    const socket = this.socket;
    if (!socket || !socket.connected || this.qualityReportSent) return;
    const summary = this.buildQualitySummary();
    if (!summary) return;
    this.qualityReportSent = true;
    socket.emit("quality-report", summary, () => {});
  }

  /**
   * One 5s sampling tick. Own outbound stats come from the audio /
   * video producers (bytesSent deltas) plus the send transport
   * (candidate-pair RTT); each remote peer's inbound stats come from
   * that peer's consumers (bytesReceived deltas). A tick that
   * measures nothing is dropped, and the first tick per target only
   * records the byte baseline — bitrate needs two ticks. Skipped
   * while the tab is hidden, with baselines dropped so the first
   * visible tick starts fresh.
   */
  private async sampleQuality(): Promise<void> {
    if (this.cancelled || !this.socket || !this.device) return;
    if (typeof document !== "undefined" && document.hidden) {
      this.qualityPrevBytes.clear();
      return;
    }
    const now = Date.now();
    const samples: PeerQualitySample[] = [];
    const own = await this.sampleOwnQuality(now);
    if (own) samples.push(own);
    const byPeer = new Map<string, mc.Consumer[]>();
    for (const { consumer, producerId } of this.consumers.values()) {
      const meta = this.producerMeta.get(producerId);
      if (!meta) continue;
      const list = byPeer.get(meta.socketId) ?? [];
      list.push(consumer);
      byPeer.set(meta.socketId, list);
    }
    const peers = store.getState().call.peers;
    for (const [socketId, consumers] of byPeer) {
      const sample = await this.samplePeerQuality(socketId, consumers, now, peers);
      if (sample) samples.push(sample);
    }
    for (const sample of samples) this.recordQualitySample(sample);
    if (samples.length > 0) this.dispatch(qualitySamplesUpdated({ samples }));
  }

  private async sampleOwnQuality(now: number): Promise<PeerQualitySample | undefined> {
    const socket = this.socket;
    if (!socket?.id) return undefined;
    let bytes = 0;
    let hasBytes = false;
    let fractionLost: number | undefined;
    let packetsLost: number | undefined;
    let packetsSent: number | undefined;
    let jitterMs: number | undefined;
    for (const producer of [this.producers.video, this.producers.audio]) {
      if (!producer) continue;
      const stats = extractRtcStats(await safeStats(() => producer.getStats()));
      if (stats.bytesSent !== undefined) {
        bytes += stats.bytesSent;
        hasBytes = true;
      }
      if (stats.fractionLost !== undefined && fractionLost === undefined) {
        fractionLost = stats.fractionLost;
      }
      if (stats.packetsLost !== undefined) packetsLost = (packetsLost ?? 0) + stats.packetsLost;
      if (stats.packetsSent !== undefined) packetsSent = (packetsSent ?? 0) + stats.packetsSent;
      if (stats.jitterMs !== undefined) jitterMs = Math.max(jitterMs ?? 0, stats.jitterMs);
    }
    let rttMs: number | undefined;
    if (this.sendTransport) {
      const transportStats = extractRtcStats(
        await safeStats(() => this.sendTransport?.getStats() as Promise<RTCStatsReport>),
      );
      rttMs = transportStats.rttMs;
    }
    if (!hasBytes) return undefined;
    const prev = this.qualityPrevBytes.get("own");
    this.qualityPrevBytes.set("own", { bytes, at: now });
    if (!prev) return undefined;
    const sampled = sampleFromStats(prev.bytes, prev.at, bytes, now, {
      packetsLost,
      packetsSent,
      fractionLost,
      jitterMs,
      rttMs,
    });
    if (
      sampled.bitrateKbps === undefined &&
      sampled.packetLossPct === undefined &&
      sampled.jitterMs === undefined &&
      sampled.rttMs === undefined
    ) {
      return undefined;
    }
    return { socketId: socket.id, name: this.opts.name, at: now, ...sampled };
  }

  private async samplePeerQuality(
    socketId: string,
    consumers: mc.Consumer[],
    now: number,
    peers: Array<{ socketId: string; name: string }>,
  ): Promise<PeerQualitySample | undefined> {
    let bytes = 0;
    let hasBytes = false;
    let packetsLost: number | undefined;
    let packetsReceived: number | undefined;
    let jitterMs: number | undefined;
    for (const consumer of consumers) {
      const stats = extractRtcStats(await safeStats(() => consumer.getStats()));
      if (stats.bytesReceived !== undefined) {
        bytes += stats.bytesReceived;
        hasBytes = true;
      }
      if (stats.packetsLost !== undefined) packetsLost = (packetsLost ?? 0) + stats.packetsLost;
      if (stats.packetsReceived !== undefined) {
        packetsReceived = (packetsReceived ?? 0) + stats.packetsReceived;
      }
      if (stats.jitterMs !== undefined) jitterMs = Math.max(jitterMs ?? 0, stats.jitterMs);
    }
    if (!hasBytes) return undefined;
    const prev = this.qualityPrevBytes.get("in:" + socketId);
    this.qualityPrevBytes.set("in:" + socketId, { bytes, at: now });
    if (!prev) return undefined;
    const sampled = sampleFromStats(prev.bytes, prev.at, bytes, now, {
      packetsLost,
      packetsReceived,
      jitterMs,
    });
    if (
      sampled.bitrateKbps === undefined &&
      sampled.packetLossPct === undefined &&
      sampled.jitterMs === undefined
    ) {
      return undefined;
    }
    const name = peers.find((p) => p.socketId === socketId)?.name ?? "Peer";
    return { socketId, name, at: now, ...sampled };
  }

  /* ---------------- polls ---------------- */

  /**
   * Polls. The server broadcasts the full poll view to the room on
   * create/vote/close, so there is no local dispatch of the view here
   * beyond the ack — except the vote itself, which only this client
   * knows it cast (the server view cannot identify the voter).
   * Each method throws on rejection so the UI can show the reason.
   */
  async createPoll(
    question: string,
    options: string[],
    anonymous: boolean,
    opts: PollCreateOptions = {},
  ): Promise<PollView> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    // buildCreatePollPayload enforces the server rules (quiz is
    // single-choice with a required correct option; duration 10-3600s)
    // and omits every optional field that is absent.
    const payload = buildCreatePollPayload({ question, options, anonymous, ...opts });
    const ack = await emitAck<PollAck>(socket, "create-poll", payload);
    if (!ack.poll) throw new Error("bad create-poll ack");
    this.dispatch(pollReceived({ poll: ack.poll }));
    return ack.poll;
  }

  async votePoll(pollId: string, selection: number | number[]): Promise<PollView> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    // Single-choice keeps { pollId, optionIndex }; multi-choice sends
    // { pollId, optionIndices } — a re-vote replaces the previous
    // selection while the poll is open.
    const payload = Array.isArray(selection)
      ? { pollId, optionIndices: selection }
      : { pollId, optionIndex: selection };
    const ack = await emitAck<PollAck>(socket, "vote-poll", payload);
    if (!ack.poll) throw new Error("bad vote-poll ack");
    this.dispatch(pollReceived({ poll: ack.poll }));
    this.dispatch(pollVoted({ pollId, optionIndex: selection }));
    return ack.poll;
  }

  async closePoll(pollId: string): Promise<PollView> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    const ack = await emitAck<PollAck>(socket, "close-poll", { pollId });
    if (!ack.poll) throw new Error("bad close-poll ack");
    this.dispatch(pollReceived({ poll: ack.poll }));
    return ack.poll;
  }

  /**
   * Teacher-controlled participation (moderator only): flip whether
   * students may send reactions and/or vote in polls. The server
   * broadcasts participation-changed to the room, which is what
   * updates Redux; the ack is applied too when it carries the flags.
   * Throws on rejection so the UI can show the reason.
   */
  async setParticipation(patch: SetParticipationPatch): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    const ack = await emitAck<ParticipationAck>(socket, "set-participation", patch);
    if (!ack.ok) throw new Error(ack.error ?? "could not change participation");
    if (ack.participation) this.dispatch(participationChanged(ack.participation));
  }

  setWhiteboardOpen(open: boolean): void {
    this.dispatch(whiteboardOpenChanged({ open }));
  }

  /**
   * Send one completed element on a page — strokes, shapes, lines,
   * arrows, text, stickies and images all go through here. The server
   * assigns the id/by/at, echoes the element back to the whole room
   * including us, and that echo is what puts it in Redux (same pattern
   * as chat/reactions: no local dispatch on send). Returns the
   * server-assigned element id. Throws on rejection so the UI can show
   * the reason.
   */
  async sendWhiteboardElement(
    pageId: string,
    element: WhiteboardElementInput,
  ): Promise<string> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    const ack = await emitAck<WhiteboardElementAck>(socket, "whiteboard-element", {
      pageId,
      element,
    });
    if (!ack.id) throw new Error("bad whiteboard-element ack");
    return ack.id;
  }

  /**
   * Send one completed stroke (points in normalised 0-1 coordinates).
   * Strokes go out per completed stroke on pointer-up, not per point.
   * Kept for the old Whiteboard props: delegates to
   * sendWhiteboardElement with a pen stroke on the current page, and
   * keeps the old swallow-errors behaviour. The page comes from Redux
   * — with no current page there is no board to draw on.
   */
  async sendWhiteboardStroke(
    points: WhiteboardPoint[],
    color: string,
    width: number,
  ): Promise<void> {
    const socket = this.socket;
    const pageId = store.getState().call.whiteboardCurrentPageId;
    if (!socket || !pageId || points.length < 2) return;
    await this.sendWhiteboardElement(pageId, {
      type: "stroke",
      points,
      color,
      width,
      tool: "pen",
    }).catch(() => {});
  }

  /**
   * Erase: the server removes every element the points touch on the
   * page and broadcasts whiteboard-elements-removed with the ids.
   * Returns the removed ids. Throws on rejection.
   */
  async eraseWhiteboard(pageId: string, points: WhiteboardPoint[]): Promise<string[]> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    const ack = await emitAck<WhiteboardEraseAck>(socket, "whiteboard-erase", {
      pageId,
      points,
    });
    return ack.removedIds ?? [];
  }

  /**
   * Undo my last element: the server removes it and broadcasts the
   * removal; returns the removed element id, or undefined when there
   * was nothing to undo. Throws on rejection.
   */
  async undoWhiteboard(): Promise<string | undefined> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    const ack = await emitAck<WhiteboardUndoRedoAck>(socket, "whiteboard-undo", {});
    return ack.elementId;
  }

  /** Redo: the mirror of undo — returns the restored element id. */
  async redoWhiteboard(): Promise<string | undefined> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    const ack = await emitAck<WhiteboardUndoRedoAck>(socket, "whiteboard-redo", {});
    return ack.elementId;
  }

  /** Host, co-host or teacher. The server clears the current page only
   *  and broadcasts whiteboard-cleared, which empties Redux for
   *  everyone on that page. Keeps the old swallow-errors behaviour. */
  async clearWhiteboard(): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    await emitAck(socket, "whiteboard-clear", {}).catch(() => {});
  }

  /**
   * Add a blank page. The server broadcasts whiteboard-page-added;
   * returns the created page when the ack carries it. Throws on
   * rejection so the UI can show the reason.
   */
  async addWhiteboardPage(name?: string): Promise<WhiteboardPage | undefined> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    const payload: { name?: string } = {};
    if (name !== undefined) payload.name = name;
    const ack = await emitAck<WhiteboardPageAck>(socket, "whiteboard-add-page", payload);
    return ack.page;
  }

  /**
   * Switch the room to another page. The server broadcasts
   * whiteboard-page-changed with that page's elements, which is what
   * updates Redux. Throws on rejection.
   */
  async switchWhiteboardPage(pageId: string): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    await emitAck<WhiteboardAck>(socket, "whiteboard-switch-page", { pageId });
  }

  /**
   * Delete a page (moderator only). The server refuses the last
   * page; on success it broadcasts whiteboard-pages-set with the
   * remaining pages and whiteboard-page-changed with the new
   * current page (the first remaining page when the deleted page
   * was current) — the existing listeners carry that into Redux,
   * so this method dispatches nothing itself. Throws on rejection.
   */
  async deleteWhiteboardPage(pageId: string): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    await emitAck<WhiteboardAck>(socket, "delete-whiteboard-page", { pageId });
  }

  /**
   * Import a PDF already uploaded with uploadBoardFile: the server
   * adds one page per PDF page (each with a pdf background element)
   * and broadcasts whiteboard-pages-set, then switches the room to
   * the first new page. Throws on rejection.
   */
  async addWhiteboardPdf(url: string, pageCount: number): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    await emitAck<WhiteboardAck>(socket, "whiteboard-add-pdf", { url, pageCount });
  }

  /**
   * Flip whether students may draw (moderator only). The server
   * broadcasts whiteboard-drawing-changed, which is what updates
   * Redux. Throws on rejection so the UI can show the reason.
   */
  async setWhiteboardDrawing(enabled: boolean): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    await emitAck<WhiteboardAck>(socket, "set-whiteboard-drawing", { enabled });
  }

  /**
   * The whole board: every page with its elements, in page order,
   * for the whole-board PDF export. The snapshot is validated
   * before it is returned, so a malformed ack fails here instead
   * of producing a wrong PDF. Throws on rejection.
   */
  async getWhiteboardBoard(): Promise<WhiteboardBoardPage[]> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    const ack = await emitAck<WhiteboardBoardAck>(socket, "get-whiteboard-board", {});
    return validateWhiteboardBoardSnapshot(ack.pages);
  }

  /**
   * Upload a board file (image or PDF) over HTTP (multipart to the
   * media-service through the gateway). Unlike a chat file, the service
   * sends no broadcast — the caller places the returned attachment on
   * the board itself (an image element, or addWhiteboardPdf for a PDF).
   * Throws on a rejected file or a failed upload so the UI can show
   * the reason.
   */
  async uploadBoardFile(file: File): Promise<BoardFileAttachment> {
    const socket = this.socket;
    if (!socket || !file) throw new Error("not in a call");
    const problem = checkBoardFile(file);
    if (problem) throw new Error(problem);
    const form = new FormData();
    form.append("file", file);
    form.append("roomId", this.opts.roomId);
    form.append("socketId", socket.id ?? "");
    // Logged-in uploaders identify with their access token (read live
    // from the store, as the RTK Query baseQuery does); guests send no
    // header and keep the socketId-in-room check on the server.
    const token = store.getState().auth.accessToken;
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = "Bearer " + token;
    const res = await fetch(boardFilesUploadUrl(), { method: "POST", headers, body: form });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? "file upload failed");
    }
    const body = (await res.json()) as { file?: BoardFileAttachment };
    if (!body.file) throw new Error("bad board file upload response");
    return body.file;
  }

  /**
   * A board-file URL the browser can actually fetch: the download
   * route requires roomId+socketId proof, so the live room id and
   * socket id are appended. Without a socket (not in a call) the
   * bare URL is returned and the server refuses it, as before.
   */
  boardFileHref(url: string): string {
    const socket = this.socket;
    if (!socket) return boardFileHref(url);
    return boardFileHref(url, { roomId: this.opts.roomId, socketId: socket.id ?? "" });
  }

  /** The chat-file twin of boardFileHref (same proof, same reason). */
  chatFileHref(url: string): string {
    const socket = this.socket;
    if (!socket) return chatFileHref(url);
    return chatFileHref(url, { roomId: this.opts.roomId, socketId: socket.id ?? "" });
  }

  /* ---------------- classroom host controls ---------------- */

  /** Host only. Throws on rejection so the UI can show the reason. */
  async setParticipantRole(socketId: string, role: ClassroomRole): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    await emitAck(socket, "set-role", { socketId, role });
  }

  /** Host, co-host or teacher. The server pauses every other audio producer. */
  async muteAllParticipants(): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    await emitAck(socket, "mute-all", {});
  }

  /**
   * Host, co-host or teacher. Lowers one participant's raised hand.
   * No rank check (flat moderator, like mute-all — deliberate). The
   * server broadcasts hand-raise with raised false, which the
   * existing handRaiseReceived reducer applies — no local dispatch
   * here. Throws on rejection so the UI can show the reason.
   */
  async lowerHand(socketId: string): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    await emitAck(socket, "lower-hand", { socketId });
  }

  /**
   * Host, co-host or teacher. Mutes one participant: the server
   * pauses their audio producers and broadcasts producer-paused per
   * producer (existing handler) plus participant-muted. No rank check
   * (flat moderator, like mute-all — deliberate). Throws on rejection
   * so the UI can show the reason.
   */
  async muteParticipant(socketId: string): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    await emitAck(socket, "mute-participant", { socketId });
  }

  /**
   * Host, co-host or teacher. Turns off one participant's camera:
   * the server pauses their camera video producers only and
   * broadcasts producer-paused per producer (existing handler) plus
   * participant-video-disabled. No rank check (flat moderator, like
   * mute-all — deliberate). Throws on rejection so the UI can show
   * the reason.
   */
  async disableParticipantVideo(socketId: string): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    await emitAck(socket, "disable-participant-video", { socketId });
  }

  /** Host, co-host or teacher. Throws on rejection. */
  async removeParticipant(socketId: string): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    await emitAck(socket, "remove-participant", { socketId });
  }

  /** Host, co-host or teacher. */
  async setMeetingLock(locked: boolean): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    await emitAck(socket, "set-lock", { locked });
    this.dispatch(roomLockChanged({ locked }));
  }

  /** Host, co-host or teacher. Admits one waiting peer; the server
   *  completes their join and the room gets peer-joined. Throws on
   *  rejection so the UI can show the reason. */
  async admitWaiting(socketId: string): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    await emitAck(socket, "admit-waiting", { socketId });
  }

  /** Host, co-host or teacher. Denies one waiting peer; the server
   *  tells them they were not admitted, then disconnects them. Throws
   *  on rejection so the UI can show the reason. */
  async denyWaiting(socketId: string): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    await emitAck(socket, "deny-waiting", { socketId });
  }

  /** Host or co-host only. Admits every waiting peer through the
   *  same server path as a single admit; returns how many were
   *  admitted (0 when the waiting room was empty). Throws on
   *  rejection so the UI can show the reason. */
  async admitAllWaiting(): Promise<number> {
    const socket = this.socket;
    if (!socket) return 0;
    const ack = await emitAck<AdmitAllWaitingAck>(socket, "admit-all-waiting", {});
    return ack.admitted ?? 0;
  }

  /* ---------------- speaker view (local UI only) ---------------- */

  /** Switch the gallery / speaker / list layout. Local state only — no
   *  server message, no producer touched. */
  setLayout(layout: CallLayout): void {
    this.dispatch(layoutChanged({ layout }));
  }

  /** Filmstrip placement in speaker view: right side, or below the
   *  large tile. Local state only. */
  setSpeakerStrip(strip: SpeakerStrip): void {
    this.dispatch(speakerStripChanged({ strip }));
  }

  /** Open or close the layout menu sidebar. Local state only. */
  setLayoutMenuOpen(open: boolean): void {
    this.dispatch(layoutMenuOpenChanged({ open }));
  }

  /** Pin a participant as the speaker-view large tile, or clear the
   *  pin with null. Pinning switches to speaker view (see pinChanged). */
  setPin(socketId: string | null): void {
    this.dispatch(pinChanged({ socketId }));
  }

  /** Mute one peer's audio locally, for this client only. Never a
   *  server mute, and it never touches any producer — CallPage just
   *  mutes that peer's <audio> element. */
  togglePeerLocalMute(socketId: string): void {
    this.dispatch(peerLocalMuteToggled({ socketId }));
  }

  /* ---------------- recording ---------------- */

  /**
   * Recording (Module 6). Host only — the server re-checks the role
   * and throws on rejection (not the host, already recording, or
   * ffmpeg missing) so the UI can show the reason. The server
   * broadcasts recording-started to the room, which is what sets the
   * REC badge in Redux — same echo pattern as chat/reactions, so
   * there is no local dispatch here.
   */
  async startRecording(): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    await emitAck<RecordingAck>(socket, "start-recording", {});
  }

  /** Host only. Stops the recording; the server finalizes the file,
   *  registers it for download, and broadcasts recording-stopped,
   *  which clears the REC badge for everyone. */
  async stopRecording(): Promise<void> {
    const socket = this.socket;
    if (!socket) throw new Error("not in a call");
    await emitAck<RecordingAck>(socket, "stop-recording", {});
  }

  /** Host only. The server tells the room, then disconnects everyone —
   *  the ack may never arrive, so callers must not depend on it. */
  async endMeeting(): Promise<void> {
    const socket = this.socket;
    if (!socket) return;
    // Report first: once the meeting ends every client is
    // disconnected, and a report sent after that would never land.
    this.sendQualityReport();
    await emitAck(socket, "end-meeting", {}).catch(() => {});
  }
}

/* ---------------- singleton ---------------- */

let engine: CallEngine | null = null;

export function startCall(opts: StartCallOpts): CallEngine {
  stopCall();
  engine = new CallEngine(opts);
  void engine.join();
  return engine;
}

export function stopCall(): void {
  engine?.leave();
  engine = null;
}

export function getEngine(): CallEngine | null {
  return engine;
}

/** UI action functions — safe to call when no call is active (no-ops). */
export const callActions = {
  setPresenter: (socketId: string, enabled: boolean) => getEngine()?.setPresenter(socketId, enabled) ?? Promise.reject(new Error("No active classroom.")),
  setCameraEffect: (effect: CameraEffect) => getEngine()?.setCameraEffect(effect) ?? Promise.reject(new Error("No active classroom.")),
  setQuestionsOpen: (open: boolean) => { store.dispatch(questionPanelChanged(open)); },
  questions: (action: QuestionAction) => getEngine()?.questions(action) ?? Promise.reject(new Error("No active classroom.")),
  toggleMic: () => {
    void getEngine()?.toggleMic();
  },
  toggleCamera: () => {
    void getEngine()?.toggleCamera();
  },
  switchMicrophone: (deviceId: string) => {
    return getEngine()?.switchMicrophone(deviceId) ?? Promise.resolve();
  },
  switchCamera: (deviceId: string) => {
    return getEngine()?.switchCamera(deviceId) ?? Promise.resolve();
  },
  setAudioOutputDevice: (deviceId: string) => {
    getEngine()?.setAudioOutputDevice(deviceId);
  },
  toggleScreenShare: () => {
    void getEngine()?.toggleScreenShare();
  },
  sendChat: (text: string) => {
    return getEngine()?.sendChat(text) ?? Promise.resolve(false);
  },
  deleteChatMessage: (id: string) => {
    return getEngine()?.deleteChatMessage(id) ?? Promise.resolve(false);
  },
  sendPrivateMessage: (toSocketId: string, text: string) => {
    return getEngine()?.sendPrivateMessage(toSocketId, text) ?? Promise.resolve();
  },
  openDirectThread: (peerSocketId: string, peerName: string) => {
    getEngine()?.openDirectThread(peerSocketId, peerName);
  },
  closeDirectThread: () => {
    getEngine()?.closeDirectThread();
  },
  sendChatFile: (file: File) => {
    return getEngine()?.sendChatFile(file) ?? Promise.resolve();
  },
  sendReaction: (emoji: string) => {
    void getEngine()?.sendReaction(emoji);
  },
  toggleHandRaise: () => {
    void getEngine()?.toggleHandRaise();
  },
  setSubtitles: (on: boolean, source?: string, target?: string) => {
    getEngine()?.setSubtitles(on, source, target);
  },
  setTranslatedVoice: (on: boolean) => {
    getEngine()?.setTranslatedVoice(on);
  },
  setChatOpen: (open: boolean) => {
    getEngine()?.setChatOpen(open);
  },
  setPeopleOpen: (open: boolean) => {
    getEngine()?.setPeopleOpen(open);
  },
  setPollsOpen: (open: boolean) => {
    getEngine()?.setPollsOpen(open);
  },
  setBreakoutOpen: (open: boolean) => {
    getEngine()?.setBreakoutOpen(open);
  },
  createBreakouts: (count: number, assignments?: Record<string, number>, durationMinutes?: number) => {
    return getEngine()?.createBreakouts(count, assignments, durationMinutes) ?? Promise.reject(new Error("not in a call"));
  },
  moveToBreakout: (socketId: string, breakoutIndex: number) => {
    return getEngine()?.moveToBreakout(socketId, breakoutIndex) ?? Promise.reject(new Error("not in a call"));
  },
  renameBreakout: (breakoutIndex: number, name: string) => {
    return getEngine()?.renameBreakout(breakoutIndex, name) ?? Promise.reject(new Error("not in a call"));
  },
  setBreakoutDuration: (minutes: number) => {
    return getEngine()?.setBreakoutDuration(minutes) ?? Promise.reject(new Error("not in a call"));
  },
  closeBreakouts: () => {
    return getEngine()?.closeBreakouts() ?? Promise.reject(new Error("not in a call"));
  },
  movePeerToMain: (socketId: string) => {
    return getEngine()?.movePeerToMain(socketId) ?? Promise.reject(new Error("not in a call"));
  },
  visitBreakout: (breakoutIndex: number) => {
    return getEngine()?.visitBreakout(breakoutIndex) ?? Promise.reject(new Error("not in a call"));
  },
  returnToMain: () => {
    return getEngine()?.returnToMain() ?? Promise.reject(new Error("not in a call"));
  },
  broadcastBreakouts: (text: string) => {
    return getEngine()?.broadcastBreakouts(text) ?? Promise.reject(new Error("not in a call"));
  },
  recallBreakouts: () => {
    return getEngine()?.recallBreakouts() ?? Promise.reject(new Error("not in a call"));
  },
  setStatsOpen: (open: boolean) => {
    getEngine()?.setStatsOpen(open);
  },
  setLayout: (layout: CallLayout) => {
    getEngine()?.setLayout(layout);
  },
  setSpeakerStrip: (strip: SpeakerStrip) => {
    getEngine()?.setSpeakerStrip(strip);
  },
  setLayoutMenuOpen: (open: boolean) => {
    getEngine()?.setLayoutMenuOpen(open);
  },
  setPin: (socketId: string | null) => {
    getEngine()?.setPin(socketId);
  },
  togglePeerLocalMute: (socketId: string) => {
    getEngine()?.togglePeerLocalMute(socketId);
  },
  createPoll: (question: string, options: string[], anonymous: boolean, opts?: PollCreateOptions) => {
    return getEngine()?.createPoll(question, options, anonymous, opts) ?? Promise.reject(new Error("not in a call"));
  },
  votePoll: (pollId: string, selection: number | number[]) => {
    return getEngine()?.votePoll(pollId, selection) ?? Promise.reject(new Error("not in a call"));
  },
  closePoll: (pollId: string) => {
    return getEngine()?.closePoll(pollId) ?? Promise.reject(new Error("not in a call"));
  },
  setParticipation: (patch: SetParticipationPatch) => {
    return getEngine()?.setParticipation(patch) ?? Promise.reject(new Error("not in a call"));
  },
  setWhiteboardOpen: (open: boolean) => {
    getEngine()?.setWhiteboardOpen(open);
  },
  sendWhiteboardElement: (pageId: string, element: WhiteboardElementInput) => {
    return (
      getEngine()?.sendWhiteboardElement(pageId, element) ??
      Promise.reject(new Error("not in a call"))
    );
  },
  sendWhiteboardStroke: (points: WhiteboardPoint[], color: string, width: number) => {
    return getEngine()?.sendWhiteboardStroke(points, color, width) ?? Promise.resolve();
  },
  eraseWhiteboard: (pageId: string, points: WhiteboardPoint[]) => {
    return (
      getEngine()?.eraseWhiteboard(pageId, points) ??
      Promise.reject(new Error("not in a call"))
    );
  },
  undoWhiteboard: () => {
    return getEngine()?.undoWhiteboard() ?? Promise.reject(new Error("not in a call"));
  },
  redoWhiteboard: () => {
    return getEngine()?.redoWhiteboard() ?? Promise.reject(new Error("not in a call"));
  },
  clearWhiteboard: () => {
    return getEngine()?.clearWhiteboard() ?? Promise.resolve();
  },
  addWhiteboardPage: (name?: string) => {
    return getEngine()?.addWhiteboardPage(name) ?? Promise.reject(new Error("not in a call"));
  },
  switchWhiteboardPage: (pageId: string) => {
    return (
      getEngine()?.switchWhiteboardPage(pageId) ??
      Promise.reject(new Error("not in a call"))
    );
  },
  deleteWhiteboardPage: (pageId: string) => {
    return (
      getEngine()?.deleteWhiteboardPage(pageId) ??
      Promise.reject(new Error("not in a call"))
    );
  },
  getWhiteboardBoard: () => {
    return getEngine()?.getWhiteboardBoard() ?? Promise.reject(new Error("not in a call"));
  },
  addWhiteboardPdf: (url: string, pageCount: number) => {
    return (
      getEngine()?.addWhiteboardPdf(url, pageCount) ??
      Promise.reject(new Error("not in a call"))
    );
  },
  setWhiteboardDrawing: (enabled: boolean) => {
    return (
      getEngine()?.setWhiteboardDrawing(enabled) ??
      Promise.reject(new Error("not in a call"))
    );
  },
  uploadBoardFile: (file: File) => {
    return getEngine()?.uploadBoardFile(file) ?? Promise.reject(new Error("not in a call"));
  },
  boardFileHref: (url: string) => {
    return getEngine()?.boardFileHref(url) ?? boardFileHref(url);
  },
  chatFileHref: (url: string) => {
    return getEngine()?.chatFileHref(url) ?? chatFileHref(url);
  },
  setParticipantRole: (socketId: string, role: ClassroomRole) => {
    return getEngine()?.setParticipantRole(socketId, role) ?? Promise.resolve();
  },
  muteAllParticipants: () => {
    return getEngine()?.muteAllParticipants() ?? Promise.resolve();
  },
  lowerHand: (socketId: string) => {
    return getEngine()?.lowerHand(socketId) ?? Promise.resolve();
  },
  muteParticipant: (socketId: string) => {
    return getEngine()?.muteParticipant(socketId) ?? Promise.resolve();
  },
  disableParticipantVideo: (socketId: string) => {
    return getEngine()?.disableParticipantVideo(socketId) ?? Promise.resolve();
  },
  removeParticipant: (socketId: string) => {
    return getEngine()?.removeParticipant(socketId) ?? Promise.resolve();
  },
  admitWaiting: (socketId: string) => {
    return getEngine()?.admitWaiting(socketId) ?? Promise.resolve();
  },
  denyWaiting: (socketId: string) => {
    return getEngine()?.denyWaiting(socketId) ?? Promise.resolve();
  },
  admitAllWaiting: () => {
    return getEngine()?.admitAllWaiting() ?? Promise.resolve(0);
  },
  setMeetingLock: (locked: boolean) => {
    return getEngine()?.setMeetingLock(locked) ?? Promise.resolve();
  },
  endMeeting: () => {
    void getEngine()?.endMeeting();
  },
  startRecording: () => {
    return getEngine()?.startRecording() ?? Promise.reject(new Error("not in a call"));
  },
  stopRecording: () => {
    return getEngine()?.stopRecording() ?? Promise.reject(new Error("not in a call"));
  },
};
