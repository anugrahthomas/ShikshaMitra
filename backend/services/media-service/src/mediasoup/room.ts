import { allowedClassroomMedia, usesPresenterStage, WEBINAR_PRESENTER_LIMIT, type ClassroomFormat } from "../signaling/classroomFormats.js";
import { QuestionBoard } from "../signaling/questions.js";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { types as ms } from "mediasoup";
import type { Server as SocketServer } from "socket.io";
import { config } from "../config.js";
import { logger } from "../logger.js";
import {
  RECORDING_FFMPEG_MISSING_ERROR,
  Recorder,
  isFfmpegAvailable,
} from "./recording.js";
import { buildRecordingFileName } from "../signaling/validation.js";
import type { FinalizedRecording } from "../signaling/recordings.js";
import type {
  ChatMessage,
  ClassroomRole,
  WhiteboardAuthor,
  WhiteboardElement,
  WhiteboardPage,
  WhiteboardPageSummary,
  WhiteboardRedoEntry,
  WhiteboardStroke,
  WhiteboardUndoEntry,
} from "../signaling/validation.js";
import {
  WHITEBOARD_MAX_ELEMENTS_PER_PAGE,
  WHITEBOARD_UNDO_STACK_MAX,
  appendChatMessage,
  appendWhiteboardElement,
  createWhiteboardPage,
  findWhiteboardElement,
  removeWhiteboardElements,
  attendanceDurationMs,
  breakoutRoomId,
  breakoutRoomName,
  buildAttendanceReport,
  isCameraVideoProducer,
  mergeQualitySummaries,
  pollEndsAt,
  tallyPollVotes,
  votersByOption,
  type AttendanceReport,
  type AttendanceRow,
  type QualitySummary,
} from "../signaling/validation.js";
import {
  addWaitingPeer,
  findWaitingPeer,
  removeWaitingPeer,
  type WaitingJoinPayload,
  type WaitingPeerInfo,
  type WaitingReason,
} from "../signaling/waiting.js";

const MEDIA_CODECS: ms.RouterRtpCodecCapability[] = [
  {
    kind: "audio",
    mimeType: "audio/opus",
    clockRate: 48000,
    channels: 2,
  },
  {
    kind: "video",
    mimeType: "video/VP8",
    clockRate: 90000,
    parameters: { "x-google-start-bitrate": 1000 },
  },
  {
    kind: "video",
    mimeType: "video/VP9",
    clockRate: 90000,
    parameters: { "profile-id": 2, "x-google-start-bitrate": 1000 },
  },
  {
    kind: "video",
    mimeType: "video/h264",
    clockRate: 90000,
    parameters: {
      "packetization-mode": 1,
      "profile-level-id": "4d0032",
      "level-asymmetry-allowed": 1,
      "x-google-start-bitrate": 1000,
    },
  },
];

export interface PeerInfo {
  socketId: string;
  name: string;
  /** absolute avatar image URL declared by the peer on join, if any */
  avatarUrl?: string;
  /** Live Classroom role: host, co-host, teacher or student */
  role: ClassroomRole;
  /** Whether the peer currently has their hand raised. The join ack
   *  peer list carries it, so late joiners see raised hands. */
  handRaised: boolean;
}

/** One member of a breakout room, as the host's roster shows them. */
export interface BreakoutMember {
  socketId: string;
  name: string;
}

/** One breakout room in a session: its deterministic room id (the
 *  main room id plus ":b" plus the 1-based number) and its members.
 *  The Room instance itself lives in the socket.ts rooms map under
 *  this roomId — the session only tracks the roster. */
export interface BreakoutRoomInfo {
  index: number;
  name: string;
  roomId: string;
  members: BreakoutMember[];
}

/** The client-facing view of a breakout session: one entry per room.
 *  Null when no session is active. The main room's peer list does
 *  NOT keep moved peers — they leave the main room like any leaver —
 *  so this roster is how the host sees where everyone is. */
export interface BreakoutSessionView {
  rooms: BreakoutRoomInfo[];
  /** Epoch-ms the session ends, or null when it has no time limit. */
  endsAt: number | null;
}

export interface ProducerInfo {
  producerId: string;
  socketId: string;
  kind: ms.MediaKind;
  name: string;
  /** client-declared source, e.g. 'cam' or 'screen' */
  source?: string;
  /** so late joiners render the current mute state */
  paused: boolean;
  /** absolute avatar image URL of the producing peer, if any */
  avatarUrl?: string;
}

interface Peer {
  name: string;
  avatarUrl?: string;
  /** auth-service user id, when the peer joined with a valid JWT */
  userId?: string;
  /** classroom role from the peer's JWT at join time (teacher/student);
   *  the live role above may be host when the peer is the room host, so
   *  this is what a demoted host falls back to. Guests have none. */
  accountRole?: "teacher" | "student";
  role: ClassroomRole;
  /** Hand-raise state, set by the hand-raise event and cleared by
   *  lower-hand. Defaults to false; a rejoin starts lowered. */
  handRaised: boolean;
  transports: Map<string, ms.WebRtcTransport>;
  producers: Map<string, { producer: ms.Producer; transportId: string; source?: string }>;
  consumers: Map<string, { consumer: ms.Consumer; transportId: string }>;
}

/**
 * A poll as sent to clients. `counts` is the live tally per option;
 * `voters` names the voters per option, but only for non-anonymous
 * polls — anonymous polls carry counts only, never voter identities.
 */
export interface PollView {
  id: string;
  question: string;
  options: string[];
  createdBy: { socketId: string; name: string };
  anonymous: boolean;
  allowMultiple: boolean;
  isQuiz: boolean;
  status: "open" | "closed";
  counts: number[];
  totalVotes: number;
  voters?: string[][];
  /** Epoch-ms the poll auto-closes, when it has a timer; absent otherwise. */
  endsAt?: number;
  /** The correct option, revealed only on a closed quiz poll — never
   *  present while the poll is open. */
  correctOptionIndex?: number;
  createdAt: number;
}

/** Poll state held on the room: votes map socket id to the option
 *  indexes they picked (one entry for a single-choice vote, several
 *  for a multi-choice vote). The correct index lives here for a quiz
 *  and is only copied into the view once the poll closes. */
interface PollRecord {
  id: string;
  question: string;
  options: string[];
  createdBySocketId: string;
  createdByName: string;
  anonymous: boolean;
  allowMultiple: boolean;
  isQuiz: boolean;
  correctOptionIndex?: number;
  status: "open" | "closed";
  votes: Map<string, number[]>;
  endsAt?: number;
  createdAt: number;
}

export interface TransportParams {
  id: string;
  iceParameters: ms.IceParameters;
  iceCandidates: ms.IceCandidate[];
  dtlsParameters: ms.DtlsParameters;
}

/**
 * One multi-party call room: a mediasoup Router plus per-peer
 * transports, producers and consumers. Includes an audio-level
 * observer so clients can highlight the active speaker.
 */
export class Room {
  readonly id: string;
  readonly router: ms.Router;
  private io: SocketServer;
  private peers = new Map<string, Peer>();
  private audioObserver!: ms.AudioLevelObserver;
  /** Meeting lock: when true, no new peer may join. */
  private locked = false;
  /** Server-side recording (Module 6): at most one per room. The
   *  recorder owns the PlainTransports + ffmpeg process; the rest is
   *  the state clients see (REC badge, join-ack recording state). */
  private recording: {
    id: string;
    startedAt: number;
    startedBySocketId: string;
    startedByName: string;
    startedByUserId?: string;
    fileName: string;
    outputPath: string;
    recorder: Recorder;
  } | null = null;
  /** Polls in this room (open and closed), in creation order. Polls are
   *  per-room and in-memory: they die with the room. */
  private polls = new Map<string, PollRecord>();
  /** One auto-close timer per timed poll, keyed by poll id. Armed by
   *  socket.ts on create, cleared on manual close and on room close. */
  private pollTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Teacher-controlled participation, both on by default. The toggles
   *  gate students only — moderators are never blocked by them. */
  private reactionsEnabled = true;
  private pollVotingEnabled = true;
  /** Whiteboard pages for this room, in memory, each capped at 500
   *  elements (oldest dropped). The first page is Page 1; a moderator
   *  clear empties the current page only, never the other pages. */
  private whiteboardPages: WhiteboardPage[] = [createWhiteboardPage(randomUUID(), "Page 1")];
  /** Id of the page everyone is currently looking at. Empty until
   *  first use: ensureWhiteboardState resolves it to the first page. */
  private whiteboardCurrentPageId: string = "";
  /** Teacher-controlled drawing flag, on by default. When off,
   *  students are refused on every drawing handler; moderators are
   *  never blocked, and existing elements stand. */
  private whiteboardDrawingEnabled = true;
  /** Per-socket undo / redo stacks, keyed by socket id. Undo entries
   *  name an element by page + id (looked up at undo time, so an
   *  element already erased or cleared is skipped); redo entries
   *  carry the whole removed element plus its index, so redo
   *  restores it at the same position. Both are dropped when the
   *  socket leaves (see removePeer). Known limit, same caveat as
   *  elsewhere in the codebase: after a leave/rejoin the peer has a
   *  new socket id, so old elements are not undoable by by.socketId. */
  private whiteboardUndoStacks = new Map<string, WhiteboardUndoEntry[]>();
  private whiteboardRedoStacks = new Map<string, WhiteboardRedoEntry[]>();

