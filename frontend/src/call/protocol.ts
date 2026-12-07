import type { ClassroomFormat } from "./classroomFormats.ts";
import type { types as mc } from "mediasoup-client";

/** Mirror of the media-service signaling protocol (see its README). */

export type MediaKind = "audio" | "video";

/** Live Classroom roles. One role per peer; first joiner is host. */
export type ClassroomRole = "host" | "co-host" | "teacher" | "student";

export const CLASSROOM_ROLE_LABELS: Record<ClassroomRole, string> = {
  host: "Host",
  "co-host": "Co-host",
  teacher: "Teacher",
  student: "Student",
};

/** May mute all, remove a participant, lock the meeting. */
export function canModerateRole(role: ClassroomRole): boolean {
  return role === "host" || role === "co-host" || role === "teacher";
}

/** May change roles and end the meeting. Host only. */
export function canManageRoles(role: ClassroomRole): boolean {
  return role === "host";
}

/**
 * Rank order for removal, mirroring classroomRoleRank in the
 * media-service (validation.ts): host > co-host > teacher > student.
 * A caller may only remove a participant strictly below them.
 */
export const CLASSROOM_ROLE_RANKS: Record<ClassroomRole, number> = {
  host: 3,
  "co-host": 2,
  teacher: 1,
  student: 0,
};

export function classroomRoleRank(role: ClassroomRole): number {
  return CLASSROOM_ROLE_RANKS[role] ?? 0;
}

/** May remove a participant: a moderator whose rank strictly exceeds
 *  the target's — same rule as canRemoveParticipant on the server. */
export function canRemoveParticipantRole(callerRole: ClassroomRole, targetRole: ClassroomRole): boolean {
  return canModerateRole(callerRole) && classroomRoleRank(callerRole) > classroomRoleRank(targetRole);
}

/** May admit the whole waiting room at once: host or co-host only —
 *  same rule as canAdmitAllWaiting on the server. Teachers may admit
 *  one waiting peer at a time, but not the whole room. */
export function canAdmitAllWaitingRole(role: ClassroomRole): boolean {
  return role === "host" || role === "co-host";
}

/** Ack for admit-all-waiting: how many waiting peers were admitted
 *  (0 when the waiting room was empty — not an error). */
export interface AdmitAllWaitingAck {
  ok: boolean;
  error?: string;
  admitted?: number;
}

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
  role?: ClassroomRole;
}

export interface PeerInfo {
  socketId: string;
  name: string;
  /** absolute avatar URL of the peer, if they set one */
  avatarUrl?: string;
  role: ClassroomRole;
}

export interface JoinAck {
  ok: boolean;
  error?: string;
  routerRtpCapabilities?: mc.RtpCapabilities;
  producers?: ServerProducerInfo[];
  peers?: PeerInfo[];
  /** the role the server gave this client (host for the first joiner) */
  role?: ClassroomRole;
  /** true when this client was parked in the waiting room instead of
   *  joining: no media yet — an "admitted" event later carries the
   *  full join ack and completes the join */
  waiting?: boolean;
  /** why this client is waiting: "host" when the meeting requires
   *  the host to join first (auto-admitted when the owner joins),
   *  "admission" for the ordinary waiting room */
  waitingReason?: WaitingReason;
  /** pending waiting-room peers, sent only to moderators */
  waitingList?: WaitingPeerInfo[];
  /** the whiteboard pages in the room when this client joined */
  whiteboardPages?: WhiteboardPage[];
  /** the page this client lands on (the room's current page) */
  whiteboardCurrentPageId?: string;
  /** the elements on the current page when this client joined
   *  (current page only; other pages load on switch) */
  whiteboardElements?: WhiteboardElement[];
  /** whether students may draw on the whiteboard when this client
   *  joined (moderators are never blocked; defaults true) */
  whiteboardDrawingEnabled?: boolean;
  /** the room's current polls (open and closed) when this client joined */
  polls?: PollView[];
  /** the room's current participation flags when this client joined
   *  (both default true when absent) */
  participation?: ParticipationState;
  format?: ClassroomFormat;
  presenterIds?: string[];
  /** the room chat history when this client joined (oldest first,
   *  capped at 50 by the server); the admit ack carries it too */
  chatHistory?: ChatMessageIn[];
  /** a recording already running when this client joined */
  recording?: RecordingState;
  /** the room's active breakout session, if any, so a late joiner to
   *  the main room sees the roster */
  breakoutSession?: BreakoutSession;
}