  /** Whiteboard state guard for bare Room instances in tests (see
   *  tests/whiteboardElements.test.ts): field initialisers never run
   *  on Object.create(Room.prototype), so any whiteboard method must
   *  call this first instead of trusting the fields to exist. */
  private ensureWhiteboardState(): void {
    if (!Array.isArray(this.whiteboardPages) || this.whiteboardPages.length === 0) {
      this.whiteboardPages = [createWhiteboardPage(randomUUID(), "Page 1")];
    }
    const current = this.whiteboardPages.find((p) => p.id === this.whiteboardCurrentPageId);
    if (!current) this.whiteboardCurrentPageId = this.whiteboardPages[0].id;
    if (typeof this.whiteboardDrawingEnabled !== "boolean") this.whiteboardDrawingEnabled = true;
    if (!(this.whiteboardUndoStacks instanceof Map)) {
      this.whiteboardUndoStacks = new Map<string, WhiteboardUndoEntry[]>();
    }
    if (!(this.whiteboardRedoStacks instanceof Map)) {
      this.whiteboardRedoStacks = new Map<string, WhiteboardRedoEntry[]>();
    }
  }
  /** Public chat messages for this room, in memory, capped at the
   *  last 50 (oldest dropped). Text and file messages share the
   *  shape; a late joiner receives them in the join ack. History
   *  dies with the room — there is no persistence. */
  readonly questions = new QuestionBoard();
  private chatHistory: ChatMessage[] = [];
  /** Waiting room: peers parked here until a host/co-host admits them.
   *  Waiting peers are NOT in `peers` — they have no transports or
   *  producers and are not counted in peerCount. `waitingJoins` holds
   *  the join payload each waiter needs for admission to complete
   *  their join server-side. Both die with the room. */
  private waiting: WaitingPeerInfo[] = [];
  private waitingJoins = new Map<string, WaitingJoinPayload>();
  /** Epoch-ms the room was created (first peer's join starts the clock). */
  private createdAt = Date.now();
  /** Meeting code when this room is a scheduled meeting; undefined for
   *  ad-hoc rooms. Set by the join handler (socket.ts). */
  private meetingId?: string;
  /** Attendance: one row per join session, in join order. A peer who
   *  leaves and rejoins gets a second row. Waiting peers never appear
   *  here — they were never admitted as peers. Rows survive close()
   *  so the report can still be built after the last peer leaves. */
  private attendanceRows: AttendanceRow[] = [];
  /** End-of-meeting quality summary, written by the quality-analytics
   *  worker (setQualitySummary) and passed through into the report
   *  untouched. Undefined when no summary was recorded. */
  private qualitySummary?: unknown;
  /** One averaged quality view per reporting peer, keyed by the
   *  sender's socket id. A peer's report survives their leave (they
   *  send it just before disconnecting), so the end-of-meeting merge
   *  still sees it. Survives close(), like the attendance rows. */
  private qualityReports = new Map<string, QualitySummary>();
  /** Breakout session owned by this room (null when none is active).
   *  Lives on the MAIN room only: each breakout room is its own Room
   *  instance (own Router) in the socket.ts rooms map, and points back
   *  here through `parentRoomId` so a disconnect from a breakout can
   *  clean up this roster. Members are socket ids + names — a moved
   *  peer is NOT in this room's `peers` map any more (they left it
   *  like any leaver), so the roster is the only record of them. */
  private breakoutSession: BreakoutRoomInfo[] | null = null;
  /** The main room id this room is a breakout of. Undefined for main
   *  rooms (and for rooms joined directly, never assigned). Set by
   *  socket.ts when the breakout room is created. */
  private parentRoomId?: string;
  /** Epoch-ms the active breakout session ends (null: no limit). */
  private breakoutEndsAt: number | null = null;
  /** The duration timer for the active session, armed by socket.ts
   *  when the session is created with a limit; cleared on every
   *  session-end path (recall, close, room close). */
  private breakoutTimer: ReturnType<typeof setTimeout> | null = null;
  /** The host's visit in progress, if any: which breakout they are
   *  visiting. Lives on the MAIN room only; set by visit-breakout,
   *  cleared when the host returns, is recalled, or disconnects. */
  private visitingHost: { socketId: string; breakoutIndex: number } | null = null;
  /** Peers parked in this room: they left the socket.io room but kept
   *  their peer record (and role) — the visiting host, between
   *  leaving the main room and rejoining it. Parked peers are not in
   *  getPeerList, never trigger promotion, and never close the room
   *  on their own. */
  private parkedPeerIds = new Set<string>();
  /** Transit timer for a parked peer: if the visiting host neither
   *  arrives in the breakout nor returns to the main room within
   *  the window, they are treated as disconnected mid-visit (the
   *  parked record is removed, promotion runs). Armed at visit and
   *  re-armed on recall/close/expiry while visiting; cleared on
   *  arrival, on return, and on room close. */
  private visitExpiry: ReturnType<typeof setTimeout> | null = null;

  private constructor(id: string, router: ms.Router, io: SocketServer) {
    this.id = id;
    this.router = router;
    this.io = io;
  }

  static async create(id: string, worker: ms.Worker, io: SocketServer): Promise<Room> {
    const router = await worker.createRouter({ mediaCodecs: MEDIA_CODECS });
    const room = new Room(id, router, io);
    room.audioObserver = await router.createAudioLevelObserver({
      maxEntries: 1,
      threshold: -70,
      interval: 800,
    });
    room.audioObserver.on("volumes", (volumes) => {
      const active = volumes[0];
      io.to(id).emit("active-speaker", { producerId: active ? active.producer.id : null });
    });
    room.audioObserver.on("silence", () => {
      io.to(id).emit("active-speaker", { producerId: null });
    });
    return room;
  }

  get peerCount(): number {
    return this.peers.size;
  }

  addPeer(
    socketId: string,
    name: string,
    avatarUrl?: string,
    userId?: string,
    role: ClassroomRole = "student",
    accountRole?: "teacher" | "student",
  ): void {
    if (!this.peers.has(socketId)) {
      this.peers.set(socketId, {
        name,
        avatarUrl,
        userId,
        accountRole,
        role,
        handRaised: false,
        transports: new Map(),
        producers: new Map(),
        consumers: new Map(),
      });
      this.attendanceRows.push({ socketId, name, userId, joinedAt: Date.now() });
      logger.info(`room ${this.id}: peer joined ${name} (${socketId}) as ${role}`);
    }
  }

  private classroomFormat?: ClassroomFormat;
  private readonly presenters = new Set<string>();

  presenterIds(): string[] {
    return [...this.presenters];
  }

  clearPresenterGrant(socketId: string): boolean {
    return this.presenters.delete(socketId);
  }

  countPresenters(): number {
    return this.getPeerList().filter(({ socketId, role }) => role === "host" || role === "co-host" || this.presenters.has(socketId)).length;
  }

  setPresenterPermission(socketId: string, enabled: boolean): void {
    const role = this.getPeerRole(socketId);
    if (!usesPresenterStage(this.getClassroomFormat()) || !role || role === "host" || role === "co-host") {
      throw new Error("Choose an audience member in a staged class.");
    }
    if (enabled && !this.presenters.has(socketId) && this.countPresenters() >= WEBINAR_PRESENTER_LIMIT) {
      throw new Error("This class has reached its presenter limit.");
    }
    if (enabled) this.presenters.add(socketId);
    else this.presenters.delete(socketId);
    this.enforcePublishingPermissions(socketId);
  }

  useClassroomFormat(format: ClassroomFormat): void {
    this.classroomFormat ??= format;
  }

  getClassroomFormat(): ClassroomFormat {
    return this.classroomFormat ?? "interactive";
  }

  mayPublish(socketId: string, kind: "audio" | "video"): boolean {
    const role = this.getPeerRole(socketId);
    return !!role && allowedClassroomMedia(this.getClassroomFormat(), role, kind, this.presenters.has(socketId));
  }

  enforcePublishingPermissions(socketId: string): void {
    const peer = this.peers.get(socketId);
    if (!peer) return;
    for (const [id, { producer }] of peer.producers) {
      if (!this.mayPublish(socketId, producer.kind)) {
        producer.close();
        this.removeProducer(socketId, id);
      }
    }
  }

  getPeerName(socketId: string): string | undefined {
    return this.peers.get(socketId)?.name;
  }

  getPeerRole(socketId: string): ClassroomRole | undefined {
    return this.peers.get(socketId)?.role;
  }

  /** The account role a peer joined with (from their JWT), if any. */
  getPeerAccountRole(socketId: string): "teacher" | "student" | undefined {
    return this.peers.get(socketId)?.accountRole;
  }

  /** The auth-service user id a peer joined with, if any. */
  getPeerUserId(socketId: string): string | undefined {
    return this.peers.get(socketId)?.userId;
  }

  /** True when a peer with this auth-service user id is currently in
   *  the room — the host-first check: a meeting owner who already
   *  joined means later joiners need not wait for the host.
   *  `excludeSocketId` skips one socket — the duplicate-session
   *  check passes the joiner's own id, so a socket re-emitting
   *  join-room is not a duplicate of itself. */
  hasPeerWithUserId(userId: string, excludeSocketId?: string): boolean {
    for (const [socketId, peer] of this.peers.entries()) {
      if (peer.userId === userId && socketId !== excludeSocketId) return true;
    }
    return false;
  }

  /** Like hasPeerWithUserId, but parked peers do not count: a parked
   *  peer is between rooms (the visiting host), not occupying a seat
   *  — so the duplicate-session check does not refuse the host's own
   *  return from a visit. */
  hasLivePeerWithUserId(userId: string, excludeSocketId?: string): boolean {
    for (const [socketId, peer] of this.peers.entries()) {
      if (this.parkedPeerIds.has(socketId)) continue;
      if (peer.userId === userId && socketId !== excludeSocketId) return true;
    }
    return false;
  }

  /** Change a peer's role. Returns false when the peer is not in the room. */
  setPeerRole(socketId: string, role: ClassroomRole): boolean {
    const peer = this.peers.get(socketId);
    if (!peer) return false;
    peer.role = role;
    return true;
  }

  /**
   * Set a peer's hand-raise state. Returns false when the peer is
   * not in the room; the caller keeps the previous state then.
   */
  setHandRaised(socketId: string, raised: boolean): boolean {
    const peer = this.peers.get(socketId);
    if (!peer) return false;
    peer.handRaised = raised;
    return true;
  }

  isLocked(): boolean {
    return this.locked;
  }

  setLocked(locked: boolean): void {
    this.locked = locked;
  }

  // -----------------------------------------------------------------------
  // Recording (Module 6)
  // -----------------------------------------------------------------------

  /** Client-facing recording state: what the REC badge and the join
   *  ack carry. Null startedAt/startedBy when nothing is recording. */
  getRecordingState(): {
    isRecording: boolean;
    startedAt: number | null;
    startedBy: string | null;
  } {
    return {
      isRecording: this.recording !== null,
      startedAt: this.recording ? this.recording.startedAt : null,
      startedBy: this.recording ? this.recording.startedByName : null,
    };
  }

  /** Auth-service user ids of the peers currently in the room — the
   *  download access list, snapshotted when a recording finalizes. */
  getParticipantUserIds(): string[] {
    const ids: string[] = [];
    for (const peer of this.peers.values()) {
      if (peer.userId) ids.push(peer.userId);
    }
    return ids;
  }

  /**
   * Start recording: one PlainTransport per live producer + ffmpeg
   * writing one mixed mp4. The host check lives in the socket
   * handler; here the guards are: already recording, ffmpeg missing
   * (honest error, never a fake recording), and no live producers
   * yet (nothing for ffmpeg to listen to). Only producers live at
   * start time are recorded.
   */
  async startRecording(
    socketId: string,
  ): Promise<{ ok: true; startedAt: number; fileName: string } | { ok: false; error: string }> {
    if (this.recording) return { ok: false, error: "already recording" };
    if (!isFfmpegAvailable()) return { ok: false, error: RECORDING_FFMPEG_MISSING_ERROR };
    const peer = this.peers.get(socketId);
    if (!peer) return { ok: false, error: "not in a room" };
    const producers: { producer: ms.Producer; kind: ms.MediaKind; source?: string }[] = [];
    for (const p of this.peers.values()) {
      for (const entry of p.producers.values()) {
        producers.push({ producer: entry.producer, kind: entry.producer.kind, source: entry.source });
      }
    }
    if (producers.length === 0) return { ok: false, error: "no media to record yet" };
    const startedAt = Date.now();
    const fileName = buildRecordingFileName(this.id, startedAt);
    const outputPath = path.resolve(config.recordingsDir, fileName);
    const recorder = new Recorder(outputPath);
    try {
      await recorder.start(this.router, producers);
    } catch (err) {
      logger.error("room " + this.id + ": recording start failed: " + (err instanceof Error ? err.message : String(err)));
      return { ok: false, error: "recording failed to start" };
    }
    this.recording = {
      id: randomUUID(),
      startedAt,
      startedBySocketId: socketId,
      startedByName: peer.name,
      startedByUserId: peer.userId,
      fileName,
      outputPath,
      recorder,
    };
    logger.info("room " + this.id + ": recording started by " + peer.name + " -> " + fileName);
    return { ok: true, startedAt, fileName };
  }

  /**
   * Stop recording and finalize the file: ffmpeg stops, the
   * transports close, and the caller gets the finalized record to
   * register (see signaling/recordings.ts). Null when nothing was
   * recording. A failure to stop ffmpeg still clears the state so a
   * stuck recording can never block a later one — the partial file
   * is reported with size 0 and the register step keeps it local.
   */
  async stopRecording(): Promise<FinalizedRecording | null> {
    const current = this.recording;
    if (!current) return null;
    this.recording = null;
    let size = 0;
    try {
      size = await current.recorder.stop();
    } catch (err) {
      logger.error("room " + this.id + ": recording stop failed: " + (err instanceof Error ? err.message : String(err)));
    }
    const endedAt = Date.now();
    logger.info("room " + this.id + ": recording stopped: " + current.fileName + " (" + size + " bytes)");
    return {
      id: current.id,
      roomId: this.id,
      fileName: current.fileName,
      size,
      startedAt: current.startedAt,
      endedAt,
      startedBySocketId: current.startedBySocketId,
      startedByName: current.startedByName,
      startedByUserId: current.startedByUserId,
      participantUserIds: this.getParticipantUserIds(),
      storedPath: current.outputPath,
    };
  }

  /** Last resort for close(): kill a running ffmpeg synchronously.
   *  The partial file is left on disk, unregistered. */
  killRecordingSync(): void {
    if (!this.recording) return;
    this.recording.recorder.killSync();
    this.recording = null;
  }

  // -----------------------------------------------------------------------
  // Waiting room
  // -----------------------------------------------------------------------

  /** Park a joiner in the waiting room and remember their join payload
   *  for admission. A socket already waiting is returned as-is.
   *  `reason` is "host" when the meeting requires the host to join
   *  first and the owner is not in yet, "admission" otherwise. */
  addWaiting(
    socketId: string,
    name: string,
    avatarUrl?: string,
    userId?: string,
    tokenRole: "teacher" | "student" = "student",
    meetingId?: string,
    reason: WaitingReason = "admission",
  ): WaitingPeerInfo {
    const existing = findWaitingPeer(this.waiting, socketId);
    if (existing) return existing;
    const peer: WaitingPeerInfo = { socketId, name, avatarUrl, userId, requestedAt: Date.now(), reason };
    this.waiting = addWaitingPeer(this.waiting, peer);
    this.waitingJoins.set(socketId, { name, avatarUrl, userId, tokenRole, meetingId, reason });
    logger.info(`room ${this.id}: ${name} (${socketId}) is waiting (${reason})`);
    return peer;
  }

  /** The pending waiting-room peers, in arrival order. A copy. */
  getWaitingList(): WaitingPeerInfo[] {
    return [...this.waiting];
  }

  isWaiting(socketId: string): boolean {
    return findWaitingPeer(this.waiting, socketId) !== undefined;
  }

  /**
   * Take a waiting peer out of the list and return them with the join
   * payload admission needs — or undefined when they are not waiting.
   */
  takeWaiting(socketId: string): { peer: WaitingPeerInfo; join: WaitingJoinPayload } | undefined {
    const peer = findWaitingPeer(this.waiting, socketId);
    const join = this.waitingJoins.get(socketId);
    if (!peer || !join) return undefined;
    this.waiting = removeWaitingPeer(this.waiting, socketId);
    this.waitingJoins.delete(socketId);
    return { peer, join };
  }