/**
 * The join-room payload the client sends (see CallEngine.join in
 * engine.ts). joinToken is the short-lived token the link page gets
 * from verify-password on a correct password; the media-service
 * demands it for password meetings and ignores it otherwise.
 * buildJoinRoomPayload omits every optional field that is absent, so
 * the wire payload never carries an explicit undefined.
 */
export interface JoinRoomPayload {
  roomId: string;
  name: string;
  avatarUrl?: string;
  token?: string;
  role: ClassroomRole;
  meetingId?: string;
  joinToken?: string;
}

export function buildJoinRoomPayload(input: {
  roomId: string;
  name: string;
  avatarUrl?: string;
  token?: string;
  role: ClassroomRole;
  meetingId?: string;
  joinToken?: string;
}): JoinRoomPayload {
  const payload: JoinRoomPayload = {
    roomId: input.roomId,
    name: input.name,
    role: input.role,
  };
  if (input.avatarUrl !== undefined) payload.avatarUrl = input.avatarUrl;
  if (input.token !== undefined) payload.token = input.token;
  if (input.meetingId !== undefined) payload.meetingId = input.meetingId;
  if (input.joinToken !== undefined) payload.joinToken = input.joinToken;
  return payload;
}

/**
 * Whiteboard (interactive board): elements on shared pages. Points and
 * coordinates are normalised 0-1 so peers with different canvas sizes
 * agree. Colours are the six allowlisted hex values (black, red, blue,
 * green, orange, purple) — the server rejects anything else. One page
 * holds at most WHITEBOARD_MAX_STROKES elements (oldest dropped);
 * the constant keeps its name for history but now caps elements per
 * page, not strokes. A pdf element is a page background: one pdf
 * element per imported PDF page, on its own board page.
 */
export const WHITEBOARD_MAX_STROKES = 500;

export const WHITEBOARD_COLORS = [
  "#000000",
  "#e03131",
  "#1971c2",
  "#2f9e44",
  "#f76707",
  "#7048e8",
] as const;

export const WHITEBOARD_COLOR_LABELS: Record<string, string> = {
  "#000000": "Black",
  "#e03131": "Red",
  "#1971c2": "Blue",
  "#2f9e44": "Green",
  "#f76707": "Orange",
  "#7048e8": "Purple",
};

export interface WhiteboardPoint {
  x: number;
  y: number;
}

/** Fields every whiteboard element carries: the server-assigned id,
 *  the page it lives on, who drew it, and when. */
export interface WhiteboardElementBase {
  id: string;
  pageId: string;
  by: { socketId: string; name: string };
  at: number;
}

export type WhiteboardStrokeTool = "pen" | "marker";

export interface WhiteboardStrokeElement extends WhiteboardElementBase {
  type: "stroke";
  points: WhiteboardPoint[];
  color: string;
  width: number;
  tool: WhiteboardStrokeTool;
}

export interface WhiteboardShapeElement extends WhiteboardElementBase {
  type: "shape";
  shape: "rect" | "ellipse";
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  width: number;
}

export interface WhiteboardLineElement extends WhiteboardElementBase {
  type: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
}

export interface WhiteboardArrowElement extends WhiteboardElementBase {
  type: "arrow";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
}

export interface WhiteboardTextElement extends WhiteboardElementBase {
  type: "text";
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
}

export interface WhiteboardStickyElement extends WhiteboardElementBase {
  type: "sticky";
  x: number;
  y: number;
  text: string;
  color: string;
}

export interface WhiteboardImageElement extends WhiteboardElementBase {
  type: "image";
  x: number;
  y: number;
  w: number;
  h: number;
  url: string;
  name?: string;
}

export interface WhiteboardPdfElement extends WhiteboardElementBase {
  type: "pdf";
  url: string;
  /** 1-based page of the imported PDF this element backgrounds */
  page: number;
}

export type WhiteboardElement =
  | WhiteboardStrokeElement
  | WhiteboardShapeElement
  | WhiteboardLineElement
  | WhiteboardArrowElement
  | WhiteboardTextElement
  | WhiteboardStickyElement
  | WhiteboardImageElement
  | WhiteboardPdfElement;