  /** Drop a waiting peer (deny, or they left). Returns them if they were waiting. */
  removeWaiting(socketId: string): WaitingPeerInfo | undefined {
    const peer = findWaitingPeer(this.waiting, socketId);
    if (!peer) return undefined;
    this.waiting = removeWaitingPeer(this.waiting, socketId);
    this.waitingJoins.delete(socketId);
    logger.info(`room ${this.id}: ${peer.name} (${socketId}) left the waiting room`);
    return peer;
  }

  // -----------------------------------------------------------------------
  // Polls
  // -----------------------------------------------------------------------

  /** The client-facing view of one poll, with live tallies.
   *  totalVotes counts voters (people), not options picked, so a
   *  multi-choice voter still counts once. */
  private pollView(record: PollRecord): PollView {
    const counts = tallyPollVotes(record.votes, record.options.length);
    const view: PollView = {
      id: record.id,
      question: record.question,
      options: [...record.options],
      createdBy: { socketId: record.createdBySocketId, name: record.createdByName },
      anonymous: record.anonymous,
      allowMultiple: record.allowMultiple,
      isQuiz: record.isQuiz,
      status: record.status,
      counts,
      totalVotes: record.votes.size,
      createdAt: record.createdAt,
    };
    if (record.endsAt !== undefined) view.endsAt = record.endsAt;
    // Anonymous polls carry counts only — never voter identities.
    if (!record.anonymous) {
      view.voters = votersByOption(record.votes, record.options.length, (socketId) =>
        this.peers.get(socketId)?.name,
      );
    }
    // Quiz reveal: the correct option appears only on the closed
    // view. No scoring, no leaderboard, no per-voter correctness
    // records — for a non-anonymous quiz the per-option voter names
    // already show who picked the correct option, and for an
    // anonymous quiz the counts array already gives the aggregate
    // number who picked it.
    if (record.status === "closed" && record.isQuiz && record.correctOptionIndex !== undefined) {
      view.correctOptionIndex = record.correctOptionIndex;
    }
    return view;
  }

  /** All polls in the room (open + closed), in creation order — what a
   *  new joiner receives in the join ack so they see current polls. */
  getPollViews(): PollView[] {
    return [...this.polls.values()].map((record) => this.pollView(record));
  }

  /** One poll's view, or undefined when there is no such poll. */
  getPollView(pollId: string): PollView | undefined {
    const record = this.polls.get(pollId);
    return record ? this.pollView(record) : undefined;
  }

  /** Create a poll. Callers must already have validated the question,
   *  options, duration, quiz fields and the creator's role. A timed
   *  poll records endsAt; socket.ts arms the auto-close timer for it. */
  createPoll(
    socketId: string,
    question: string,
    options: string[],
    anonymous: boolean,
    opts?: {
      allowMultiple?: boolean;
      durationSeconds?: number;
      isQuiz?: boolean;
      correctOptionIndex?: number;
    },
  ): PollView {
    const peer = this.peers.get(socketId);
    const record: PollRecord = {
      id: randomUUID(),
      question,
      options: [...options],
      createdBySocketId: socketId,
      createdByName: peer?.name ?? "Guest",
      anonymous,
      allowMultiple: opts?.allowMultiple ?? false,
      isQuiz: opts?.isQuiz ?? false,
      correctOptionIndex: opts?.correctOptionIndex,
      status: "open",
      votes: new Map(),
      endsAt:
        opts?.durationSeconds !== undefined
          ? pollEndsAt(opts.durationSeconds, Date.now())
          : undefined,
      createdAt: Date.now(),
    };
    this.polls.set(record.id, record);
    return this.pollView(record);
  }

  /**
   * Record a vote: one index for a single-choice poll, an array of
   * indexes for a multi-choice poll. A second vote on a single-choice
   * poll, a vote on a closed poll, or an out-of-range or duplicate
   * option returns an error string instead of a view; success returns
   * the updated view. A multi-choice voter MAY re-vote while the poll
   * is open: the new selection replaces the previous one, so the
   * counts stay consistent and totalVotes still counts people.
   */
  votePoll(
    socketId: string,
    pollId: string,
    optionIndices: number | number[],
  ): { poll: PollView } | { error: string } {
    const record = this.polls.get(pollId);
    if (!record) return { error: "poll not found" };
    if (record.status !== "open") return { error: "poll is closed" };
    const indices = Array.isArray(optionIndices) ? [...optionIndices] : [optionIndices];
    if (indices.length < 1) return { error: "optionIndices must not be empty" };
    if (new Set(indices).size !== indices.length) {
      return { error: "optionIndices must not contain duplicates" };
    }
    for (const index of indices) {
      if (index < 0 || index >= record.options.length) {
        return { error: "optionIndex out of range" };
      }
    }
    if (!record.allowMultiple && record.votes.has(socketId)) {
      return { error: "already voted" };
    }
    record.votes.set(socketId, indices);
    return { poll: this.pollView(record) };
  }

  /** Close a poll. Returns the final view, or undefined when there is
   *  no such poll. A poll that is already closed stays closed. The
   *  auto-close timer, if one was armed, goes with it, so a manual
   *  close never also fires a timer close. */
  closePoll(pollId: string): PollView | undefined {
    const record = this.polls.get(pollId);
    if (!record) return undefined;
    this.clearPollTimer(pollId);
    record.status = "closed";
    return this.pollView(record);
  }

  /** Store the auto-close timer handle for a timed poll, replacing
   *  any timer already armed for that poll. */
  setPollTimer(pollId: string, handle: ReturnType<typeof setTimeout>): void {
    this.clearPollTimer(pollId);
    this.pollTimers.set(pollId, handle);
  }

  /** Clear one poll's auto-close timer, if one is armed. Idempotent. */
  clearPollTimer(pollId: string): void {
    const handle = this.pollTimers.get(pollId);
    if (handle) {
      clearTimeout(handle);
      this.pollTimers.delete(pollId);
    }
  }

  /** Clear every poll auto-close timer. Idempotent. */
  clearAllPollTimers(): void {
    for (const handle of this.pollTimers.values()) clearTimeout(handle);
    this.pollTimers.clear();
  }

  /** The current participation flags, as the join ack carries them. */
  getParticipation(): { reactionsEnabled: boolean; pollVotingEnabled: boolean } {
    return { reactionsEnabled: this.reactionsEnabled, pollVotingEnabled: this.pollVotingEnabled };
  }

  /** Apply a participation patch: only the flags present change, the
   *  rest keep their value. Returns the new state. Existing votes
   *  stand when voting is switched off — only new votes are blocked,
   *  and that gate lives in the vote-poll handler. */
  setParticipation(patch: { reactionsEnabled?: boolean; pollVotingEnabled?: boolean }): {
    reactionsEnabled: boolean;
    pollVotingEnabled: boolean;
  } {
    if (patch.reactionsEnabled !== undefined) this.reactionsEnabled = patch.reactionsEnabled;
    if (patch.pollVotingEnabled !== undefined) this.pollVotingEnabled = patch.pollVotingEnabled;
    return this.getParticipation();
  }

  /** Whiteboard: page summaries (id + name), in creation order. */
  getWhiteboardPages(): WhiteboardPageSummary[] {
    this.ensureWhiteboardState();
    return this.whiteboardPages.map((p) => ({ id: p.id, name: p.name }));
  }

  /** Whiteboard: id of the page everyone is currently on. */
  getWhiteboardCurrentPageId(): string {
    this.ensureWhiteboardState();
    return this.whiteboardCurrentPageId;
  }

  /** Whiteboard: one page by id, with a copy of its elements. */
  getWhiteboardPage(pageId: string): WhiteboardPage | undefined {
    this.ensureWhiteboardState();
    const page = this.whiteboardPages.find((p) => p.id === pageId);
    if (!page) return undefined;
    return { id: page.id, name: page.name, elements: [...page.elements] };
  }

  /** Whiteboard: a copy of one page's elements (the current page
   *  when no page is given), for a new joiner or a page switch. */
  getWhiteboardElements(pageId?: string): WhiteboardElement[] {
    this.ensureWhiteboardState();
    const page =
      this.whiteboardPages.find((p) => p.id === (pageId ?? this.whiteboardCurrentPageId)) ??
      this.whiteboardPages[0];
    return [...page.elements];
  }

  /** Whiteboard: every page in order, each with a copy of its
   *  elements — the full-board snapshot for all-pages export. */
  getWhiteboardBoard(): WhiteboardPage[] {
    this.ensureWhiteboardState();
    return this.whiteboardPages.map((p) => ({ id: p.id, name: p.name, elements: [...p.elements] }));
  }

  /** Whiteboard: is drawing currently enabled for students. */
  getWhiteboardDrawingEnabled(): boolean {
    this.ensureWhiteboardState();
    return this.whiteboardDrawingEnabled;
  }