/**
 * A new element as the client sends it: without id/by/at/pageId —
 * the server assigns id/by/at, and the pageId rides alongside it in
 * the whiteboard-element payload. A plain Omit over the union would
 * keep only the shared keys, so this distributes over the members.
 */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

export type WhiteboardElementInput = DistributiveOmit<
  WhiteboardElement,
  "id" | "by" | "at" | "pageId"
>;

/** One whiteboard page. */
export interface WhiteboardPage {
  id: string;
  name: string;
}

/**
 * WhiteboardStroke is superseded by WhiteboardElement (a stroke is
 * now a WhiteboardStrokeElement with a tool). Kept exported for
 * existing imports; new code uses WhiteboardElement.
 */
export interface WhiteboardStroke {
  id: string;
  points: WhiteboardPoint[];
  color: string;
  width: number;
  by: { socketId: string; name: string };
  at: number;
}

/** Broadcast when one element lands (whiteboard-element). */
export interface WhiteboardElementIn {
  element: WhiteboardElement;
}

/** Broadcast when an erase removes elements (whiteboard-elements-removed). */
export interface WhiteboardElementsRemovedIn {
  pageId: string;
  ids: string[];
}

/** Broadcast when a page is added (whiteboard-page-added). */
export interface WhiteboardPageAddedIn {
  page: WhiteboardPage;
}

/** Broadcast when the room switches page (whiteboard-page-changed):
 *  elements is the new current page, current page only. */
export interface WhiteboardPageChangedIn {
  pageId: string;
  elements: WhiteboardElement[];
}

/** Broadcast with the full page list (whiteboard-pages-set), e.g.
 *  after a PDF import adds one page per PDF page. */
export interface WhiteboardPagesSetIn {
  pages: WhiteboardPage[];
}

/** Broadcast when a moderator flips the drawing toggle
 *  (whiteboard-drawing-changed). */
export interface WhiteboardDrawingChangedIn {
  enabled: boolean;
}

/** Broadcast when a page is cleared (whiteboard-cleared): only the
 *  named page is cleared. */
export interface WhiteboardClearedIn {
  pageId: string;
  by: string;
  at: number;
}

/** Ack for whiteboard-element: the server-assigned element id. */
export interface WhiteboardElementAck {
  ok: boolean;
  error?: string;
  id?: string;
}

/** Ack for whiteboard-erase: the ids the erase removed. */
export interface WhiteboardEraseAck {
  ok: boolean;
  error?: string;
  removedIds?: string[];
}

/** Ack for whiteboard-undo / whiteboard-redo: the element the undo
 *  removed or the redo restored. */
export interface WhiteboardUndoRedoAck {
  ok: boolean;
  error?: string;
  elementId?: string;
}

/** Ack for whiteboard-add-page: the page the server created (the
 *  whiteboard-page-added broadcast follows anyway). */
export interface WhiteboardPageAck {
  ok: boolean;
  error?: string;
  page?: WhiteboardPage;
}

/** Generic ack for whiteboard calls with no payload of their own
 *  (whiteboard-switch-page, whiteboard-add-pdf, set-whiteboard-drawing). */
export interface WhiteboardAck {
  ok: boolean;
  error?: string;
}

/** One page of the whole-board snapshot (get-whiteboard-board):
 *  the page plus every element on it, in page order. */
export interface WhiteboardBoardPage {
  id: string;
  name: string;
  elements: WhiteboardElement[];
}

/** Ack for get-whiteboard-board: the whole board, pages in order. */
export interface WhiteboardBoardAck {
  ok: boolean;
  error?: string;
  pages?: WhiteboardBoardPage[];
}

export interface RoleChangedIn {
  socketId: string;
  name: string;
  role: ClassroomRole;
}

export interface MeetingLockedIn {
  locked: boolean;
}

export interface RemovedIn {
  by: string;
}

export interface MeetingEndedIn {
  by: string;
}

/**
 * Why a peer waits: "host" when the meeting requires the host to
 * join first (auto-admitted when the owner joins), "admission" for
 * the ordinary waiting room. Mirror of the media-service
 * WaitingReason (waiting.ts).
 */
export type WaitingReason = "host" | "admission";

/**
 * Waiting room: one peer parked until a host/co-host admits them.
 * The server sends the pending list to moderators in the join ack
 * and on every "waiting-updated" broadcast. `reason` is optional
 * here so older payloads without it still typecheck — the server
 * always sends it now.
 */
export interface WaitingPeerInfo {
  socketId: string;
  name: string;
  avatarUrl?: string;
  userId?: string;
  requestedAt: number;
  reason?: WaitingReason;
}

/** Pending waiting-room peers, broadcast when someone joins/leaves waiting. */
export interface WaitingUpdatedIn {
  waiting: WaitingPeerInfo[];
}

/** Sent to a denied peer just before disconnect. */
export interface NotAdmittedIn {
  by: string;
}

/** Sent to waiting peers when the meeting ends before they are admitted. */
export interface WaitingClosedIn {
  reason: string;
}

/** Server mute-all notice: who muted, and how many were muted. */
export interface MuteAllIn {
  by: string;
  count: number;
}

/**
 * Server notice when a moderator mutes one participant: who did it,
 * who was muted, and how many audio producers were newly paused.
 * Broadcast only when at least one producer was newly paused.
 */
export interface ParticipantMutedIn {
  by: string;
  socketId: string;
  name: string;
  count: number;
}

/**
 * Server notice when a moderator disables one participant's camera:
 * who did it, whose camera was turned off, and how many camera
 * producers were newly paused. Broadcast only when at least one
 * producer was newly paused.
 */
export interface ParticipantVideoDisabledIn {
  by: string;
  socketId: string;
  name: string;
  count: number;
}

/**
 * peer-left now carries the leaver's name as well as their socketId,
 * so the room can announce who left. `name` stays optional so an
 * older payload without it still typechecks — the client falls back
 * to the stored peer name then.
 */
export interface PeerLeftIn {
  socketId: string;
  name?: string;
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
  /** server-assigned id (uuid) — the client keys dedup and delete on it */
  id: string;
  socketId: string;
  name: string;
  text: string;
  at: number;
  /** present when the message carries a shared file */
  file?: ChatFileAttachment;
}

/** Broadcast when a room chat message is deleted: every client drops
 *  the message with this id. Delete is sender- or moderator-only;
 *  the server enforces it and acks delete-chat-message with ok. */
export interface ChatMessageDeletedIn {
  id: string;
}

/** Private-message text limit, mirroring room chat (1-1000 chars). */
export const PRIVATE_MESSAGE_MAX_CHARS = 1000;

/**
 * A 1:1 direct message, relayed by the media-service to the recipient
 * and echoed to the sender as the same event. `toSocketId`/`toName`
 * name the other side of the thread: for the recipient they are the
 * recipient themself, for the sender echo they are the recipient — so
 * the reducer can key the thread from this payload alone.
 */