  /** Whiteboard: set the drawing flag. Returns the new value. */
  setWhiteboardDrawingEnabled(enabled: boolean): boolean {
    this.ensureWhiteboardState();
    this.whiteboardDrawingEnabled = enabled;
    return this.whiteboardDrawingEnabled;
  }

  /** Whiteboard: append one element to its page (cap 500 per page,
   *  oldest dropped). Records the add on the author's undo stack
   *  and clears their redo stack: a new action invalidates redo. */
  addWhiteboardElement(element: WhiteboardElement): void {
    this.ensureWhiteboardState();
    const page = this.whiteboardPages.find((p) => p.id === element.pageId);
    if (!page) return;
    page.elements = appendWhiteboardElement(page.elements, element);
    const undo = this.whiteboardUndoStacks.get(element.by.socketId) ?? [];
    undo.push({ pageId: element.pageId, elementId: element.id });
    this.whiteboardUndoStacks.set(
      element.by.socketId,
      undo.slice(-WHITEBOARD_UNDO_STACK_MAX),
    );
    this.whiteboardRedoStacks.delete(element.by.socketId);
  }

  /** Whiteboard: remove elements from one page by id. Returns the
   *  ids that were actually present (and removed). */
  removeWhiteboardElements(pageId: string, ids: string[]): string[] {
    this.ensureWhiteboardState();
    const page = this.whiteboardPages.find((p) => p.id === pageId);
    if (!page) return [];
    const result = removeWhiteboardElements(page.elements, ids);
    page.elements = result.elements;
    return result.removedIds;
  }

  /** Whiteboard: clear one page (the current page when none is
   *  given). Other pages are untouched. Undo of a clear is out of
   *  scope: cleared elements are not restorable. */
  clearWhiteboardPage(pageId?: string): void {
    this.ensureWhiteboardState();
    const page =
      this.whiteboardPages.find((p) => p.id === (pageId ?? this.whiteboardCurrentPageId)) ??
      this.whiteboardPages[0];
    page.elements = [];
  }

  /** Whiteboard: add a page (does not switch to it). The caller
   *  supplies the already-sanitised name. */
  addWhiteboardPage(name: string): WhiteboardPage {
    this.ensureWhiteboardState();
    const page = createWhiteboardPage(randomUUID(), name);
    this.whiteboardPages.push(page);
    return { id: page.id, name: page.name, elements: [] };
  }

  /** Whiteboard: switch the current page. False when the page does
   *  not exist (the current page is unchanged). */
  switchWhiteboardPage(pageId: string): boolean {
    this.ensureWhiteboardState();
    if (!this.whiteboardPages.some((p) => p.id === pageId)) return false;
    this.whiteboardCurrentPageId = pageId;
    return true;
  }

  /** Whiteboard: delete one page. The last remaining page cannot
   *  be deleted, and an unknown page id is refused. Deleting the
   *  current page moves everyone to the first remaining page.
   *  The remaining default-named pages are renumbered so the list
   *  stays Page 1..N (custom names are left alone).
   *  Every socket's undo / redo entries for the deleted page are
   *  purged, so a later undo can never resurrect one of its
   *  elements. Board files the page referenced stay in the
   *  registry until the room closes. */
  deleteWhiteboardPage(
    pageId: string,
  ): { ok: true; currentPageId: string; moved: boolean } | { ok: false; error: string } {
    this.ensureWhiteboardState();
    const index = this.whiteboardPages.findIndex((p) => p.id === pageId);
    if (index < 0) return { ok: false, error: "page not found" };
    if (this.whiteboardPages.length <= 1) {
      return { ok: false, error: "cannot delete the last page" };
    }
    const moved = this.whiteboardCurrentPageId === pageId;
    this.whiteboardPages.splice(index, 1);
    // Renumber the default-named pages so the list stays Page 1..N
    // with no gaps and no duplicates: deleting Page 2 of three left
    // Page 1, Page 3, and the next add would have reused Page 3.
    // Custom names (anything that is not "Page <number>") are left
    // alone, and PDF backgrounds are untouched — the pdf element's
    // page field is the PDF's own page number, not the board name.
    this.whiteboardPages.forEach((page, index) => {
      if (/^Page \d+$/.test(page.name)) page.name = "Page " + (index + 1);
    });
    if (moved) this.whiteboardCurrentPageId = this.whiteboardPages[0].id;
    for (const [socketId, entries] of this.whiteboardUndoStacks) {
      this.whiteboardUndoStacks.set(
        socketId,
        entries.filter((entry) => entry.pageId !== pageId),
      );
    }
    for (const [socketId, entries] of this.whiteboardRedoStacks) {
      this.whiteboardRedoStacks.set(
        socketId,
        entries.filter((entry) => entry.pageId !== pageId),
      );
    }
    return { ok: true, currentPageId: this.whiteboardCurrentPageId, moved };
  }

  /** Whiteboard: create one board page per PDF page, each holding a
   *  single pdf-background element for that PDF page (1-based).
   *  Page names follow the Page N sequence. Does not switch pages:
   *  the handler switches to the first new page itself. */
  addWhiteboardPdfPages(url: string, pageCount: number, by: WhiteboardAuthor): WhiteboardPage[] {
    this.ensureWhiteboardState();
    const created: WhiteboardPage[] = [];
    for (let n = 1; n <= pageCount; n++) {
      const page = createWhiteboardPage(
        randomUUID(),
        "Page " + (this.whiteboardPages.length + 1),
      );
      page.elements = [
        {
          id: randomUUID(),
          pageId: page.id,
          type: "pdf",
          url,
          page: n,
          by: { socketId: by.socketId, name: by.name },
          at: Date.now(),
        },
      ];
      this.whiteboardPages.push(page);
      created.push({ id: page.id, name: page.name, elements: [...page.elements] });
    }
    return created;
  }

  /** Whiteboard undo, own-actions-only: pop the caller's most recent
   *  element that still exists on its page (entries for elements
   *  already erased or cleared are skipped) and remove it, pushing
   *  the removed element onto their redo stack. Returns the removed
   *  page + element id, or null when there is nothing to undo. */
  undoWhiteboard(socketId: string): { pageId: string; elementId: string } | null {
    this.ensureWhiteboardState();
    const stack = this.whiteboardUndoStacks.get(socketId) ?? [];
    while (stack.length > 0) {
      const entry = stack.pop() as WhiteboardUndoEntry;
      const found = findWhiteboardElement(this.whiteboardPages, entry.pageId, entry.elementId);
      if (!found) continue;
      found.page.elements.splice(found.index, 1);
      const redo = this.whiteboardRedoStacks.get(socketId) ?? [];
      redo.push({ pageId: entry.pageId, element: found.element, index: found.index });
      this.whiteboardRedoStacks.set(socketId, redo.slice(-WHITEBOARD_UNDO_STACK_MAX));
      this.whiteboardUndoStacks.set(socketId, stack);
      return { pageId: entry.pageId, elementId: entry.elementId };
    }
    this.whiteboardUndoStacks.set(socketId, stack);
    return null;
  }

  /** Whiteboard redo, own-actions-only: restore the most recently
   *  undone element at its original position (an element with the
   *  same id already on the page is skipped) and push it back onto
   *  the undo stack, so the redo itself can be undone. Returns the
   *  restored element, or null when there is nothing to redo. */
  redoWhiteboard(socketId: string): WhiteboardElement | null {
    this.ensureWhiteboardState();
    const stack = this.whiteboardRedoStacks.get(socketId) ?? [];
    while (stack.length > 0) {
      const entry = stack.pop() as WhiteboardRedoEntry;
      const page = this.whiteboardPages.find((p) => p.id === entry.pageId);
      if (!page) continue;
      if (page.elements.some((e) => e.id === entry.element.id)) continue;
      const insertAt = Math.min(entry.index, page.elements.length);
      page.elements.splice(insertAt, 0, entry.element);
      if (page.elements.length > WHITEBOARD_MAX_ELEMENTS_PER_PAGE) {
        const dropAt = page.elements.findIndex((e) => e.id !== entry.element.id);
        if (dropAt >= 0) page.elements.splice(dropAt, 1);
      }
      const undo = this.whiteboardUndoStacks.get(socketId) ?? [];
      undo.push({ pageId: entry.pageId, elementId: entry.element.id });
      this.whiteboardUndoStacks.set(socketId, undo.slice(-WHITEBOARD_UNDO_STACK_MAX));
      this.whiteboardRedoStacks.set(socketId, stack);
      return entry.element;
    }
    this.whiteboardRedoStacks.set(socketId, stack);
    return null;
  }

  /** Whiteboard: drop one socket's undo / redo stacks (their
   *  elements stay on the board). Called from removePeer. */
  dropWhiteboardUndoStacks(socketId: string): void {
    this.whiteboardUndoStacks?.delete(socketId);
    this.whiteboardRedoStacks?.delete(socketId);
  }

  /** Whiteboard (old path): append one stroke to the current page
   *  as a pen stroke element (cap 500, oldest dropped). Kept so the
   *  whiteboard-stroke wrapper keeps working. */
  addWhiteboardStroke(stroke: WhiteboardStroke): void {
    this.ensureWhiteboardState();
    this.addWhiteboardElement({
      id: stroke.id,
      pageId: this.whiteboardCurrentPageId,
      type: "stroke",
      points: stroke.points,
      color: stroke.color,
      width: stroke.width,
      tool: "pen",
      by: stroke.by,
      at: stroke.at,
    });
  }

  /** Whiteboard (old path): the current page's strokes, oldest
   *  first, as plain WhiteboardStroke records. */
  getWhiteboardStrokes(): WhiteboardStroke[] {
    this.ensureWhiteboardState();
    return this.getWhiteboardElements()
      .filter((e): e is Extract<WhiteboardElement, { type: "stroke" }> => e.type === "stroke")
      .map((e) => ({
        id: e.id,
        points: e.points,
        color: e.color,
        width: e.width,
        by: e.by,
        at: e.at,
      }));
  }

  /** Whiteboard (old path): clear the current page. Other pages
   *  are untouched. */
  clearWhiteboardStrokes(): void {
    this.clearWhiteboardPage();
  }

  // -----------------------------------------------------------------------
  // Chat history
  // -----------------------------------------------------------------------

  /** Chat: append one message (cap 50, oldest dropped). */
  addChatMessage(entry: ChatMessage): void {
    this.chatHistory = appendChatMessage(this.chatHistory, entry);
  }

  /** Chat: a copy of the history, oldest first, for a new joiner. */
  getChatHistory(): ChatMessage[] {
    return [...this.chatHistory];
  }

  /** Chat: remove one message by its server-assigned id. Returns
   *  true when a message was removed, false when there is no such id. */
  removeChatMessage(id: string): boolean {
    const at = this.chatHistory.findIndex((message) => message.id === id);
    if (at < 0) return false;
    this.chatHistory.splice(at, 1);
    return true;
  }

  /**
   * Pause every audio producer except the caller's (mute all). Emits
   * producer-paused per producer so clients update their mute state.
   * Returns how many producers were paused.
   */
  async pauseAllAudio(exceptSocketId: string): Promise<number> {
    let paused = 0;
    for (const [socketId, peer] of this.peers) {
      if (socketId === exceptSocketId) continue;
      paused += await this.pauseProducers(peer, "audio");
    }
    return paused;
  }

  /**
   * Pause one peer's unpaused producers of a kind: "audio" for a
   * moderator mute, "video" for disabling a participant's camera.
   * Video means camera only (source "cam") — a screen-share
   * producer is never paused here. Emits producer-paused per
   * producer, like pauseAllAudio. Returns how many producers were
   * newly paused; 0 when the peer is not in the room or nothing
   * was unpaused. One-shot only: no muted-by-moderator state is
   * kept, so the target unmutes (or re-enables their camera) with
   * the normal resume-producer toggle, exactly like after mute-all.
   */
  async pausePeerProducers(targetSocketId: string, kind: "audio" | "video"): Promise<number> {
    const peer = this.peers.get(targetSocketId);
    if (!peer) return 0;
    return this.pauseProducers(peer, kind);
  }

  /**
   * Pause one peer's unpaused producers of the given kind, emitting
   * producer-paused per producer. Returns how many were paused.
   */
  private async pauseProducers(peer: Peer, kind: "audio" | "video"): Promise<number> {
    let paused = 0;
    for (const [producerId, entry] of peer.producers) {
      if (kind === "audio") {
        if (entry.producer.kind !== "audio" || entry.producer.paused) continue;
      } else if (!isCameraVideoProducer(entry.producer.kind, entry.source) || entry.producer.paused) {
        continue;
      }
      await entry.producer.pause();
      this.io.to(this.id).emit("producer-paused", { producerId });
      paused += 1;
    }
    return paused;
  }

  getPeerList(): PeerInfo[] {
    // Parked peers (the visiting host) left the socket.io room, so
    // they are not listed — their record stays in `peers` so their
    // role survives the visit, and peerCount still counts them so
    // the room never closes while the host is away.
    return [...this.peers.entries()]
      .filter(([socketId]) => !this.parkedPeerIds.has(socketId))
      .map(([socketId, peer]) => ({
      socketId,
      name: peer.name,
      avatarUrl: peer.avatarUrl,
      role: peer.role,
      handRaised: peer.handRaised,
    }));
  }

  getProducerList(exceptSocketId?: string): ProducerInfo[] {
    const out: ProducerInfo[] = [];
    for (const [socketId, peer] of this.peers) {
      if (socketId === exceptSocketId) continue;
      for (const [producerId, entry] of peer.producers) {
        out.push({
          producerId,
          socketId,
          kind: entry.producer.kind,
          name: peer.name,
          source: entry.source,
          paused: entry.producer.paused,
          avatarUrl: peer.avatarUrl,
        });
      }
    }
    return out;
  }

  private peerOf(socketId: string): Peer {
    const peer = this.peers.get(socketId);
    if (!peer) throw new Error("peer not in room");
    return peer;
  }

  async createTransport(socketId: string, direction: "send" | "recv"): Promise<TransportParams> {
    const peer = this.peerOf(socketId);
    const transport = await this.router.createWebRtcTransport({
      listenIps: [{ ip: config.mediasoup.listenIp, announcedIp: config.mediasoup.announcedIp }],
      enableUdp: true,
      enableTcp: true,
      preferUdp: true,
      initialAvailableOutgoingBitrate: 1_000_000,
    });
    peer.transports.set(transport.id, transport);

    transport.on("dtlsstatechange", (state) => {
      if (state === "closed" || state === "failed") {
        logger.warn(`room ${this.id}: transport ${transport.id} dtls ${state} — closing`);
        this.closeTransport(socketId, transport.id);
      }
    });
    transport.observer.on("close", () => {
      this.closeTransport(socketId, transport.id);
    });

    logger.info(`room ${this.id}: ${direction} transport ${transport.id} for ${socketId}`);
    return {
      id: transport.id,
      iceParameters: transport.iceParameters,
      iceCandidates: transport.iceCandidates,
      dtlsParameters: transport.dtlsParameters,
    };
  }

  async connectTransport(
    socketId: string,
    transportId: string,
    dtlsParameters: ms.DtlsParameters,
  ): Promise<void> {
    const peer = this.peerOf(socketId);
    const transport = peer.transports.get(transportId);
    if (!transport) throw new Error("transport not found");
    await transport.connect({ dtlsParameters });
  }

  async produce(
    socketId: string,
    transportId: string,
    kind: ms.MediaKind,
    rtpParameters: ms.RtpParameters,
    appData?: Record<string, unknown>,
  ): Promise<ms.Producer> {
    const peer = this.peerOf(socketId);
    if (!this.mayPublish(socketId, kind)) throw new Error("Classroom format blocks this media.");
    if (usesPresenterStage(this.getClassroomFormat()) && peer.producers.size >= 3) throw new Error("Presenter media limit reached.");
    const transport = peer.transports.get(transportId);
    if (!transport) throw new Error("transport not found");
    const producer = await transport.produce({ kind, rtpParameters, appData });
    if (!this.mayPublish(socketId, kind) || (usesPresenterStage(this.getClassroomFormat()) && peer.producers.size >= 3)) {
      producer.close();
      throw new Error("This track cannot be published in this classroom.");
    }
    const source = typeof appData?.source === "string" ? appData.source : undefined;
    peer.producers.set(producer.id, { producer, transportId, source });

    // Fires when the client closes just this producer (e.g. stops screen
    // share) as well as when the transport goes away.
    producer.observer.on("close", () => this.removeProducer(socketId, producer.id));
    producer.on("transportclose", () => this.removeProducer(socketId, producer.id));

    if (kind === "audio") {
      // Some mediasoup builds lack removeProducer; addProducer is always safe.
      await this.audioObserver.addProducer({ producerId: producer.id }).catch(() => {});
    }
    logger.info(`room ${this.id}: new ${kind} producer ${producer.id} from ${peer.name}`);
    return producer;
  }