export interface PrivateMessageIn {
  socketId: string;
  name: string;
  text: string;
  at: number;
  toSocketId: string;
  toName: string;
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

/**
 * Polls (Live Classroom). Mirror of the media-service PollView: the
 * server sends the whole view on poll-created / poll-updated /
 * poll-closed, and the room's current polls in the join-room ack.
 * `counts` is the live tally per option; `voters` names the voters
 * per option, present only for non-anonymous polls — anonymous polls
 * carry counts only, never voter identities.
 */
export type PollStatus = "open" | "closed";

/** Poll time limit, minutes: 1-60 on create, blank means no limit. */
export const POLL_DURATION_MIN_MINUTES = 1;
export const POLL_DURATION_MAX_MINUTES = 60;

export interface PollView {
  id: string;
  question: string;
  options: string[];
  createdBy: { socketId: string; name: string };
  anonymous: boolean;
  status: PollStatus;
  counts: number[];
  totalVotes: number;
  voters?: string[][];
  createdAt: number;
  /** true when a voter may pick several options; a re-vote replaces
   *  the previous selection while the poll is open */
  allowMultiple: boolean;
  /** quiz poll: single-choice only, with one correct option */
  isQuiz: boolean;
  /** epoch ms when a timed poll ends; absent when the poll has no
   *  time limit — the countdown derives from this, so late joiners
   *  see the same remaining time */
  endsAt?: number;
  /** correct option index — present ONLY on a closed quiz poll (the
   *  reveal); never sent while the poll is open */
  correctOptionIndex?: number;
}

/** One poll as it arrives on poll-created, poll-updated, poll-closed. */
export interface PollIn {
  poll: PollView;
}

/** Ack for create-poll / vote-poll / close-poll. */
export interface PollAck {
  ok: boolean;
  error?: string;
  poll?: PollView;
}

/** Optional create-poll fields: allowMultiple, a time limit in
 *  seconds (10-3600), and quiz mode — correctOptionIndex is required
 *  iff isQuiz, and a quiz is single-choice only, never combined with
 *  allowMultiple. */
export interface PollCreateOptions {
  allowMultiple?: boolean;
  durationSeconds?: number;
  isQuiz?: boolean;
  correctOptionIndex?: number;
}

/**
 * Teacher-controlled participation: whether students may send
 * reactions and vote in polls. Both default true. Moderators are
 * never blocked by either flag — the server enforces that, the
 * client only greys out student controls.
 */
export interface ParticipationState {
  reactionsEnabled: boolean;
  pollVotingEnabled: boolean;
}

/** Broadcast when a moderator changes participation. */
export interface ParticipationChangedIn {
  reactionsEnabled: boolean;
  pollVotingEnabled: boolean;
}

/** Patch for set-participation (moderator only); omitted flags stay. */
export interface SetParticipationPatch {
  reactionsEnabled?: boolean;
  pollVotingEnabled?: boolean;
}

/** Ack for set-participation; participation carries the new flags
 *  when the server includes them (the broadcast follows anyway). */
export interface ParticipationAck {
  ok: boolean;
  error?: string;
  participation?: ParticipationState;
}

/** May create a poll: host, co-host or teacher. */
export function canCreatePollRole(role: ClassroomRole): boolean {
  return canModerateRole(role);
}

/**
 * Recording (Module 6). Mirror of the media-service recording
 * state: the server broadcasts recording-started / recording-stopped
 * to the room, and the join-room ack carries the current state so a
 * late joiner sees the REC badge. The finished recording is a
 * RecordingView, listed for download after the meeting ends (see
 * src/call/recordings.ts for the HTTP list/download helpers).
 */
export interface RecordingState {
  isRecording: boolean;
  startedAt: number | null;
  startedBy: string | null;
}

export type RecordingCloudStatus = "local-only" | "uploaded" | "unconfigured" | "failed";

export interface RecordingView {
  id: string;
  roomId: string;
  fileName: string;
  size: number;
  startedAt: number;
  endedAt: number;
  startedByName: string;
  cloudProvider: string;
  cloudStatus: RecordingCloudStatus;
  cloudLocation?: string;
  url: string;
}

export interface RecordingStartedIn {
  startedAt: number;
  startedBy: string;
  fileName: string;
}

export interface RecordingStoppedIn {
  recording: RecordingView;
}

/** Ack for start-recording / stop-recording. */
export interface RecordingAck {
  ok: boolean;
  error?: string;
  startedAt?: number;
  fileName?: string;
  recording?: RecordingView;
}

/** May start/stop recording: host only. */
export function canRecordRole(role: ClassroomRole): boolean {
  return role === "host";
}

/**
 * Attendance reports (Module 6). Mirror of the media-service report
 * (media-service/src/signaling/validation.ts) and the stored shape the
 * meetings-service serves at GET /api/meetings/:code/attendance —
 * except the stored shape carries ISO strings for startedAt/endedAt
 * and the meeting code as meetingCode. One attendee line per join
 * session: a peer who rejoins appears twice, with joinCount naming
 * how many sessions they had in total. `qualitySummary` is opaque,
 * passed through untouched by every layer.
 */
export interface AttendanceAttendee {
  name: string;
  userId?: string;
  joinedAt: number;
  leftAt: number;
  durationMs: number;
  joinCount?: number;
}

export interface AttendanceReport {
  meetingId: string | null;
  roomId: string;
  startedAt: number;
  endedAt: number;
  attendees: AttendanceAttendee[];
  qualitySummary?: unknown;
}

/** The stored report as the meetings-service returns it. */
export interface StoredAttendanceReport {
  meetingCode: string;
  roomId: string;
  startedAt: string;
  endedAt: string;
  attendees: AttendanceAttendee[];
  qualitySummary?: unknown;
  createdAt: string;
  updatedAt: string;
}

/**
 * Quality analytics (Module 6): mirror of the media-service types
 * (media-service/src/signaling/validation.ts). One sample is a single
 * 5s tick for one peer; the client averages its samples per peer and
 * sends the summary as `quality-report` on leave. The server merges
 * every sender's summary into the attendance report's opaque
 * `qualitySummary` field. Fields are optional because a tick may
 * measure only some of them (no video, no RTT for remote peers).
 */
export interface PeerQualitySample {
  socketId: string;
  name: string;
  /** live send (own) or receive (peer) bitrate, kbps */
  bitrateKbps?: number;
  /** packet loss, percent 0-100 */
  packetLossPct?: number;
  /** jitter, ms */
  jitterMs?: number;
  /** round-trip time, ms — own row only; consumers carry no RTT */
  rttMs?: number;
  at: number;
}

export interface QualityPeerAverage {
  socketId: string;
  name: string;
  avgBitrateKbps?: number;
  avgPacketLossPct?: number;
  avgJitterMs?: number;
  avgRttMs?: number;
  samples: number;
}

export interface QualitySummary {
  sampledAt: number;
  peers: QualityPeerAverage[];
}

/**
 * Breakout rooms (Module 6). Mirror of the media-service session:
 * each breakout is its own Room (own Router) with id mainId + ":b" +
 * number (e.g. "abc123:b1"). The host stays in the main room; moved
 * peers leave the main room like any leaver and re-join the breakout
 * room through the normal join path. The session roster — rooms with
 * member socketIds + names — is how the host sees where everyone is,
 * since the main peer list no longer holds moved peers. No time
 * limit: create-breakouts takes an optional durationMinutes (1-180),
 * and the session view carries endsAt (epoch ms, null when unlimited);
 * the host can re-arm or clear it later with set-breakout-duration
 * (1-180 re-arms, 0 clears). Room names are 1-40 chars (rename-breakout).
 * A session has 1-8 rooms.
 */
export const BREAKOUT_MIN_COUNT = 1;
export const BREAKOUT_MAX_COUNT = 8;

/** Room names are 1-40 chars (rename-breakout, server rule). */
export const BREAKOUT_NAME_MAX_LENGTH = 40;

/** Session time limit, minutes: 1-180 on create / set, 0 clears it. */
export const BREAKOUT_DURATION_MIN_MINUTES = 1;
export const BREAKOUT_DURATION_MAX_MINUTES = 180;

/** One member of a breakout room, as the host's roster shows them. */
export interface BreakoutMember {
  socketId: string;
  name: string;
}

/** One breakout room in a session. */
export interface BreakoutRoomView {
  index: number;
  name: string;
  roomId: string;
  members: BreakoutMember[];
}

/**
 * The client-facing view of a breakout session: one entry per room,
 * plus the time limit's end (epoch ms) — null when the session has
 * no time limit. The host can change it while the session runs.
 */
export interface BreakoutSession {
  rooms: BreakoutRoomView[];
  endsAt: number | null;
}

/** A session was created (to the main room). */
export interface BreakoutCreatedIn {
  session: BreakoutSession;
}

/** The session roster changed — a move, or a member leaving for real. */
export interface BreakoutUpdatedIn {
  session: BreakoutSession;
}

/**
 * To one peer: leave the current room and re-join roomId through the
 * normal join path. The session copy rides along so a peer inside a
 * breakout — cut off from main-room broadcasts — keeps a roster.
 * breakoutIndex is null when the target is back in the main room
 * (move-to-main); visit is true when the host is visiting a breakout
 * (visit-breakout) rather than being assigned to it.
 */
export interface BreakoutMovedIn {
  roomId: string;
  breakoutIndex: number | null;
  breakoutName?: string;
  session: BreakoutSession;
  visit?: boolean;
}

/** Why a breakout session ended: the time limit ran out, or the host
 * recalled / closed the rooms. */
export type BreakoutRecalledReason = "time-up" | "host";

/**
 * Everyone returns to the main room; the session is over. reason is
 * "time-up" when the session's time limit expired, "host" when the
 * host recalled or closed the rooms; absent on older payloads.
 */
export interface BreakoutRecalledIn {
  mainRoomId: string;
  reason?: BreakoutRecalledReason;
}

/** The host's message to all breakouts — rendered as a chat message. */
export interface BreakoutBroadcastIn {
  socketId: string;
  name: string;
  text: string;
  at: number;
}

/** Ack for create-breakouts / move-to-breakout. */
export interface BreakoutAck {
  ok: boolean;
  error?: string;
  session?: BreakoutSession;
}

/** May create, move, broadcast and recall breakouts: host only. */
export function canManageBreakouts(role: ClassroomRole): boolean {
  return canManageRoles(role);
}