  async consume(
    socketId: string,
    transportId: string,
    producerId: string,
    rtpCapabilities: ms.RtpCapabilities,
  ): Promise<ms.Consumer> {
    const peer = this.peerOf(socketId);
    const transport = peer.transports.get(transportId);
    if (!transport) throw new Error("transport not found");
    if (!this.router.canConsume({ producerId, rtpCapabilities })) {
      throw new Error("cannot consume this producer with the given capabilities");
    }
    const consumer = await transport.consume({ producerId, rtpCapabilities, paused: true });
    peer.consumers.set(consumer.id, { consumer, transportId });

    consumer.on("transportclose", () => {
      peer.consumers.delete(consumer.id);
    });
    consumer.on("producerclose", () => {
      peer.consumers.delete(consumer.id);
      this.io.to(socketId).emit("consumer-closed", { consumerId: consumer.id, producerId });
    });
    if (usesPresenterStage(this.getClassroomFormat()) && !this.mayPublish(socketId, "video") && consumer.type === "simulcast") {
      await consumer.setPreferredLayers({ spatialLayer: 0 }).catch(() => {});
    }
    return consumer;
  }

  async resumeConsumer(socketId: string, consumerId: string): Promise<void> {
    const entry = this.peerOf(socketId).consumers.get(consumerId);
    if (!entry) throw new Error("consumer not found");
    await entry.consumer.resume();
  }

  async setProducerPaused(socketId: string, producerId: string, paused: boolean): Promise<void> {
    const entry = this.peerOf(socketId).producers.get(producerId);
    if (!entry) throw new Error("producer not found");
    if (paused) await entry.producer.pause();
    else await entry.producer.resume();
    this.io.to(this.id).emit(paused ? "producer-paused" : "producer-resumed", { producerId });
  }

  /** Remove one producer and notify the room. Idempotent. */
  private removeProducer(socketId: string, producerId: string): void {
    const peer = this.peers.get(socketId);
    if (!peer || !peer.producers.delete(producerId)) return;
    this.removeAudioProducer(producerId);
    this.io.to(this.id).emit("producer-closed", { producerId });
  }

  /** Close one transport and everything riding on it. Idempotent. */
  private closeTransport(socketId: string, transportId: string): void {
    const peer = this.peers.get(socketId);
    if (!peer) return;
    const transport = peer.transports.get(transportId);
    if (!transport) return;
    peer.transports.delete(transportId);

    for (const [producerId, entry] of [...peer.producers]) {
      if (entry.transportId === transportId) {
        try {
          entry.producer.close();
        } catch {
          /* already closed */
        }
        this.removeProducer(socketId, producerId);
      }
    }
    for (const [consumerId, entry] of peer.consumers) {
      if (entry.transportId === transportId) {
        peer.consumers.delete(consumerId);
        try {
          entry.consumer.close();
        } catch {
          /* already closed */
        }
      }
    }
    try {
      transport.close();
    } catch {
      /* already closed */
    }
  }

  private removeAudioProducer(producerId: string): void {
    const obs = this.audioObserver as unknown as {
      removeProducer?: (arg: { producerId: string }) => Promise<void>;
    };
    if (typeof obs.removeProducer === "function") {
      obs.removeProducer({ producerId }).catch(() => {});
    }
  }

  /**
   * Remove a peer entirely: close all transports/producers/consumers,
   * notify the room. Returns remaining peer count.
   */
  removePeer(socketId: string): number {
    const peer = this.peers.get(socketId);
    if (!peer) return this.peers.size;
    for (const transportId of [...peer.transports.keys()]) {
      this.closeTransport(socketId, transportId);
    }
    // The host leaving must not leave the room hostless: promote the
    // first co-host, else the first teacher, else the longest-standing
    // remaining peer. The new host is announced like any role change.
    if (peer.role === "host" && this.peers.size > 1) {
      const successor = [...this.peers.entries()].find(
        ([id, p]) => id !== socketId && p.role === "co-host",
      ) ?? [...this.peers.entries()].find(
        ([id, p]) => id !== socketId && p.role === "teacher",
      ) ?? [...this.peers.entries()].find(([id]) => id !== socketId);
      if (successor) {
        successor[1].role = "host";
        this.io.to(this.id).emit("role-changed", {
          socketId: successor[0],
          name: successor[1].name,
          role: "host",
        });
        logger.info(`room ${this.id}: host left, ${successor[1].name} promoted to host`);
      }
    }
    // Attendance: close this peer's open join row (the latest one for
    // this socket — a rejoin starts a fresh row in addPeer).
    const leftAt = Date.now();
    for (let i = this.attendanceRows.length - 1; i >= 0; i--) {
      const row = this.attendanceRows[i];
      if (row.socketId === socketId && row.leftAt === undefined) {
        row.leftAt = leftAt;
        row.durationMs = attendanceDurationMs(row.joinedAt, leftAt);
        break;
      }
    }
    this.peers.delete(socketId);
    this.presenters?.delete(socketId);
    this.parkedPeerIds.delete(socketId);
    // Whiteboard: a disconnected socket loses its undo / redo
    // stacks (their elements stay on the board). The optional
    // chaining covers bare test instances that never seeded them.
    this.dropWhiteboardUndoStacks(socketId);
    logger.info(`room ${this.id}: peer left ${peer.name} (${socketId})`);
    return this.peers.size;
  }

  /** The meeting code for this room, when it is a scheduled meeting. */
  getMeetingId(): string | undefined {
    return this.meetingId;
  }

  /** Record the meeting code (the join handler calls this on join). */
  setMeetingId(meetingId: string): void {
    this.meetingId = meetingId;
  }

  /**
   * Store the end-of-meeting quality summary (written by the
   * quality-analytics worker). Opaque — stored as-is and passed
   * through into the attendance report untouched.
   */
  setQualitySummary(summary: unknown): void {
    this.qualitySummary = summary;
  }

  /**
   * Store one peer's averaged quality view, as sent by its
   * `quality-report` on leave. Callers validate first (the
   * sanitizeQualityReport result). A re-send overwrites: the latest
   * view for a socket wins.
   */
  setQualityReport(socketId: string, summary: QualitySummary): void {
    this.qualityReports.set(socketId, summary);
  }

  /**
   * Merge every stored per-peer view into the room's end-of-meeting
   * summary (a peer's own view of itself wins over observers').
   * Undefined when nobody reported. Does not write anything — use
   * finalizeQualitySummary at room close for that.
   */
  getQualitySummary(): QualitySummary | undefined {
    const reports: Array<{ senderSocketId: string; summary: QualitySummary }> = [];
    for (const [senderSocketId, summary] of this.qualityReports) {
      reports.push({ senderSocketId, summary });
    }
    return mergeQualitySummaries(reports);
  }

  /**
   * Build the merged summary and store it as the room's
   * qualitySummary, so buildAttendanceReport carries it as the
   * opaque `qualitySummary` field. Returns the summary, or
   * undefined when nobody reported. Safe to call after close() —
   * the reports survive it.
   */
  finalizeQualitySummary(): QualitySummary | undefined {
    const summary = this.getQualitySummary();
    if (summary) this.setQualitySummary(summary);
    return summary;
  }

  /**
   * Build the finished attendance report for this room. Rows still
   * open (peers in the room when it closed) are closed at the build
   * time. Safe to call after close() — the rows survive it.
   */
  buildAttendanceReport(): AttendanceReport {
    return buildAttendanceReport(
      this.meetingId ?? null,
      this.id,
      this.createdAt,
      Date.now(),
      this.attendanceRows,
      this.qualitySummary,
    );
  }

  // -----------------------------------------------------------------------
  // Breakout rooms (Module 6)
  // -----------------------------------------------------------------------

  /** The main room id this room is a breakout of, if any. */
  getParentRoomId(): string | undefined {
    return this.parentRoomId;
  }

  /** Mark this room as a breakout of `mainRoomId` (socket.ts sets this
   *  when the breakout room is created). */
  setParentRoomId(mainRoomId: string): void {
    this.parentRoomId = mainRoomId;
  }

  /** True while this room has an active breakout session. */
  hasBreakoutSession(): boolean {
    return this.breakoutSession !== null;
  }

  /**
   * Start a breakout session: `count` rooms named "Breakout 1"..
   * "Breakout N" with deterministic ids (main id + ":b" + number).
   * `assignments` is the per-room member socket ids (from
   * buildBreakoutAssignment); names are resolved from this room's
   * peer list at creation time — a peer who already left is skipped.
   * The host is never a member: callers must not assign them.
   */
  createBreakoutSession(count: number, assignments: string[][], endsAt: number | null = null): BreakoutSessionView {
    const rooms: BreakoutRoomInfo[] = [];
    for (let i = 0; i < count; i++) {
      const members: BreakoutMember[] = [];
      for (const socketId of assignments[i] ?? []) {
        const peer = this.peers.get(socketId);
        if (peer) members.push({ socketId, name: peer.name });
      }
      rooms.push({ index: i, name: breakoutRoomName(i), roomId: breakoutRoomId(this.id, i), members });
    }
    this.breakoutSession = rooms;
    this.breakoutEndsAt = endsAt;
    return { rooms: rooms.map((room) => ({ ...room, members: [...room.members] })), endsAt };
  }

  /** The client-facing view of the session, or null when none is active. A copy. */
  getBreakoutSession(): BreakoutSessionView | null {
    if (!this.breakoutSession) return null;
    return {
      endsAt: this.breakoutEndsAt,
      rooms: this.breakoutSession.map((room) => ({
        index: room.index,
        name: room.name,
        roomId: room.roomId,
        members: room.members.map((m) => ({ socketId: m.socketId, name: m.name })),
      })),
    };
  }

  /** The breakout room ids of the session, in order (empty when none). */
  getBreakoutRoomIds(): string[] {
    return (this.breakoutSession ?? []).map((room) => room.roomId);
  }

  /** Which breakout room (index) a socket is assigned to, or null when
   *  they are in no breakout of this session. */
  getBreakoutIndex(socketId: string): number | null {
    for (const room of this.breakoutSession ?? []) {
      if (room.members.some((m) => m.socketId === socketId)) return room.index;
    }
    return null;
  }

  /** Add one member to a breakout room of the session (a peer moving
   *  out of the main room into it). Returns false when there is no
   *  session, the index is out of range, or they are already a member
   *  of that room. */
  addBreakoutMember(socketId: string, name: string, index: number): boolean {
    if (!this.breakoutSession) return false;
    const target = this.breakoutSession[index];
    if (!target) return false;
    if (target.members.some((m) => m.socketId === socketId)) return false;
    target.members.push({ socketId, name });
    return true;
  }

  /** Move one member to another breakout room of the session. Returns
   *  false when there is no session, the index is out of range, or the
   *  socket is not a member of any room of the session. */
  moveBreakoutMember(socketId: string, toIndex: number): boolean {
    if (!this.breakoutSession) return false;
    const target = this.breakoutSession[toIndex];
    if (!target) return false;
    let member: BreakoutMember | undefined;
    for (const room of this.breakoutSession) {
      const at = room.members.findIndex((m) => m.socketId === socketId);
      if (at >= 0) member = room.members.splice(at, 1)[0];
    }
    if (!member) return false;
    target.members.push(member);
    return true;
  }

  /**
   * Drop one socket from the session roster (they left for real —
   * disconnected from their breakout room instead of moving). The
   * caller checks the mid-move case first: when the socket's session
   * membership already points at a DIFFERENT breakout than the room
   * they just left, they are moving, not leaving, and must be kept.
   * Returns true when a member was removed.
   */
  removeBreakoutMember(socketId: string): boolean {
    if (!this.breakoutSession) return false;
    let removed = false;
    for (const room of this.breakoutSession) {
      const before = room.members.length;
      room.members = room.members.filter((m) => m.socketId !== socketId);
      if (room.members.length !== before) removed = true;
    }
    return removed;
  }

  /** Rename one breakout room of the session. Returns false when
   *  there is no session or the index is out of range. */
  renameBreakoutRoom(index: number, name: string): boolean {
    if (!this.breakoutSession) return false;
    const target = this.breakoutSession[index];
    if (!target) return false;
    target.name = name;
    return true;
  }

  /** The session end time (null: no limit). */
  getBreakoutEndsAt(): number | null {
    return this.breakoutEndsAt;
  }

  /** Set (or clear, with null) the session end time. */
  setBreakoutEndsAt(endsAt: number | null): void {
    this.breakoutEndsAt = endsAt;
  }

  /** Store the duration timer handle for the active session. */
  setBreakoutTimer(handle: ReturnType<typeof setTimeout>): void {
    this.breakoutTimer = handle;
  }

  /** Clear the duration timer, if one is armed. Idempotent. */
  clearBreakoutTimer(): void {
    if (this.breakoutTimer) {
      clearTimeout(this.breakoutTimer);
      this.breakoutTimer = null;
    }
  }

  /**
   * Refresh one roster member's socket id after a leave + re-join
   * move: the roster still names the socket the peer left on, and
   * the rejoin arrives on a fresh socket id. Matches by display name
   * (the roster carries no user id) and only when exactly one member
   * of that room matches, so two guests sharing a name never steal
   * each other's entry. Returns false when nothing was relinked.
   */
  relinkBreakoutMember(index: number, name: string, newSocketId: string): boolean {
    if (!this.breakoutSession) return false;
    const target = this.breakoutSession[index];
    if (!target) return false;
    const matches = target.members.filter((m) => m.name === name);
    if (matches.length !== 1) return false;
    const member = matches[0];
    if (!member || member.socketId === newSocketId) return false;
    member.socketId = newSocketId;
    return true;
  }

  /** Record that the host is visiting breakout `index`. */
  setVisitingHost(socketId: string, breakoutIndex: number): void {
    this.visitingHost = { socketId, breakoutIndex };
  }

  /** The visit in progress, if any. A copy. */
  getVisitingHost(): { socketId: string; breakoutIndex: number } | null {
    return this.visitingHost ? { ...this.visitingHost } : null;
  }

  /** Clear the visit marker. The parked peer record is untouched. */
  clearVisitingHost(): void {
    this.visitingHost = null;
  }

  /**
   * The visiting host arrived in the breakout room on a fresh socket
   * (leave + re-join changes the socket id): point the marker at the
   * new socket so the return path recognises them. No-op when no
   * visit is in progress.
   */
  noteVisitingHostArrived(socketId: string): void {
    if (this.visitingHost) this.visitingHost.socketId = socketId;
  }

  /** Store the transit timer handle for a parked peer. */
  setVisitExpiry(handle: ReturnType<typeof setTimeout>): void {
    this.visitExpiry = handle;
  }

  /** Clear the transit timer, if one is armed. Idempotent. */
  clearVisitExpiry(): void {
    if (this.visitExpiry) {
      clearTimeout(this.visitExpiry);
      this.visitExpiry = null;
    }
  }

  /** True while the transit timer for a parked peer is armed. */
  isVisitExpiryArmed(): boolean {
    return this.visitExpiry !== null;
  }

  /**
   * Park a peer: tear their media down (transports, producers,
   * consumers — the socket is gone, so the media is dead) but keep
   * the peer record, so their role survives. No promotion runs and
   * the attendance row stays open: this is a visit, not a leave.
   * Returns false when the peer is not in the room or already parked.
   */
  parkPeer(socketId: string): boolean {
    const peer = this.peers.get(socketId);
    if (!peer || this.parkedPeerIds.has(socketId)) return false;
    for (const transportId of [...peer.transports.keys()]) {
      this.closeTransport(socketId, transportId);
    }
    this.parkedPeerIds.add(socketId);
    return true;
  }

  /** True when the peer's record is parked in this room. */
  isParked(socketId: string): boolean {
    return this.parkedPeerIds.has(socketId);
  }

  /** The parked peer, if any (at most one: only the host can visit). */
  getParkedPeer(): { socketId: string; name: string; userId?: string; role: ClassroomRole } | null {
    for (const socketId of this.parkedPeerIds) {
      const peer = this.peers.get(socketId);
      if (peer) return { socketId, name: peer.name, userId: peer.userId, role: peer.role };
    }
    return null;
  }

  /**
   * Adopt a parked peer record onto a fresh socket id: the host
   * coming back from a visit (or a recall while visiting) keeps
   * their record — name, role, open attendance row — under the new
   * socket. Returns false when the parked record is gone or the new
   * socket id is already a peer.
   */
  adoptParkedPeer(oldSocketId: string, newSocketId: string): boolean {
    const peer = this.peers.get(oldSocketId);
    if (!peer || !this.parkedPeerIds.has(oldSocketId)) return false;
    if (this.peers.has(newSocketId)) return false;
    this.peers.delete(oldSocketId);
    this.peers.set(newSocketId, peer);
    this.parkedPeerIds.delete(oldSocketId);
    return true;
  }

  /** End the session: the roster is gone, and the duration timer
   *  with it. Breakout Room instances are NOT closed here — they
   *  close naturally as their peers leave (or with the main room,
   *  see socket.ts). The parked peer record, if any, is untouched:
   *  a visiting host still has to come back to the main room. */
  clearBreakoutSession(): void {
    this.clearBreakoutTimer();
    this.breakoutSession = null;
    this.breakoutEndsAt = null;
  }

  close(): void {
    // A recording left running when the room dies is killed here —
    // the clean finalize (stop + register) happens in socket.ts
    // before close() when the last peer leaves normally.
    this.killRecordingSync();
    try {
      this.router.close();
    } catch {
      /* already closed */
    }
    this.peers.clear();
    this.clearAllPollTimers();
    this.polls.clear();
    this.waiting = [];
    this.waitingJoins.clear();
    this.clearBreakoutTimer();
    this.clearVisitExpiry();
    this.breakoutSession = null;
    this.breakoutEndsAt = null;
    this.visitingHost = null;
    this.parkedPeerIds.clear();
  }
}
