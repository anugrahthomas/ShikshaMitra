import { usesPresenterStage, WEBINAR_PEER_LIMIT, WEBINAR_PRESENTER_LIMIT, type ClassroomFormat } from "./classroomFormats.js";
import { randomUUID } from "node:crypto";
import type { Server as SocketServer, Socket } from "socket.io";
import type { types as ms } from "mediasoup";
import { WorkerManager } from "../mediasoup/worker.js";
import { Room, type BreakoutSessionView, type PollView } from "../mediasoup/room.js";
import { meetingJoinAllowed, verifyAccessToken } from "../auth.js";
import {
  breakoutEndsAt,
  breakoutRoomId,
  buildBreakoutAssignment,
  buildWhiteboardElement,
  canAdmitAllWaiting,
  canCreatePoll,
  canDeleteChatMessage,
  canRemoveParticipant,
  canManageRoles,
  canModerate,
  canSendReaction,
  canStartRecording,
  checkModeratorTarget,
  cleanBreakoutBroadcastText,
  cleanBreakoutRoomName,
  cleanPrivateMessageText,
  classifyMoveToMainTarget,
  defaultWhiteboardPageName,
  filterErasableElements,
  isAllowedReaction,
  isBoardFileUrl,
  isClassroomRole,
  isDuplicateJoin,
  isSupportedSubtitlePair,
  isSameBreakoutIdentity,
  isValidBreakoutCount,
  isValidBreakoutDuration,
  isValidBreakoutIndex,
  isValidChatMessageId,
  isValidPollDurationSeconds,
  isValidPollId,
  isValidPollOptionIndex,
  isValidPollOptionIndices,
  isValidPollQuestion,
  isValidPrivateMessageTarget,
  isValidSocketId,
  isValidAudioChunk,
  isValidBooleanFlag,
  isValidHandRaise,
  isValidWhiteboardErasePoints,
  isValidWhiteboardPageId,
  isValidWhiteboardPdfPageCount,
  isValidWhiteboardStrokeInput,
  isValidWhiteboardTool,
  isWhiteboardDrawingAllowed,
  parseWhiteboardElementInput,
  participationPatchError,
  sanitizeWhiteboardPageName,
  quizPollError,
  resolveMeetingId,
  resolveWaitingReason,
  sanitizeBreakoutAssignments,
  sanitizePollOptions,
  sanitizeQualityReport,
  type ChatMessage,
  type ClassroomRole,
  type WhiteboardElement,
  type WhiteboardPoint,
  type WhiteboardStroke,
} from "./validation.js";
import { isUserIdWaiting, waitingWithReason, type WaitingReason } from "./waiting.js";
import { roomWantsTranslatedAudio, synthesizeSpeech, transcribeChunk } from "./subtitles.js";
import { cleanupRoomBoardFiles } from "./boardFiles.js";
import { cleanupRoomFiles, removeChatFile } from "./chatFiles.js";
import { recordingViewOf, registerRecording } from "./recordings.js";
import { postAttendanceToMeetings, storeAttendanceSnapshot } from "./attendance.js";
import { logger } from "../logger.js";
import { config } from "../config.js";

type Ack = (response: Record<string, unknown>) => void;

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

interface MeetingDetail {
  ownerId: string;
  status: string;
  startAt: string;
  type: string;
  format: ClassroomFormat;
  /** true when the meeting has a password: join-room then demands a
   *  valid join token (see meetingJoinAllowed in auth.ts) */
  hasPassword: boolean;
  /** joiners wait until the owner joins; true when the field is
   *  absent (meetings created before the flag existed) */
  requireHostFirst: boolean;
  /** one session per signed-in account; true when the field is
   *  absent (meetings created before the flag existed) */
  preventDuplicates: boolean;
}

/**
 * Look a scheduled meeting up at the meetings-service (public detail).
 * Null only when the code is not a meeting (404) — that join falls back
 * to the ad-hoc rules (first joiner is host). A network error, timeout,
 * 5xx, or malformed response throws: the meetings-service is
 * unavailable, and the join must be refused rather than silently
 * falling back to ad-hoc rules (a cancelled meeting or a non-owner
 * host would slip through).
 */
async function fetchMeeting(code: string): Promise<MeetingDetail | null> {
  let res: Response;
  try {
    res = await fetch(
      `${config.meetingsServiceUrl}/api/meetings/${encodeURIComponent(code)}`,
      { signal: AbortSignal.timeout(5000) },
    );
  } catch {
    throw new Error("meetings-service unavailable");
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("meetings-service unavailable");
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new Error("meetings-service unavailable");
  }
  const meeting = (body as { meeting?: { ownerId?: unknown; status?: unknown; startAt?: unknown; type?: unknown; format?: unknown; hasPassword?: unknown; requireHostFirst?: unknown; preventDuplicates?: unknown } }).meeting;
  if (
    !meeting ||
    typeof meeting.ownerId !== "string" ||
    typeof meeting.status !== "string" ||
    typeof meeting.startAt !== "string" ||
    typeof meeting.type !== "string" ||
    typeof meeting.hasPassword !== "boolean"
  ) {
    throw new Error("meetings-service unavailable");
  }
  return {
    ownerId: meeting.ownerId,
    status: meeting.status,
    startAt: meeting.startAt,
    type: meeting.type,
    format: meeting.format === "audio-only" || meeting.format === "webinar" || meeting.format === "large-classroom" ? meeting.format : "interactive",
    hasPassword: meeting.hasPassword,
    // Old meetings-service rows predate the flag: a missing or
    // non-boolean value reads as true (scheduled default).
    requireHostFirst: typeof meeting.requireHostFirst === "boolean" ? meeting.requireHostFirst : true,
    // Old meetings-service rows predate the flag: a missing or
    // non-boolean value reads as true (scheduled default).
    preventDuplicates: typeof meeting.preventDuplicates === "boolean" ? meeting.preventDuplicates : true,
  };
}

/**
 * Socket.io signaling protocol.
 *
 * Client → server (all acked with { ok, ... } | { ok: false, error }):
 *   join-room        { roomId, name?, avatarUrl?, token?, role?, meetingId?, joinToken? } → { routerRtpCapabilities, producers[], peers[], role, whiteboardPages[], whiteboardCurrentPageId, whiteboardElements[], whiteboardDrawingEnabled }
 *     (token: auth-service JWT access token — verified when present,
 *      rejected when invalid; guests join without one. The token's
 *      role claim decides teacher/student; a client-supplied role is
 *      ignored unless it matches the token role, and guests are
 *      always students. The first peer in a room becomes 'host';
 *      host and co-host are assigned, never requested. Waiting room:
 *      a scheduled meeting (meeting found) waits by default, and a
 *      locked ad-hoc room waits instead of rejecting the join — the
 *      joiner gets { ok: true, waiting: true, waitingReason, role }
 *      and stays parked until a moderator admits them (see
 *      admit-waiting) or denies them (deny-waiting). The first peer
 *      in a room and the meeting owner never wait for admission.
 *      Host-first: when the meeting requires the host to join first
 *      (meeting.requireHostFirst, default true for scheduled
 *      meetings) and the owner is not in the room yet, a non-owner
 *      waits with waitingReason "host" — even as the first peer —
 *      and is auto-admitted when the owner joins. A waiting peer
 *      may not call any other room handler until admitted
 *      ("not admitted yet").)
 *     (meetingId: when joining a scheduled meeting, the meeting code —
 *      it must equal roomId, since the code IS the room id. When no
 *      meetingId is given but roomId itself looks like a meeting code
 *      (10 chars, meeting alphabet), the same lookup runs — a
 *      direct-URL join to /room/<code> is a meeting join. The
 *      meetings-service is asked for the meeting: a cancelled meeting
 *      refuses the join, a scheduled one requires sign-in, a
 *      scheduled meeting that has not started yet refuses the join, a
 *      password meeting refuses the join without a valid joinToken
 *      (issued by verify-password on a correct password), and the
 *      meeting owner is host even if someone else joined first (the
 *      current host is demoted to their account role). An unknown code
 *      falls back to the ad-hoc rules; when the meetings-service
 *      itself is unreachable the join is refused with
 *      "meetings-service unavailable".)
 *     (each producer: { producerId, socketId, kind, name, source?, paused, avatarUrl? })
 *     (each peer: { socketId, name, avatarUrl?, role, handRaised })
 *   create-transport { direction: 'send'|'recv' } → { id, iceParameters, iceCandidates, dtlsParameters }
 *   connect-transport{ transportId, dtlsParameters }
 *   produce          { transportId, kind, rtpParameters } → { producerId }
 *   consume          { transportId, producerId, rtpCapabilities } → { id, kind, rtpParameters }
 *   resume-consumer  { consumerId }
 *   pause-producer   { producerId }   (mute)
 *   resume-producer  { producerId }   (unmute)
 *   chat-message     { text }         (broadcast to room)
 *   private-message  { toSocketId, text } (1:1 DM; relayed only when both
 *     sockets are peers of the same room, echoed to the sender too.
 *     toSocketId/toName ride on the relayed event so each side can
 *     key the thread. No persistence; messages live only for the call.)
 *   (chat files go over HTTP instead — POST /chat-files with the file +
 *    roomId + socketId; the service broadcasts the same `chat-message`
 *    event with a `file` attachment. See signaling/chatFiles.ts.)
 *   reaction         { emoji }        (broadcast to room; emoji must be one of the 10 in REACTION_EMOJIS)
 *   hand-raise       { raised }       (broadcast to room; raised must be a boolean)
 *   quality-report   { sampledAt, peers[] } (any admitted peer, on leave;
 *     its averaged 5s stats view — stored per sender, merged at room
 *     close into the attendance report's `qualitySummary` field)
 *   set-role         { socketId, role } (host only; role is co-host, teacher or student — host is never set, it is inherited when the host leaves)
 *   mute-all         {}               (host, co-host or teacher; pauses every other audio producer)
 *   lower-hand       { socketId }     (host, co-host or teacher; lowers one participant's raised hand — no rank check, like mute-all; the room hears hand-raise with raised false)
 *   mute-participant { socketId }     (host, co-host or teacher; pauses the target's unpaused audio producers — one-shot, no rank check; the room hears participant-muted when anything was paused)
 *   disable-participant-video { socketId } (host, co-host or teacher; pauses the target's unpaused camera video producers only, never screen share — one-shot, no rank check; the room hears participant-video-disabled when anything was paused)
 *   remove-participant { socketId }   (host, co-host or teacher; the target is told, then disconnected)
 *   set-lock         { locked }       (host, co-host or teacher; locked rooms send new joiners to the waiting room)
 *   end-meeting      {}               (host only; everyone is told, then disconnected)
 *   admit-waiting    { socketId }     (host, co-host or teacher; completes the normal join for that waiting peer)
 *   deny-waiting     { socketId }     (host, co-host or teacher; the peer is told, then disconnected)
 *   admit-all-waiting {}              (host or co-host only; admits every waiting peer through the same join completion as admit-waiting) → { admitted }
 *     (an empty waiting room acks { ok: true, admitted: 0 }, not an error)
 *   create-breakouts { count, assignments?, durationMinutes? } → { session }
 *     (host only; 1-8 rooms. assignments is an optional map of socketId ->
 *     breakout index; when omitted, all current peers except the host are
 *     auto-split evenly (sizes differ by at most 1). The host always stays
 *     in the main room. Each assigned peer gets a breakout-moved event
 *     telling it to leave and re-join the breakout room id; the main room
 *     gets breakout-created with the session. A session already active is
 *     rejected — recall first. durationMinutes is an optional 1-180
 *     minute limit (absent = no limit); the session view carries endsAt,
 *     and the server recalls everyone with reason "time-up" on expiry.)
 *   move-to-breakout { socketId, breakoutIndex } (host only; moves one
 *     peer between breakout rooms, or from the main room into one —
 *     the target gets breakout-moved, the main room gets
 *     breakout-updated. The host is never moved this way.)
 *   move-to-main { socketId } (host only; moves one peer from a breakout
 *     room back to the main room — the target gets breakout-moved with
 *     breakoutIndex null, the main room gets breakout-updated. The
 *     visiting host calls this for themself to return from a visit.)
 *   rename-breakout { breakoutIndex, name } (host only; renames one room,
 *     1-40 chars; the main room and every breakout room get
 *     breakout-updated with the session)
 *   set-breakout-duration { minutes } (host only; minutes 1-180 re-arms
 *     the session timer, 0 clears the limit; the main room and every
 *     breakout room get breakout-updated with the session)
 *   close-breakouts {} (host only; recalls everyone like recall-breakouts
 *     and then immediately closes the breakout Room instances)
 *   visit-breakout { breakoutIndex } (host only; the host drops into one
 *     breakout room temporarily — their main-room peer record is parked,
 *     not removed, so no second host is promoted and the main room does
 *     not close — and returns with their own move-to-main. The host gets
 *     breakout-moved with visit true; in the breakout room they are a
 *     visitor, never its host.)
 *   broadcast-breakouts { text }    (host only; 1-1000 chars, delivered
 *     as breakout-broadcast into every breakout room)
 *   recall-breakouts  {}             (host only; every breakout peer gets
 *     breakout-recalled with reason "host" and returns to the main room;
 *     the session ends; breakout rooms close naturally as they empty)
 *   (each breakout is its own Room (own Router) with id mainId + ":b" +
 *    number, e.g. "abc123:b1"; a moved peer leaves the main room like
 *    any leaver and re-joins the breakout room through the normal
 *    join-room path. The session roster on the main Room — rooms with
 *    member socketIds + names — is how the host sees where everyone
 *    is, since the main peer list no longer holds moved peers.)
 *   create-poll      { question, options, anonymous? } → { poll } (host, co-host or teacher;
 *     question 1-200 chars, 2-5 options of 1-100 chars each)
 *   vote-poll        { pollId, optionIndex } → { poll } (any peer, exactly once)
 *   close-poll       { pollId } → { poll } (the creator, or host/co-host/teacher)
 *   translated-voice { on }           (listener wants translated audio clips)
 *   audio-chunk      { audio: Buffer, source, target } (live subtitle chunk; forwarded to the AI service; one per room at a time, "busy" while one is in flight)
 *   Whiteboard (pages + elements; every mutating handler re-checks
 *     role, page and ownership server-side, never trusting the client):
 *   whiteboard-element { pageId, element } (any admitted peer, while
 *     drawing is enabled for students; element is the type payload
 *     WITHOUT id/by/at — the server assigns those. Types: stroke
 *     (points, color, width, tool pen|marker), shape (rect|ellipse,
 *     x, y, w, h, color, width; negative w/h are normalised on
 *     commit), line / arrow (x1, y1, x2, y2, color, width), text
 *     (x, y, text 1-500 chars, color, size 10-96), sticky (x, y, text
 *     1-200 chars, one of the four sticky colours), image (x, y, w, h,
 *     url — a board-file url only, name?). Each page holds at most
 *     500 elements, oldest dropped. Broadcasts whiteboard-element.)
 *     → { id }
 *   whiteboard-stroke { points, color, width, tool? } (the old stroke
 *     path, kept as a thin wrapper: it creates a stroke element on the
 *     current page — tool pen unless the client passes marker — and
 *     broadcasts both whiteboard-element and the legacy
 *     whiteboard-stroke event, so old clients keep working. Points
 *     are normalised 0-1; colour is one of the six allowlisted hex
 *     values; width is 1-20.) → { id }
 *   whiteboard-erase { pageId, points } (any admitted peer, while
 *     drawing is enabled for students; 1-500 eraser points in 0-1.
 *     An element is hit when any eraser point comes within 0.02 of
 *     it — strokes/lines/arrows by distance to their segments,
 *     shapes/text/stickies/images by their bounding box expanded by
 *     that threshold, a pdf background by the whole page. Whole
 *     elements are removed, never partial paths. A student erases
 *     only their own elements; a moderator may erase anyone's.)
 *     → { removedIds }
 *   whiteboard-undo {} / whiteboard-redo {} (own actions only: undo
 *     pops the caller's most recent element that still exists on its
 *     page — entries for elements already erased or cleared are
 *     skipped — and broadcasts its removal; redo restores it at the
 *     same position and broadcasts whiteboard-element. Undo of a
 *     clear is out of scope. After a leave/rejoin the peer has a new
 *     socket id, so old elements are not undoable.)
 *     → { elementId } or { ok: false, error: "nothing to undo" }
 *   whiteboard-clear {}               (host, co-host or teacher; clears
 *     the CURRENT page only and broadcasts whiteboard-cleared)
 *   whiteboard-add-page { name? }     (host, co-host or teacher; name
 *     trimmed 1-40 chars, default Page N; broadcasts
 *     whiteboard-page-added, then switches the room to the new
 *     page via whiteboard-page-changed.)
 *   delete-whiteboard-page { pageId } (host, co-host or teacher;
 *     the last remaining page cannot be deleted; deleting the
 *     current page moves everyone to the first remaining page.
 *     Broadcasts whiteboard-pages-set with the remaining pages
 *     and whiteboard-page-changed with the new current page.)
 *     → { pageId, currentPageId }
 *   get-whiteboard-board {}           (any admitted peer; read-only
 *     full-board snapshot for all-pages export, the same data the
 *     join ack gives per page, in page order. No broadcast.)
 *     → { pages: [{ id, name, elements }] }
 *   whiteboard-switch-page { pageId } (host, co-host or teacher;
 *     everyone follows the new current page; broadcasts
 *     whiteboard-page-changed with the full element list)
 *   whiteboard-add-pdf { url, pageCount } (host, co-host or teacher;
 *     url must be a board-file url, pageCount 1-50. Creates one board
 *     page per PDF page, each with a single pdf-background element,
 *     broadcasts whiteboard-pages-set with the full page list and
 *     switches to the first new page via whiteboard-page-changed.)
 *   set-whiteboard-drawing { enabled } (host, co-host or teacher;
 *     boolean patch, same pattern as set-participation. When drawing
 *     is off, students are rejected with "drawing is disabled" on
 *     whiteboard-element, whiteboard-stroke, whiteboard-erase and
 *     image-element creation; moderators are never blocked; existing
 *     elements stand. Broadcasts whiteboard-drawing-changed.)
 *   (board files go over HTTP instead — POST /board-files with the
 *    file + roomId + socketId; the service answers 201 with the file
 *    record and broadcasts nothing. See signaling/boardFiles.ts.)
 *   start-recording  {}               (host only; one mixed mp4 per
 *     session — PlainTransport per live producer + ffmpeg. Acks
 *     { startedAt, fileName }; "already recording" on a second start,
 *     "recording unavailable: ffmpeg is not installed" when ffmpeg
 *     is missing, "no media to record yet" with no live producers)
 *   stop-recording   {}               (host only; finalizes the file
 *     and registers it for download. Acks { recording } — the
 *     RecordingView, also broadcast as recording-stopped)
 *   (recordings download over HTTP instead — GET /recordings/:roomId
 *    lists, GET /recordings/:roomId/:id downloads. See
 *    signaling/recordings.ts. The join-room ack carries `recording`
 *    { isRecording, startedAt, startedBy } for late joiners.)
 *   leave-room       {}
 *
 * Server → client:
 *   peer-joined      { socketId, name, avatarUrl?, role }
 *   peer-left        { socketId, name }
 *   role-changed     { socketId, name, role }
 *   meeting-locked   { locked }
 *   mute-all         { by, count }  (notice; the mutes themselves arrive as producer-paused)
 *   participant-muted { by, socketId, name, count } (notice; a moderator muted one participant — one-shot, the target unmutes with resume-producer; the mutes themselves arrive as producer-paused)
 *   participant-video-disabled { by, socketId, name, count } (notice; a moderator disabled one participant's camera — one-shot, screen share untouched; the pauses themselves arrive as producer-paused)
 *   removed          { by }         (sent to the removed peer just before disconnect)
 *   meeting-ended    { by }         (sent to the room just before everyone is disconnected)
 *   recording-started { startedAt, startedBy, fileName } (host started
 *     recording; everyone shows the REC badge)
 *   recording-stopped { recording }  (host stopped recording; the
 *     RecordingView is now listed for download)
 *   waiting-updated  { waiting[] }  (pending waiting-room peers: { socketId, name, avatarUrl?, userId?, requestedAt, reason }; sent to the room when someone joins/leaves waiting; also in the join ack for moderators)
 *   admitted         { routerRtpCapabilities, producers[], peers[], role, whiteboardPages[], whiteboardCurrentPageId, whiteboardElements[], whiteboardDrawingEnabled, polls[] } (to an admitted peer: completes their join)
 *   not-admitted     { by }         (sent to a denied peer just before disconnect)
 *   waiting-closed   { reason }     (sent to waiting peers when the meeting ends before they are admitted)
 *   new-producer     { producerId, socketId, kind, name, source?, avatarUrl? }
 *   producer-closed  { producerId }
 *   producer-paused  { producerId } / producer-resumed { producerId }
 *   consumer-closed  { consumerId, producerId }
 *   active-speaker   { producerId | null }
 *   chat-message     { socketId, name, text, at, file? } — file is
 *     { id, name, size, mime, url } when the message carries a file
 *   private-message  { socketId, name, text, at, toSocketId, toName }
 *     (to the recipient, and echoed to the sender)
 *   reaction         { socketId, name, emoji, at }
 *   hand-raise       { socketId, name, raised, at }
 *   subtitle         { id, socketId, name, original, translated, language, segments, source, target, at }
 *   subtitle-audio   { id, socketId, name, audio, at }
 *   whiteboard-element { element } (a new element: { id, pageId, type, by { socketId, name }, at } plus the type payload)
 *   whiteboard-stroke { id, points, color, width, by { socketId, name }, at } (legacy shape, sent alongside whiteboard-element for the old stroke path only)
 *   whiteboard-elements-removed { pageId, ids } (erase / undo removed whole elements)
 *   whiteboard-cleared { pageId, by, at } (the current page was cleared)
 *   whiteboard-page-added { page } (a page was added: { id, name })
 *   whiteboard-page-changed { pageId, elements } (everyone follows the new current page)
 *   whiteboard-pages-set { pages } (a PDF import or a page delete replaced the page list: [{ id, name, elements }])
 *   whiteboard-drawing-changed { enabled } (drawing was switched on or off)
 *   poll-created     { poll }         (a poll was created; poll is the full PollView)
 *   poll-updated     { poll }         (live tallies after a vote)
 *   poll-closed      { poll }         (final tallies; the poll stays visible)
 *   breakout-created { session }      (a breakout session started; to the main room)
 *   breakout-updated { session }      (the session roster changed — a move, or a
 *     member leaving for real; to the main room)
 *   breakout-moved   { roomId, breakoutIndex, breakoutName?, session, visit? }
 *     (to one peer: leave the current room and re-join roomId through
 *     the normal join path. The client keeps this session copy — peers
 *     inside a breakout get no main-room broadcasts. breakoutIndex is
 *     null for a return to the main room (move-to-main, no breakoutName);
 *     visit is true when the host is dropping into a breakout room
 *     temporarily — the client shows a return control.)
 *   breakout-recalled { mainRoomId, reason }  (to the main room and every
 *     breakout room: return to the main room; the session is over.
 *     reason is "host" for a manual recall / close, "time-up" when the
 *     session duration expired.)
 *   breakout-broadcast { socketId, name, text, at } (the host's message to
 *     all breakouts; clients render it as a chat message)
 *   (the join-room ack also carries `breakoutSession` when a session is
 *    active, so a late joiner to the main room sees the roster.)
 *   (join-room ack also carries polls: the room's current polls,
 *    open and closed, so a new joiner sees them without a re-broadcast.
 *    A PollView is { id, question, options, createdBy { socketId, name },
 *    anonymous, allowMultiple, status, counts, totalVotes, voters?,
 *    endsAt?, correctOptionIndex?, createdAt } — voters is per-option
 *    voter names, present only for non-anonymous polls; endsAt is the
 *    auto-close time of a timed poll; correctOptionIndex appears only
 *    on a closed quiz poll. The join ack also carries participation:
 *    { reactionsEnabled, pollVotingEnabled }.)
 *   (a new joiner gets the board state in the join-room ack as
 *    `whiteboardPages`, `whiteboardCurrentPageId`, `whiteboardElements`
 *    (current page only) and `whiteboardDrawingEnabled`, so no separate
 *    whiteboard-state event is needed.)
 */

// Reaction / hand-raise validation lives in ./validation.ts (unit-tested).
export function attachSignaling(io: SocketServer, workers: WorkerManager): Map<string, Room> {
  const rooms = new Map<string, Room>();
  // Rooms with a subtitle transcription in flight right now — the
  // one-speaker-at-a-time rule (Milestone 3, pulled into Milestone 2).
  const transcribingRooms = new Set<string>();
  // Sockets that want translated-audio clips (Milestone 4). Synthesis
  // runs only when at least one peer in the room has it on.
  const translatedVoiceWants = new Map<string, boolean>();

  // Room creations in flight: two simultaneous first joins must await
  // the same Room instead of each creating (and leaking) one.
  const roomCreations = new Map<string, Promise<Room>>();

  async function getOrCreateRoom(roomId: string): Promise<Room> {
    const existing = rooms.get(roomId);
    if (existing) return existing;
    const inFlight = roomCreations.get(roomId);
    if (inFlight) return inFlight;
    const creating = Room.create(roomId, workers.next(), io).then((room) => {
      rooms.set(roomId, room);
      logger.info(`room created: ${roomId}`);
      return room;
    });
    roomCreations.set(roomId, creating);
    try {
      return await creating;
    } finally {
      roomCreations.delete(roomId);
    }
  }

  function roomOf(socket: Socket): Room | undefined {
    const roomId = socket.data.roomId as string | undefined;
    return roomId ? rooms.get(roomId) : undefined;
  }

  // Stop a running recording and register it (local file + cloud
  // upload step) before the room closes. Best-effort: a failure
  // here must never block the room closing.
  async function finalizeRoomRecording(room: Room): Promise<void> {
    try {
      const finalized = await room.stopRecording();
      if (finalized) await registerRecording(finalized);
    } catch (err) {
      logger.error("finalize recording failed:", errMessage(err));
    }
  }

  async function leaveRoom(socket: Socket): Promise<void> {
    translatedVoiceWants.delete(socket.id);
    const room = roomOf(socket);
    if (!room) return;
    const roomId = room.id;
    // A waiting peer was never added as a peer and never joined the
    // socket.io room: just drop them from the waiting list and tell
    // the moderators. No peer-left, and the room does not close —
    // except when it is now fully empty: host-first parking can
    // create a room with no peers at all (the first joiner waits
    // for the host), so the last waiter leaving must close it, or
    // the Router would linger with nobody in it.
    if (room.isWaiting(socket.id)) {
      room.removeWaiting(socket.id);
      socket.data.roomId = undefined;
      io.to(roomId).emit("waiting-updated", { waiting: room.getWaitingList() });
      if (room.peerCount === 0 && room.getWaitingList().length === 0) {
        room.close();
        rooms.delete(roomId);
        void cleanupRoomFiles(roomId);
        void cleanupRoomBoardFiles(roomId);
        logger.info(`room closed (empty, waiting only): ${roomId}`);
      }
      return;
    }
    // Resolve the name before the peer is removed, so the room hears
    // who left, not just a socket id.
    const leaverName =
      room.getPeerList().find((p) => p.socketId === socket.id)?.name ?? "Guest";
    // A host visit: this socket is the visiting host leaving the MAIN
    // room for a breakout room (the visit marker was set by
    // visit-breakout just before the client was told to move). The
    // peer record is PARKED, not removed: no removePeer, so no
    // promotion runs and the room never closes while the host is
    // away — even when the host was alone in the main room. The
    // visit marker stays until the host comes back (adoption in
    // join-room), is recalled, or the transit timer fires.
    const visiting = room.getVisitingHost();
    if (visiting && visiting.socketId === socket.id) {
      room.parkPeer(socket.id);
      socket.leave(roomId);
      socket.data.roomId = undefined;
      io.to(roomId).emit("peer-left", { socketId: socket.id, name: leaverName });
      return;
    }
    const remaining = room.removePeer(socket.id);
    socket.leave(roomId);
    socket.data.roomId = undefined;
    io.to(roomId).emit("peer-left", { socketId: socket.id, name: leaverName });
    // Breakout roster cleanup: a peer leaving a breakout room for real
    // drops out of the main room's session roster (and the main room
    // hears breakout-updated). But a peer mid-move — the host already
    // reassigned them, so their session membership points at a
    // DIFFERENT breakout than the one they just left — is kept: they
    // are about to join the new breakout room.
    const parentRoomId = room.getParentRoomId();
    if (parentRoomId) {
      const mainRoom = rooms.get(parentRoomId);
      const session = mainRoom?.getBreakoutSession();
      const memberIndex = mainRoom?.getBreakoutIndex(socket.id) ?? null;
      if (mainRoom && session && memberIndex !== null) {
        const memberRoomId = session.rooms[memberIndex]?.roomId;
        if (memberRoomId === roomId) {
          mainRoom.removeBreakoutMember(socket.id);
          io.to(parentRoomId).emit("breakout-updated", {
            session: mainRoom.getBreakoutSession(),
          });
        }
      }
      // Host disconnected while visiting: the socket leaving this
      // breakout room is the visiting host's (the marker was relinked
      // to it when they arrived). Clean the parked record in the main
      // room — promotion runs normally now, and if the main room is
      // left empty it closes like any last-peer leave.
      const visitingHost = mainRoom?.getVisitingHost() ?? null;
      if (mainRoom && visitingHost && visitingHost.socketId === socket.id) {
        await cleanupParkedHost(mainRoom);
      }
    }
    if (remaining === 0) {
      await closeEmptyRoom(room);
    }
  }

  // Close a room that just emptied: attendance + recording are
  // finalized first, then the room and any breakout rooms of it are
  // closed and their files cleaned. Shared by leaveRoom (last peer
  // out) and cleanupParkedHost (the visiting host was the last peer
  // left, and they are gone for good).
  async function closeEmptyRoom(room: Room): Promise<void> {
    const roomId = room.id;
    // The room is over: anyone still waiting must not be left
    // parked on a dead room — tell them, then disconnect them.
    const waiting = room.getWaitingList();
    // Attendance: build the report BEFORE close() (close clears the
    // peers, the rows survive it, but the report belongs to the
    // closing moment). Keep a short-lived snapshot for the call
    // screen download, and persist scheduled meetings to the
    // meetings-service — fire-and-forget, so a slow or down
    // meetings-service never blocks the room closing.
    // Quality: merge every peer's quality-report first, so the
    // report carries the end-of-meeting summary as its opaque
    // qualitySummary field. No-op when nobody reported.
    room.finalizeQualitySummary();
    const report = room.buildAttendanceReport();
    storeAttendanceSnapshot(report);
    void postAttendanceToMeetings(report);
    // Recording: finalize BEFORE close() — close() kills a running
    // ffmpeg synchronously and the file would never be registered.
    await finalizeRoomRecording(room);
    // Capture the breakout room ids BEFORE close(): close() clears
    // the session (see room.ts).
    const breakoutRoomIds = room.getBreakoutRoomIds();
    room.close();
    rooms.delete(roomId);
    // Last peer out: the call is over, delete the room's shared files.
    void cleanupRoomFiles(roomId);
    void cleanupRoomBoardFiles(roomId);
    // A main room closing with a breakout session active must not
    // orphan the breakouts: their peers have no main room to return
    // to, so end their meeting too (same notice + disconnect as
    // end-meeting), then close their rooms and clean their files.
    for (const breakoutRoomId of breakoutRoomIds) {
      const breakoutRoom = rooms.get(breakoutRoomId);
      if (!breakoutRoom) continue;
      const ids = breakoutRoom.getPeerList().map((p) => p.socketId);
      io.to(breakoutRoomId).emit("meeting-ended", { by: "host" });
      breakoutRoom.close();
      rooms.delete(breakoutRoomId);
      void cleanupRoomFiles(breakoutRoomId);
      void cleanupRoomBoardFiles(breakoutRoomId);
      setTimeout(() => {
        for (const id of ids) io.sockets.sockets.get(id)?.disconnect(true);
      }, 100);
    }
    logger.info("room closed (empty): " + roomId);
    for (const w of waiting) {
      io.to(w.socketId).emit("waiting-closed", { reason: "meeting ended" });
      setTimeout(() => io.sockets.sockets.get(w.socketId)?.disconnect(true), 100);
    }
  }

  // How long a parked visiting host has to arrive in the breakout
  // room, or to come back to the main room after a recall, before
  // they are treated as disconnected mid-visit. A leave + re-join
  // normally takes a second or two; 30s leaves room for a slow one.
  const VISIT_TRANSIT_TIMEOUT_MS = 30000;

  // Arm (or re-arm) the transit timer for the parked host of
  // `mainRoom`. The timer handle lives on the room so it is cleared
  // with the room.
  function armVisitExpiry(mainRoom: Room): void {
    mainRoom.clearVisitExpiry();
    mainRoom.setVisitExpiry(
      setTimeout(() => {
        void cleanupParkedHost(mainRoom);
      }, VISIT_TRANSIT_TIMEOUT_MS),
    );
  }

  // The visiting host is gone for good — disconnected while visiting,
  // or the transit timer fired. Clear the marker and the parked
  // record; promotion runs normally via removePeer, and if the main
  // room is left empty it closes like any last-peer leave.
  async function cleanupParkedHost(mainRoom: Room): Promise<void> {
    mainRoom.clearVisitingHost();
    mainRoom.clearVisitExpiry();
    const parked = mainRoom.getParkedPeer();
    if (!parked) return;
    // The roster entry from visit-breakout goes too (a no-op when
    // the host arrived and the roster was already cleaned on their
    // leave from the breakout room).
    mainRoom.removeBreakoutMember(parked.socketId);
    mainRoom.removePeer(parked.socketId);
    if (mainRoom.peerCount === 0) {
      await closeEmptyRoom(mainRoom);
    } else if (mainRoom.getBreakoutSession()) {
      io.to(mainRoom.id).emit("breakout-updated", {
        session: mainRoom.getBreakoutSession(),
      });
    }
  }

  // Shared recall core for recall-breakouts, close-breakouts and the
  // duration timer: end the session (the duration timer goes with
  // it) and tell everyone in the main room and every breakout room
  // to return, with the reason the session ended. Breakout Room
  // instances are NOT closed here — they close naturally as their
  // peers leave (close-breakouts tears them down immediately
  // afterwards). A visiting host is in transit back: the parked
  // record stays (adoption on rejoin restores them as host), the
  // marker goes, and the transit timer is re-armed so a host who
  // never comes back does not leave a ghost parked peer behind.
  function recallBreakoutsToMain(mainRoom: Room, reason: "host" | "time-up"): void {
    const breakoutRoomIds = mainRoom.getBreakoutRoomIds();
    const wasVisiting = mainRoom.getVisitingHost() !== null;
    mainRoom.clearVisitingHost();
    mainRoom.clearBreakoutSession();
    if (wasVisiting) armVisitExpiry(mainRoom);
    io.to(mainRoom.id).emit("breakout-recalled", { mainRoomId: mainRoom.id, reason });
    for (const breakoutRoomId of breakoutRoomIds) {
      io.to(breakoutRoomId).emit("breakout-recalled", { mainRoomId: mainRoom.id, reason });
    }
  }

  // Broadcast the current session to the main room and to every
  // breakout room of it. Breakout peers hold a session copy (from
  // breakout-moved) and get no main-room broadcasts, so a rename, a
  // duration change or a return would otherwise leave their copy stale.
  function broadcastBreakoutSession(mainRoom: Room): void {
    const session = mainRoom.getBreakoutSession();
    if (!session) return;
    io.to(mainRoom.id).emit("breakout-updated", { session });
    for (const info of session.rooms) {
      io.to(info.roomId).emit("breakout-updated", { session });
    }
  }

  io.on("connection", (socket) => {
    logger.info(`socket connected: ${socket.id}`);

    // Waiting-room guard: a peer waiting to be admitted may not call
    // any other room handler until a moderator admits them. One choke
    // point for every handler below, instead of a check in each one.
    // join-room is exempt (re-joining while waiting just re-acks
    // "waiting") and leave-room is exempt so a waiting peer can
    // always leave. Rejected calls get the ack error "not admitted
    // yet" and never reach their handler.
    socket.use((packet, next) => {
      const event = packet[0] as string;
      if (event === "join-room" || event === "leave-room") return next();
      const room = roomOf(socket);
      if (room && room.isWaiting(socket.id)) {
        const last = packet[packet.length - 1] as unknown;
        if (typeof last === "function") {
          (last as Ack)({ ok: false, error: "not admitted yet" });
        }
        return;
      }
      next();
    });

    socket.on(
      "join-room",
      async (
        payload: {
          roomId?: string;
          name?: string;
          avatarUrl?: string;
          token?: string;
          role?: string;
          meetingId?: string;
          joinToken?: string;
        },
        ack: Ack,
      ) => {
        try {
          const roomId = payload?.roomId?.trim();
          if (!roomId) return ack({ ok: false, error: "roomId is required" });
          if (socket.data.roomId && socket.data.roomId !== roomId) leaveRoom(socket);

          // Optional authentication: a valid auth-service JWT attaches the
          // user id and the verified role claim to the peer; an invalid
          // one rejects the join outright. Guests (no token) are still
          // allowed in, as students.
          let userId: string | undefined;
          let tokenRole: "teacher" | "student" = "student";
          if (typeof payload.token === "string" && payload.token.length > 0) {
            const verified = verifyAccessToken(payload.token);
            if (!verified) return ack({ ok: false, error: "invalid token" });
            userId = verified.sub;
            tokenRole = verified.role;
          }

          // Scheduled meeting? The meeting code IS the room id, so a
          // meetingId that names a different room is a client bug, not
          // a meeting lookup — and a room id that itself looks like a
          // meeting code is treated as a meeting join too, so typing
          // /room/<code> cannot bypass the meeting checks (the link
          // page is not the only way in). The meetings-service decides
          // the host: the owner is host even if a student joined first,
          // a cancelled meeting refuses everyone, sign-in is required,
          // a scheduled meeting cannot be joined before it starts, and
          // a password meeting demands a valid join token (issued by
          // verify-password on a correct password). Only an unknown code
          // falls back to the ad-hoc rules below; when the service
          // itself is unreachable the join is refused.
          const suppliedMeetingId =
            typeof payload.meetingId === "string" ? payload.meetingId.trim() : "";
          if (suppliedMeetingId && suppliedMeetingId !== roomId) {
            return ack({ ok: false, error: "meetingId must match roomId" });
          }
          const meetingId = resolveMeetingId(suppliedMeetingId, roomId);
          let meeting: MeetingDetail | null = null;
          if (meetingId) {
            try {
              meeting = await fetchMeeting(meetingId);
            } catch {
              return ack({ ok: false, error: "meetings-service unavailable" });
            }
            if (meeting) {
              if (meeting.status === "cancelled") {
                return ack({ ok: false, error: "this meeting was cancelled" });
              }
              if (!userId) {
                return ack({ ok: false, error: "this meeting requires sign-in" });
              }
              if (meeting.type === "scheduled" && Date.now() < Date.parse(meeting.startAt)) {
                return ack({ ok: false, error: "this meeting has not started yet" });
              }
            } else {
              logger.warn(`join-room: meeting ${meetingId} not found — ad-hoc join`);
            }
            // Duplicate session: when the meeting blocks them, a
            // signed-in account already in the room — as a peer or
            // waiting — cannot join again from another tab or
            // device. Runs after the cancelled / sign-in /
            // not-started checks and before the password gate and
            // the waiting-room parking, so a duplicate never parks
            // and never consumes a password attempt. The joiner's
            // own socket is excluded from both scans, so re-emitting
            // join-room on a socket already in (or waiting in) the
            // room re-acks instead of refusing itself; a rejoin
            // after a real disconnect works because the old peer /
            // waiter is gone by then. Guests (no userId) and
            // ad-hoc rooms (no meeting) are never duplicates.
            if (meeting) {
              const duplicateRoom = rooms.get(roomId);
              const duplicate = isDuplicateJoin({
                preventDuplicates: meeting.preventDuplicates,
                userId,
                peerWithSameUserId: userId
                  ? (duplicateRoom?.hasLivePeerWithUserId(userId, socket.id) ?? false)
                  : false,
                waiterWithSameUserId: userId
                  ? isUserIdWaiting(duplicateRoom?.getWaitingList() ?? [], userId, socket.id)
                  : false,
              });
              if (duplicate) {
                return ack({ ok: false, error: "already in this meeting from another device" });
              }
              if (!meetingJoinAllowed(meeting, payload.joinToken, meetingId)) {
                return ack({ ok: false, error: "this meeting is password protected" });
              }
            }
          }

          // Waiting room (resolveWaitingReason in validation.ts): a
          // scheduled meeting (meeting found) waits by default, and a
          // locked ad-hoc room waits instead of rejecting the joiner
          // with "meeting is locked". The first peer in a room and the
          // meeting owner never wait for admission: there is nobody
          // inside yet to admit the first peer, and the owner is the
          // host. Host-first is the exception to the first-peer
          // bypass: when the meeting requires the host to join first
          // and the owner is not in the room yet, every non-owner
          // waits with reason "host" — even the first peer — until
          // the owner joins and auto-admits them.
          const existingRoom = rooms.get(roomId);
          const isOwner = Boolean(meeting && userId === meeting.ownerId);
          const ownerPresent = Boolean(meeting && existingRoom?.hasPeerWithUserId(meeting.ownerId));
          const waitingReason: WaitingReason | null = resolveWaitingReason({
            requireHostFirst: meeting?.requireHostFirst ?? false,
            isOwner,
            ownerPresent,
            meetingFound: Boolean(meeting),
            roomLocked: existingRoom?.isLocked() ?? false,
            roomHasPeers: (existingRoom?.peerCount ?? 0) > 0,
          });

          const room = await getOrCreateRoom(roomId);
          room.useClassroomFormat(meeting?.format ?? "interactive");
          if (usesPresenterStage(room.getClassroomFormat()) && !isOwner && room.peerCount + room.getWaitingList().length >= WEBINAR_PEER_LIMIT - Number(!ownerPresent)) {
            return ack({ ok: false, error: "This class has reached its attendee limit." });
          }
          // Attendance: remember which meeting this room is, so the
          // report built at room close carries the meeting code (and
          // can be persisted to the meetings-service). Ad-hoc rooms
          // keep no meeting id and their report stays a snapshot.
          if (meetingId) room.setMeetingId(meetingId);
          const name =
            (typeof payload.name === "string" ? payload.name : "Guest").slice(0, 40) || "Guest";
          const avatarUrl =
            typeof payload.avatarUrl === "string" && payload.avatarUrl.startsWith("http")
              ? payload.avatarUrl.slice(0, 500)
              : undefined;
          // Returning visiting host: a parked peer in this room whose
          // identity matches this joiner is the host coming back from
          // a breakout visit (or from a recall while visiting) — adopt
          // the parked record onto this socket, so their role (host)
          // survives the return. Only the host can be parked, so a
          // match means this joiner is the host. Adoption is armed
          // only while the host is expected back — the visit marker
          // is cleared and the transit timer is armed by their own
          // move-to-main or by a recall — so a same-named guest
          // joining the main room mid-visit cannot steal the parked
          // record. Runs after every refusal gate above, so a refused
          // join never strands an adopted record on a socket that
          // never joined.
          let returnedFromVisit = false;
          const parked = room.getParkedPeer();
          if (
            parked &&
            room.getVisitingHost() === null &&
            room.isVisitExpiryArmed() &&
            isSameBreakoutIdentity({ name, userId }, parked)
          ) {
            if (room.adoptParkedPeer(parked.socketId, socket.id)) {
              returnedFromVisit = true;
              room.clearVisitingHost();
              room.clearVisitExpiry();
            }
          }
          // A join into a breakout room: refresh the session roster
          // for the socket-id change of a leave + re-join move (the
          // roster still names the socket the peer left on), and
          // recognise the visiting host — who must never become host
          // of the breakout room just for arriving first in an empty
          // one.
          let isVisitingHostJoin = false;
          const parentRoomId = room.getParentRoomId();
          if (parentRoomId) {
            const mainRoom = rooms.get(parentRoomId);
            const breakoutIndex =
              mainRoom?.getBreakoutSession()?.rooms.find((r) => r.roomId === room.id)?.index ?? null;
            if (mainRoom && breakoutIndex !== null) {
              mainRoom.relinkBreakoutMember(breakoutIndex, name, socket.id);
              const visiting = mainRoom.getVisitingHost();
              const parkedPeer = mainRoom.getParkedPeer();
              if (
                visiting &&
                visiting.breakoutIndex === breakoutIndex &&
                parkedPeer &&
                isSameBreakoutIdentity({ name, userId }, parkedPeer)
              ) {
                isVisitingHostJoin = true;
                mainRoom.noteVisitingHostArrived(socket.id);
                mainRoom.clearVisitExpiry();
              }
            }
          }
          // Parked in the waiting room: the socket stays connected but
          // is not a peer yet — no transports, no producers, no room
          // broadcasts. roomId is recorded on the socket so the guard
          // above and leave/disconnect can find the room. Moderators
          // get the updated pending list; the joiner just waits for
          // "admitted" (or "not-admitted"). Re-joining while waiting
          // re-acks instead of duplicating the entry. A returning
          // visiting host and a visiting host arriving in a breakout
          // room never wait — they are already peers, coming back.
          if (waitingReason && !returnedFromVisit && !isVisitingHostJoin) {
            if (room.isWaiting(socket.id)) {
              // Re-joining while waiting re-acks instead of duplicating
              // the entry — with the reason they are waiting for.
              const current = room.getWaitingList().find((p) => p.socketId === socket.id);
              return ack({ ok: true, waiting: true, waitingReason: current?.reason ?? waitingReason, role: tokenRole });
            }
            room.addWaiting(socket.id, name, avatarUrl, userId, tokenRole, meetingId || undefined, waitingReason);
            socket.data.roomId = roomId;
            io.to(roomId).emit("waiting-updated", { waiting: room.getWaitingList() });
            return ack({ ok: true, waiting: true, waitingReason, role: tokenRole });
          }
          // The effective role comes from the verified token, never from
          // the client: a guest is a student, a signed-in peer is
          // whatever their token says (the client-supplied role is
          // ignored unless it matches the token role, which the line
          // below already guarantees). Host is the meeting owner when
          // joining a scheduled meeting, otherwise the first peer in
          // the room.
          // A returning host keeps the role on the adopted record; a
          // visiting host joining a breakout room never becomes its
          // host, even when they arrive first in an empty one.
          const role: ClassroomRole = returnedFromVisit
            ? (room.getPeerRole(socket.id) ?? tokenRole)
            : isVisitingHostJoin
              ? tokenRole
              : isOwner
                ? "host"
                : room.peerCount === 0
                  ? "host"
                  : tokenRole;
          // The owner arriving late takes the host seat: demote the
          // current host to the account role they joined with (student
          // when unknown) and announce it like any role change.
          if (isOwner) {
            const currentHost = room.getPeerList().find((p) => p.role === "host");
            // A returning host is already the host — do not demote them.
            if (currentHost && currentHost.socketId !== socket.id) {
              const fallback = room.getPeerAccountRole(currentHost.socketId) ?? "student";
              room.setPeerRole(currentHost.socketId, fallback);
              io.to(roomId).emit("role-changed", {
                socketId: currentHost.socketId,
                name: currentHost.name,
                role: fallback,
              });
            }
          }
          room.addPeer(socket.id, name, avatarUrl, userId, role, tokenRole);
          await socket.join(roomId);
          socket.data.roomId = roomId;

          // The owner joining auto-admits everyone who was waiting
          // only for the host, through the same admit path as
          // admit-waiting (each admission broadcasts waiting-updated,
          // so the list ends up correct). Waiters parked for ordinary
          // admission stay waiting for a moderator.
          if (isOwner) {
            const hostWaiters = waitingWithReason(room.getWaitingList(), "host");
            for (const w of hostWaiters) {
              await admitOneWaiting(room, w.socketId);
            }
          }

          socket.to(roomId).emit("peer-joined", { socketId: socket.id, name, avatarUrl, role });
          ack({
            ok: true,
            routerRtpCapabilities: room.router.rtpCapabilities,
            producers: room.getProducerList(socket.id),
            peers: room.getPeerList(),
            role,
            // Whiteboard state for a late joiner: the page list, the
            // current page, that page's elements only, and whether
            // students may currently draw.
            whiteboardPages: room.getWhiteboardPages(),
            whiteboardCurrentPageId: room.getWhiteboardCurrentPageId(),
            whiteboardElements: room.getWhiteboardElements(),
            whiteboardDrawingEnabled: room.getWhiteboardDrawingEnabled(),
            polls: room.getPollViews(),
            // Teacher-controlled participation, so a late joiner sees
            // whether reactions and poll voting are currently on.
            participation: room.getParticipation(),
            format: room.getClassroomFormat(),
            presenterIds: room.presenterIds(),
            // Recent public chat (last 50, oldest first) so a late
            // joiner sees what was said before they arrived.
            chatHistory: room.getChatHistory(),
            // Recording already running when this client joins, so a
            // late joiner sees the REC badge without a re-broadcast.
            recording: room.getRecordingState(),
            // A session already running in this room (the host's roster
            // of who is in which breakout) — undefined when none.
            breakoutSession: room.getBreakoutSession() ?? undefined,
            // Moderators see who is waiting; everyone else gets nothing.
            waitingList: canModerate(role) ? room.getWaitingList() : undefined,
          });
        } catch (err) {
          logger.error("join-room failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    socket.on("create-transport", async (payload: { direction?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (payload?.direction !== "send" && payload?.direction !== "recv") {
          return ack({ ok: false, error: "direction must be send or recv" });
        }
        const params = await room.createTransport(socket.id, payload.direction);
        ack({ ok: true, ...params });
      } catch (err) {
        logger.error("create-transport failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    socket.on(
      "connect-transport",
      async (payload: { transportId?: string; dtlsParameters?: ms.DtlsParameters }, ack: Ack) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!payload?.transportId || !payload?.dtlsParameters) {
            return ack({ ok: false, error: "transportId and dtlsParameters required" });
          }
          await room.connectTransport(socket.id, payload.transportId, payload.dtlsParameters);
          ack({ ok: true });
        } catch (err) {
          logger.error("connect-transport failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    socket.on(
      "produce",
      async (
        payload: {
          transportId?: string;
          kind?: string;
          rtpParameters?: ms.RtpParameters;
          appData?: Record<string, unknown>;
        },
        ack: Ack,
      ) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!payload?.transportId || !payload?.rtpParameters) {
            return ack({ ok: false, error: "transportId and rtpParameters required" });
          }
          if (payload.kind !== "audio" && payload.kind !== "video") {
            return ack({ ok: false, error: "kind must be audio or video" });
          }
          const kind = payload.kind;
          if (!room.mayPublish(socket.id, kind)) return ack({ ok: false, error: "This classroom format does not allow that input." });
          const producer = await room.produce(
            socket.id,
            payload.transportId,
            kind,
            payload.rtpParameters,
            payload.appData,
          );
          const source =
            typeof payload.appData?.source === "string" ? payload.appData.source : undefined;
          const peer = room.getPeerList().find((p) => p.socketId === socket.id);
          socket.to(room.id).emit("new-producer", {
            producerId: producer.id,
            socketId: socket.id,
            kind: producer.kind,
            name: peer?.name ?? "Guest",
            avatarUrl: peer?.avatarUrl,
            role: peer?.role,
            source,
          });
          ack({ ok: true, producerId: producer.id });
        } catch (err) {
          logger.error("produce failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    socket.on("chat-message", (payload: { text?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        const text =
          typeof payload?.text === "string" ? payload.text.trim().slice(0, 1000) : "";
        if (!text) return ack({ ok: false, error: "empty message" });
        const name =
          room.getPeerList().find((p) => p.socketId === socket.id)?.name ?? "Guest";
        // Every public message carries a server-assigned id, and is
        // stored in the room history (last 50) so late joiners see it.
        const entry: ChatMessage = {
          id: randomUUID(),
          socketId: socket.id,
          name,
          text,
          at: Date.now(),
        };
        room.addChatMessage(entry);
        io.to(room.id).emit("chat-message", entry);
        ack({ ok: true });
      } catch (err) {
        logger.error("chat-message failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Private chat (1:1 direct messages). The message is relayed only
    // when both sockets are peers of the same room — a socket id from
    // another room (or one that has left) is rejected, so a DM can
    // never leak across rooms. The relay goes to the recipient and is
    // echoed to the sender as the same event, so both sides render
    // from one code path (same pattern as room chat). No persistence.
    socket.on(
      "private-message",
      (payload: { toSocketId?: string; text?: string }, ack: Ack) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          const toSocketId = payload?.toSocketId ?? "";
          if (!isValidPrivateMessageTarget(toSocketId)) {
            return ack({ ok: false, error: "toSocketId is required" });
          }
          if (toSocketId === socket.id) {
            return ack({ ok: false, error: "cannot message yourself" });
          }
          const target = room.getPeerList().find((p) => p.socketId === toSocketId);
          if (!target) {
            return ack({ ok: false, error: "participant not in this room" });
          }
          const text = cleanPrivateMessageText(payload?.text);
          if (!text) return ack({ ok: false, error: "empty message" });
          const name =
            room.getPeerList().find((p) => p.socketId === socket.id)?.name ?? "Guest";
          const message = {
            socketId: socket.id,
            name,
            text,
            at: Date.now(),
            toSocketId,
            toName: target.name,
          };
          io.to(toSocketId).emit("private-message", message);
          socket.emit("private-message", message);
          ack({ ok: true });
        } catch (err) {
          logger.error("private-message failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    socket.on("reaction", (payload: { emoji?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        // Participation toggle: when reactions are off, students are
        // blocked; moderators (host/co-host/teacher) are not.
        if (!room.getParticipation().reactionsEnabled && !canModerate(ownRole() ?? "student")) {
          return ack({ ok: false, error: "reactions are disabled" });
        }
        const emoji = payload?.emoji ?? "";
        if (!isAllowedReaction(emoji)) {
          return ack({ ok: false, error: "unknown reaction" });
        }
        const now = Date.now();
        const last = socket.data.lastReactionAt as number | undefined;
        if (!canSendReaction(last, now)) {
          return ack({ ok: false, error: "too fast" });
        }
        socket.data.lastReactionAt = now;
        const name =
          room.getPeerList().find((p) => p.socketId === socket.id)?.name ?? "Guest";
        io.to(room.id).emit("reaction", {
          socketId: socket.id,
          name,
          emoji,
          at: now,
        });
        ack({ ok: true });
      } catch (err) {
        logger.error("reaction failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    socket.on("hand-raise", (payload: { raised?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!isValidHandRaise(payload?.raised)) {
          return ack({ ok: false, error: "raised must be a boolean" });
        }
        // Stored on the peer, so the join ack peer list carries the
        // raised hand to late joiners; the broadcast below is unchanged.
        room.setHandRaised(socket.id, payload.raised as boolean);
        const name =
          room.getPeerList().find((p) => p.socketId === socket.id)?.name ?? "Guest";
        io.to(room.id).emit("hand-raise", {
          socketId: socket.id,
          name,
          raised: payload.raised,
          at: Date.now(),
        });
        ack({ ok: true });
      } catch (err) {
        logger.error("hand-raise failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Quality analytics (Module 6): a client sends its averaged
    // view (own outbound + each peer's inbound, sampled every 5s)
    // as it leaves. The server stores one view per sender and
    // merges them at room close into the attendance report's opaque
    // `qualitySummary` field. No broadcast, no persistence here —
    // the report is the only place the summary lands.
    socket.on("quality-report", (payload: unknown, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        const summary = sanitizeQualityReport(payload);
        if (!summary) return ack({ ok: false, error: "invalid quality report" });
        room.setQualityReport(socket.id, summary);
        ack({ ok: true });
      } catch (err) {
        logger.error("quality-report failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Live Classroom host controls. Every handler re-checks the caller's
    // current role — a role change mid-call takes effect immediately,
    // because the check reads the room, not the socket. These closures
    // sit above the whiteboard handlers (not below them, as they used
    // to): the stroke and element handlers gate on role for the drawing
    // flag, so they need ownRole defined before them.
    const ownRole = (): ClassroomRole | undefined => roomOf(socket)?.getPeerRole(socket.id);
    const ownName = (): string =>
      roomOf(socket)?.getPeerList().find((p) => p.socketId === socket.id)?.name ?? "Guest";

    // Whiteboard: any admitted peer may draw while drawing is enabled;
    // the server stores each completed stroke as a stroke element on
    // the current page (capped at 500 elements per page, oldest
    // dropped) and broadcasts it to the whole room including the
    // sender, so clients need no local echo. This is the old stroke
    // path, kept as a thin wrapper around the element model: it
    // broadcasts both whiteboard-element (the new model) and the
    // legacy whiteboard-stroke event. Clearing and page management
    // are moderation: host, co-host or teacher only, re-checked from
    // the room.
    socket.on(
      "whiteboard-stroke",
      (payload: { points?: unknown; color?: unknown; width?: unknown; tool?: unknown }, ack: Ack) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!isWhiteboardDrawingAllowed(ownRole() ?? "student", room.getWhiteboardDrawingEnabled())) {
            return ack({ ok: false, error: "drawing is disabled" });
          }
          if (!isValidWhiteboardStrokeInput(payload)) {
            return ack({ ok: false, error: "invalid stroke: 2-500 points in 0-1, an allowlisted colour, width 1-20" });
          }
          if (payload.tool !== undefined && !isValidWhiteboardTool(payload.tool)) {
            return ack({ ok: false, error: "tool must be pen or marker" });
          }
          const peer = room.getPeerList().find((p) => p.socketId === socket.id);
          const element: WhiteboardElement = {
            id: randomUUID(),
            pageId: room.getWhiteboardCurrentPageId(),
            type: "stroke",
            points: payload.points as WhiteboardStroke["points"],
            color: payload.color as string,
            width: payload.width as number,
            tool: (payload.tool as "pen" | "marker" | undefined) ?? "pen",
            by: { socketId: socket.id, name: peer?.name ?? "Guest" },
            at: Date.now(),
          };
          room.addWhiteboardElement(element);
          io.to(room.id).emit("whiteboard-element", { element });
          io.to(room.id).emit("whiteboard-stroke", {
            id: element.id,
            points: element.points,
            color: element.color,
            width: element.width,
            by: element.by,
            at: element.at,
          });
          ack({ ok: true, id: element.id });
        } catch (err) {
          logger.error("whiteboard-stroke failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    // Whiteboard element: the general draw path. The client sends the
    // type payload WITHOUT id/by/at; the server validates it per type,
    // assigns those fields, stores it on the named page and broadcasts
    // whiteboard-element to the whole room including the sender.
    socket.on(
      "whiteboard-element",
      (payload: { pageId?: unknown; element?: unknown }, ack: Ack) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!isWhiteboardDrawingAllowed(ownRole() ?? "student", room.getWhiteboardDrawingEnabled())) {
            return ack({ ok: false, error: "drawing is disabled" });
          }
          const pageId = typeof payload?.pageId === "string" ? payload.pageId : "";
          if (!isValidWhiteboardPageId(pageId) || !room.getWhiteboardPage(pageId)) {
            return ack({ ok: false, error: "page not found" });
          }
          const parsed = parseWhiteboardElementInput(payload?.element);
          if (!parsed.ok) return ack({ ok: false, error: parsed.error });
          const peer = room.getPeerList().find((p) => p.socketId === socket.id);
          const element = buildWhiteboardElement(
            parsed.input,
            randomUUID(),
            pageId,
            { socketId: socket.id, name: peer?.name ?? "Guest" },
            Date.now(),
          );
          room.addWhiteboardElement(element);
          io.to(room.id).emit("whiteboard-element", { element });
          ack({ ok: true, id: element.id });
        } catch (err) {
          logger.error("whiteboard-element failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    // Whiteboard eraser: the drag path. The server hit-tests every
    // eraser point against the page's elements (see
    // isWhiteboardElementHit) and removes the whole elements that are
    // hit. A student erases only their own elements; a moderator may
    // erase anyone's. The room hears whiteboard-elements-removed.
    socket.on(
      "whiteboard-erase",
      (payload: { pageId?: unknown; points?: unknown }, ack: Ack) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!isWhiteboardDrawingAllowed(ownRole() ?? "student", room.getWhiteboardDrawingEnabled())) {
            return ack({ ok: false, error: "drawing is disabled" });
          }
          const pageId = typeof payload?.pageId === "string" ? payload.pageId : "";
          if (!isValidWhiteboardPageId(pageId) || !room.getWhiteboardPage(pageId)) {
            return ack({ ok: false, error: "page not found" });
          }
          if (!isValidWhiteboardErasePoints(payload?.points)) {
            return ack({ ok: false, error: "invalid erase points: 1-500 points in 0-1" });
          }
          const elements = room.getWhiteboardElements(pageId);
          const removedIds = filterErasableElements(
            elements,
            payload.points as WhiteboardPoint[],
            socket.id,
            canModerate(ownRole() ?? "student"),
          );
          const removed = room.removeWhiteboardElements(pageId, removedIds);
          if (removed.length > 0) {
            io.to(room.id).emit("whiteboard-elements-removed", { pageId, ids: removed });
          }
          ack({ ok: true, removedIds: removed });
        } catch (err) {
          logger.error("whiteboard-erase failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    // Whiteboard undo / redo, own-actions-only. Undo removes the
    // caller's most recent surviving element and broadcasts its
    // removal; redo restores it and broadcasts the element. Both
    // ack the element id, or an error when there is nothing to do.
    socket.on("whiteboard-undo", (_payload: unknown, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        const undone = room.undoWhiteboard(socket.id);
        if (!undone) return ack({ ok: false, error: "nothing to undo" });
        io.to(room.id).emit("whiteboard-elements-removed", { pageId: undone.pageId, ids: [undone.elementId] });
        ack({ ok: true, elementId: undone.elementId });
      } catch (err) {
        logger.error("whiteboard-undo failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    socket.on("whiteboard-redo", (_payload: unknown, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        const restored = room.redoWhiteboard(socket.id);
        if (!restored) return ack({ ok: false, error: "nothing to redo" });
        io.to(room.id).emit("whiteboard-element", { element: restored });
        ack({ ok: true, elementId: restored.id });
      } catch (err) {
        logger.error("whiteboard-redo failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Whiteboard clear: moderation only — host, co-host or teacher,
    // re-checked from the room. Clears the CURRENT page only (other
    // pages keep their elements) and broadcasts whiteboard-cleared
    // with the page id to the room.
    socket.on("whiteboard-clear", (_payload: unknown, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canModerate(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only a host, co-host or teacher can clear the whiteboard" });
        }
        const pageId = room.getWhiteboardCurrentPageId();
        room.clearWhiteboardPage(pageId);
        io.to(room.id).emit("whiteboard-cleared", { pageId, by: ownName(), at: Date.now() });
        ack({ ok: true });
      } catch (err) {
        logger.error("whiteboard-clear failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Whiteboard add-page: moderation only. The name is trimmed to
    // 1-40 chars and defaults to Page N; the new page is broadcast
    // so everyone sees it in the page list, and the room switches
    // to it at once (add and select): the switch broadcast carries
    // the new page's elements, which are empty.
    socket.on("whiteboard-add-page", (payload: { name?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canModerate(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only a host, co-host or teacher can add a whiteboard page" });
        }
        const name = sanitizeWhiteboardPageName(
          payload?.name,
          defaultWhiteboardPageName(room.getWhiteboardPages().length),
        );
        const page = room.addWhiteboardPage(name);
        io.to(room.id).emit("whiteboard-page-added", { page: { id: page.id, name: page.name } });
        room.switchWhiteboardPage(page.id);
        io.to(room.id).emit("whiteboard-page-changed", {
          pageId: page.id,
          elements: room.getWhiteboardElements(page.id),
        });
        ack({ ok: true, page: { id: page.id, name: page.name } });
      } catch (err) {
        logger.error("whiteboard-add-page failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Whiteboard switch-page: moderation only. Everyone follows the
    // new current page; the broadcast carries its full element list
    // so clients need no extra fetch.
    socket.on("whiteboard-switch-page", (payload: { pageId?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canModerate(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only a host, co-host or teacher can switch the whiteboard page" });
        }
        const pageId = typeof payload?.pageId === "string" ? payload.pageId : "";
        if (!isValidWhiteboardPageId(pageId) || !room.switchWhiteboardPage(pageId)) {
          return ack({ ok: false, error: "page not found" });
        }
        io.to(room.id).emit("whiteboard-page-changed", { pageId, elements: room.getWhiteboardElements(pageId) });
        ack({ ok: true, pageId });
      } catch (err) {
        logger.error("whiteboard-switch-page failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Whiteboard delete-page: moderation only, same canModerate gate
    // as add-page. The last remaining page cannot be deleted. The
    // page's elements go with it, and every socket's undo / redo
    // entries for the page are purged, so a later undo can never
    // resurrect one of its elements. Board files the page referenced
    // stay in the registry until the room closes. The room hears
    // whiteboard-pages-set with the remaining pages (same shape as
    // the PDF import) and whiteboard-page-changed with the new
    // current page's elements (same shape as a page switch) — the
    // switch handler already carries the elements, so no new event
    // and no payload change were needed.
    socket.on("delete-whiteboard-page", (payload: { pageId?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canModerate(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only a host, co-host or teacher can delete a whiteboard page" });
        }
        const pageId = typeof payload?.pageId === "string" ? payload.pageId : "";
        if (!isValidWhiteboardPageId(pageId)) {
          return ack({ ok: false, error: "page not found" });
        }
        const result = room.deleteWhiteboardPage(pageId);
        if (!result.ok) return ack({ ok: false, error: result.error });
        io.to(room.id).emit("whiteboard-pages-set", { pages: room.getWhiteboardBoard() });
        io.to(room.id).emit("whiteboard-page-changed", {
          pageId: result.currentPageId,
          elements: room.getWhiteboardElements(result.currentPageId),
        });
        ack({ ok: true, pageId, currentPageId: result.currentPageId });
      } catch (err) {
        logger.error("delete-whiteboard-page failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Whiteboard board snapshot: any admitted peer may read the whole
    // board (every page, in order, with its elements) for all-pages
    // export. Read-only: no broadcast, no state change. This is the
    // same data the join ack gives, per page instead of current-page
    // only.
    socket.on("get-whiteboard-board", (_payload: unknown, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        ack({ ok: true, pages: room.getWhiteboardBoard() });
      } catch (err) {
        logger.error("get-whiteboard-board failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Whiteboard add-pdf: moderation only (a PDF import creates board
    // pages, and page creation is teacher-driven). The url must be a
    // board-file url and pageCount 1-50. One board page is created per
    // PDF page, each with a single pdf-background element; the room
    // hears whiteboard-pages-set with the full page list, then
    // whiteboard-page-changed switching to the first new page.
    socket.on("whiteboard-add-pdf", (payload: { url?: unknown; pageCount?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canModerate(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only a host, co-host or teacher can import a PDF to the whiteboard" });
        }
        if (!isBoardFileUrl(payload?.url)) {
          return ack({ ok: false, error: "url must be a board-file url" });
        }
        if (!isValidWhiteboardPdfPageCount(payload?.pageCount)) {
          return ack({ ok: false, error: "pageCount must be 1-50" });
        }
        const peer = room.getPeerList().find((p) => p.socketId === socket.id);
        const created = room.addWhiteboardPdfPages(
          payload.url as string,
          payload.pageCount as number,
          { socketId: socket.id, name: peer?.name ?? "Guest" },
        );
        const pages = room.getWhiteboardPages().map((summary) => {
          const full = room.getWhiteboardPage(summary.id);
          return { id: summary.id, name: summary.name, elements: full?.elements ?? [] };
        });
        io.to(room.id).emit("whiteboard-pages-set", { pages });
        const first = created[0];
        if (first) {
          room.switchWhiteboardPage(first.id);
          io.to(room.id).emit("whiteboard-page-changed", {
            pageId: first.id,
            elements: room.getWhiteboardElements(first.id),
          });
        }
        ack({ ok: true, pageIds: created.map((p) => p.id) });
      } catch (err) {
        logger.error("whiteboard-add-pdf failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Teacher-controlled whiteboard drawing: host/co-host/teacher only,
    // re-checked from the room at handler time like every other
    // moderation handler. Same boolean-patch pattern as
    // set-participation: the flag must be a boolean, moderators are
    // never blocked by it, and existing elements stand when drawing
    // is switched off.
    socket.on(
      "set-whiteboard-drawing",
      (payload: { enabled?: unknown }, ack: Ack) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!canModerate(ownRole() ?? "student")) {
            return ack({ ok: false, error: "only a host, co-host or teacher can change whiteboard drawing" });
          }
          if (!isValidBooleanFlag(payload?.enabled)) {
            return ack({ ok: false, error: "enabled must be a boolean" });
          }
          const enabled = room.setWhiteboardDrawingEnabled(payload.enabled as boolean);
          io.to(room.id).emit("whiteboard-drawing-changed", { enabled });
          ack({ ok: true, enabled });
        } catch (err) {
          logger.error("set-whiteboard-drawing failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    // Chat message delete: the sender may delete their own message;
    // a moderator (host, co-host, teacher) may delete any message.
    // The caller's current role is re-checked from the room, like
    // every other moderation handler, and a waiting caller never
    // reaches here (the guard above rejects them with
    // "not admitted yet"). Deleting a file message also deletes the
    // shared file from disk and the registry. The room hears
    // chat-message-deleted with the id.
    socket.on("delete-chat-message", async (payload: { id?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        const id = payload?.id;
        if (!isValidChatMessageId(id)) {
          return ack({ ok: false, error: "id is required" });
        }
        const entry = room.getChatHistory().find((message) => message.id === id);
        if (!entry) return ack({ ok: false, error: "message not found" });
        if (!canDeleteChatMessage(ownRole() ?? "student", socket.id, entry.socketId)) {
          return ack({ ok: false, error: "only the sender or a host, co-host or teacher can delete this message" });
        }
        room.removeChatMessage(id);
        if (entry.file) await removeChatFile(entry.file.id);
        io.to(room.id).emit("chat-message-deleted", { id });
        ack({ ok: true });
      } catch (err) {
        logger.error("delete-chat-message failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    socket.on("set-role", (payload: { socketId?: string; role?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canManageRoles(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only the host can change roles" });
        }
        const targetId = payload?.socketId ?? "";
        if (targetId === socket.id) return ack({ ok: false, error: "cannot change your own role" });
        if (!isClassroomRole(payload?.role) || payload.role === "host") {
          return ack({ ok: false, error: "role must be co-host, teacher or student" });
        }
        const target = room.getPeerList().find((p) => p.socketId === targetId);
        if (!target) return ack({ ok: false, error: "participant not in this room" });
        if (usesPresenterStage(room.getClassroomFormat()) && payload.role === "co-host" && target.role !== "co-host" &&
          !room.presenterIds().includes(targetId) && room.countPresenters() >= WEBINAR_PRESENTER_LIMIT) {
          return ack({ ok: false, error: "This class has reached its presenter limit." });
        }
        room.setPeerRole(targetId, payload.role);
        const cleared = room.clearPresenterGrant(targetId);
        room.enforcePublishingPermissions(targetId);
        io.to(room.id).emit("role-changed", { socketId: targetId, name: target.name, role: payload.role });
        if (cleared) io.to(room.id).emit("class-presenter", { socketId: targetId, enabled: false });
        ack({ ok: true });
      } catch (err) {
        logger.error("set-role failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    socket.on("set-class-presenter", (payload: { socketId?: unknown; enabled?: unknown }, ack: Ack) => {
      const room = roomOf(socket);
      const role = ownRole();
      if (!room || (role !== "host" && role !== "co-host")) return ack({ ok: false, error: "Only a host or co-host can change presenters." });
      if (typeof payload?.socketId !== "string" || typeof payload?.enabled !== "boolean") return ack({ ok: false, error: "Invalid presenter change." });
      try {
        room.setPresenterPermission(payload.socketId, payload.enabled);
        io.to(room.id).emit("class-presenter", { socketId: payload.socketId, enabled: payload.enabled });
        ack({ ok: true });
      } catch (failure) {
        ack({ ok: false, error: errMessage(failure) });
      }
    });

    socket.on("mute-all", async (_payload: unknown, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canModerate(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only a host, co-host or teacher can mute everyone" });
        }
        const count = await room.pauseAllAudio(socket.id);
        io.to(room.id).emit("mute-all", { by: ownName(), count });
        ack({ ok: true });
      } catch (err) {
        logger.error("mute-all failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Lower one participant's raised hand. Flat moderator action, no
    // rank check (like mute-all): a teacher may lower a co-host's
    // hand. The target's own toggle is the hand-raise event, so
    // lowering your own hand here is rejected. The room hears the
    // existing hand-raise shape with raised false, so clients update
    // through their normal handRaiseReceived path.
    socket.on("lower-hand", (payload: { socketId?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        const targetId = payload?.socketId ?? "";
        const target = room.getPeerList().find((p) => p.socketId === targetId);
        const targetName = target?.name ?? "Guest";
        const gate = checkModeratorTarget(ownRole() ?? "student", socket.id, targetId, !!target);
        if (gate === "not-moderator") {
          return ack({ ok: false, error: "only moderators can lower a hand" });
        }
        if (gate === "not-in-room") {
          return ack({ ok: false, error: "participant not in this room" });
        }
        if (gate === "self") {
          return ack({ ok: false, error: "cannot lower your own hand" });
        }
        room.setHandRaised(targetId, false);
        io.to(room.id).emit("hand-raise", {
          socketId: targetId,
          name: targetName,
          raised: false,
          at: Date.now(),
        });
        ack({ ok: true });
      } catch (err) {
        logger.error("lower-hand failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Mute one participant: pause their unpaused audio producers.
    // Flat moderator action, no rank check (like mute-all), and
    // one-shot only — no muted-by-moderator state is kept, so the
    // target unmutes themself with the normal resume-producer
    // toggle, exactly like after mute-all. Nothing is broadcast
    // when the target was already muted (count 0).
    socket.on("mute-participant", async (payload: { socketId?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        const targetId = payload?.socketId ?? "";
        const target = room.getPeerList().find((p) => p.socketId === targetId);
        const targetName = target?.name ?? "Guest";
        const gate = checkModeratorTarget(ownRole() ?? "student", socket.id, targetId, !!target);
        if (gate === "not-moderator") {
          return ack({ ok: false, error: "only moderators can mute a participant" });
        }
        if (gate === "not-in-room") {
          return ack({ ok: false, error: "participant not in this room" });
        }
        if (gate === "self") {
          return ack({ ok: false, error: "cannot mute yourself" });
        }
        const count = await room.pausePeerProducers(targetId, "audio");
        if (count > 0) {
          io.to(room.id).emit("participant-muted", {
            by: ownName(),
            socketId: targetId,
            name: targetName,
            count,
          });
        }
        ack({ ok: true, count });
      } catch (err) {
        logger.error("mute-participant failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Disable one participant's video: pause their unpaused camera
    // video producers only, never screen share. Flat moderator
    // action, no rank check, and one-shot only, like
    // mute-participant — the target re-enables their camera by
    // toggling it, exactly like after mute-all. Nothing is broadcast
    // when nothing was newly paused (count 0).
    socket.on("disable-participant-video", async (payload: { socketId?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        const targetId = payload?.socketId ?? "";
        const target = room.getPeerList().find((p) => p.socketId === targetId);
        const targetName = target?.name ?? "Guest";
        const gate = checkModeratorTarget(ownRole() ?? "student", socket.id, targetId, !!target);
        if (gate === "not-moderator") {
          return ack({ ok: false, error: "only moderators can disable a participant's camera" });
        }
        if (gate === "not-in-room") {
          return ack({ ok: false, error: "participant not in this room" });
        }
        if (gate === "self") {
          return ack({ ok: false, error: "cannot disable your own camera" });
        }
        const count = await room.pausePeerProducers(targetId, "video");
        if (count > 0) {
          io.to(room.id).emit("participant-video-disabled", {
            by: ownName(),
            socketId: targetId,
            name: targetName,
            count,
          });
        }
        ack({ ok: true, count });
      } catch (err) {
        logger.error("disable-participant-video failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    socket.on("remove-participant", (payload: { socketId?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canModerate(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only a host, co-host or teacher can remove participants" });
        }
        const targetId = payload?.socketId ?? "";
        if (targetId === socket.id) return ack({ ok: false, error: "cannot remove yourself" });
        const target = room.getPeerList().find((p) => p.socketId === targetId);
        if (!target) return ack({ ok: false, error: "participant not in this room" });
        if (!canRemoveParticipant(ownRole() ?? "student", target.role)) {
          return ack({ ok: false, error: "cannot remove a participant with an equal or higher role" });
        }
        const targetSocket = io.sockets.sockets.get(targetId);
        if (!targetSocket) return ack({ ok: false, error: "participant not connected" });
        io.to(targetId).emit("removed", { by: ownName() });
        // Give the notice a moment to land before the socket goes away.
        setTimeout(() => targetSocket.disconnect(true), 100);
        ack({ ok: true });
      } catch (err) {
        logger.error("remove-participant failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    socket.on("set-lock", (payload: { locked?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canModerate(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only a host, co-host or teacher can lock the meeting" });
        }
        if (!isValidBooleanFlag(payload?.locked)) {
          return ack({ ok: false, error: "locked must be a boolean" });
        }
        room.setLocked(payload.locked);
        io.to(room.id).emit("meeting-locked", { locked: payload.locked });
        ack({ ok: true });
      } catch (err) {
        logger.error("set-lock failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    socket.on("end-meeting", (_payload: unknown, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canManageRoles(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only the host can end the meeting" });
        }
        // The meeting is over: a duration timer must not fire into
        // it, and a visit in progress ends with it.
        room.clearBreakoutTimer();
        room.clearVisitingHost();
        room.clearVisitExpiry();
        io.to(room.id).emit("meeting-ended", { by: ownName() });
        // Anyone still waiting must not be left parked on a meeting
        // that just ended: tell them, then disconnect them too.
        const waiting = room.getWaitingList();
        for (const w of waiting) {
          io.to(w.socketId).emit("waiting-closed", { reason: "meeting ended" });
        }
        // Breakout rooms end with the meeting: their peers get the
        // same meeting-ended notice, then are disconnected with
        // everyone else; their rooms close and their files are cleaned.
        const breakoutIds: string[] = [];
        for (const breakoutRoomId of room.getBreakoutRoomIds()) {
          const breakoutRoom = rooms.get(breakoutRoomId);
          if (!breakoutRoom) continue;
          breakoutIds.push(...breakoutRoom.getPeerList().map((p) => p.socketId));
          io.to(breakoutRoomId).emit("meeting-ended", { by: ownName() });
          breakoutRoom.close();
          rooms.delete(breakoutRoomId);
          void cleanupRoomFiles(breakoutRoomId);
          void cleanupRoomBoardFiles(breakoutRoomId);
        }
        const ids = [
          ...room.getPeerList().map((p) => p.socketId),
          ...waiting.map((w) => w.socketId),
          ...breakoutIds,
        ];
        setTimeout(() => {
          for (const id of ids) io.sockets.sockets.get(id)?.disconnect(true);
        }, 100);
        ack({ ok: true });
      } catch (err) {
        logger.error("end-meeting failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Recording (Module 6): host only, re-checked from the room like
    // every other moderation handler. Start wires the live producers
    // to ffmpeg (one mixed mp4); stop finalizes the file, registers
    // it for download (local + cloud upload step), and broadcasts
    // the finished recording so everyone sees it listed. A second
    // start while recording acks an error; stopping when nothing is
    // recording does too. When ffmpeg is missing, start acks the
    // honest "recording unavailable: ffmpeg is not installed" error.
    socket.on("start-recording", async (_payload: unknown, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canStartRecording(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only the host can start recording" });
        }
        const result = await room.startRecording(socket.id);
        if (!result.ok) return ack({ ok: false, error: result.error });
        io.to(room.id).emit("recording-started", {
          startedAt: result.startedAt,
          startedBy: ownName(),
          fileName: result.fileName,
        });
        ack({ ok: true, startedAt: result.startedAt, fileName: result.fileName });
      } catch (err) {
        logger.error("start-recording failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    socket.on("stop-recording", async (_payload: unknown, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canStartRecording(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only the host can stop recording" });
        }
        const finalized = await room.stopRecording();
        if (!finalized) return ack({ ok: false, error: "not recording" });
        const record = await registerRecording(finalized);
        io.to(room.id).emit("recording-stopped", { recording: recordingViewOf(record) });
        ack({ ok: true, recording: recordingViewOf(record) });
      } catch (err) {
        logger.error("stop-recording failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Waiting room: admit or deny one waiting peer. Both re-check the
    // caller's current role from the room, like every other moderation
    // handler (a waiting caller never reaches here — the guard above
    // rejects them with "not admitted yet"). Admitting completes the
    // normal join for that peer server-side, using the join payload
    // saved when they were parked: they get the full join ack as an
    // "admitted" event, the room gets peer-joined, and moderators get
    // the updated waiting list. Denying tells the peer they were not
    // admitted, then disconnects them.
    // Complete one waiting peer's join: the shared admit path for
    // admit-waiting (one peer) and admit-all-waiting (every peer).
    // Takes them off the waiting list, adds them as a peer, joins
    // their socket to the room, tells the room (peer-joined +
    // waiting-updated) and sends them the full join ack as
    // "admitted". Returns false when the peer is not waiting (or
    // already taken by a concurrent admit). A waiting peer is never
    // the meeting owner (owners bypass the waiting room), so the
    // admitted role is their account role — host only when the room
    // somehow emptied meanwhile.
    async function admitOneWaiting(room: Room, targetId: string): Promise<boolean> {
      const targetSocket = io.sockets.sockets.get(targetId);
      if (!targetSocket || !room.isWaiting(targetId)) return false;
      const taken = room.takeWaiting(targetId);
      if (!taken) return false;
      const role: ClassroomRole =
        room.peerCount === 0 ? "host" : taken.join.tokenRole;
      room.addPeer(targetId, taken.join.name, taken.join.avatarUrl, taken.join.userId, role, taken.join.tokenRole);
      await targetSocket.join(room.id);
      targetSocket.data.roomId = room.id;
      io.to(room.id).except(targetId).emit("peer-joined", {
        socketId: targetId,
        name: taken.join.name,
        avatarUrl: taken.join.avatarUrl,
        role,
      });
      io.to(room.id).emit("waiting-updated", { waiting: room.getWaitingList() });
      io.to(targetId).emit("admitted", {
        ok: true,
        routerRtpCapabilities: room.router.rtpCapabilities,
        producers: room.getProducerList(targetId),
        peers: room.getPeerList(),
        role,
        whiteboardPages: room.getWhiteboardPages(),
        whiteboardCurrentPageId: room.getWhiteboardCurrentPageId(),
        whiteboardElements: room.getWhiteboardElements(),
        whiteboardDrawingEnabled: room.getWhiteboardDrawingEnabled(),
        polls: room.getPollViews(),
        participation: room.getParticipation(),
            format: room.getClassroomFormat(),
            presenterIds: room.presenterIds(),
        chatHistory: room.getChatHistory(),
        recording: room.getRecordingState(),
        breakoutSession: room.getBreakoutSession() ?? undefined,
        waitingList: canModerate(role) ? room.getWaitingList() : undefined,
      });
      return true;
    }

    const waitingAction =
      (admit: boolean) =>
      async (payload: { socketId?: string }, ack: Ack) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!canModerate(ownRole() ?? "student")) {
            return ack({ ok: false, error: "only a host, co-host or teacher can admit or deny waiting peers" });
          }
          const targetId = payload?.socketId ?? "";
          if (!isValidSocketId(targetId)) return ack({ ok: false, error: "socketId is required" });
          const targetSocket = io.sockets.sockets.get(targetId);
          if (!targetSocket || !room.isWaiting(targetId)) {
            return ack({ ok: false, error: "peer is not waiting" });
          }
          if (admit) {
            const admitted = await admitOneWaiting(room, targetId);
            if (!admitted) return ack({ ok: false, error: "peer is not waiting" });
            ack({ ok: true });
          } else {
            room.removeWaiting(targetId);
            io.to(room.id).emit("waiting-updated", { waiting: room.getWaitingList() });
            io.to(targetId).emit("not-admitted", { by: ownName() });
            // Give the notice a moment to land before the socket goes away.
            setTimeout(() => targetSocket.disconnect(true), 100);
            ack({ ok: true });
          }
        } catch (err) {
          logger.error("waiting action failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      };
    socket.on("admit-waiting", waitingAction(true));
    socket.on("deny-waiting", waitingAction(false));

    // Admit every waiting peer at once, through the same admit path
    // as a single admit (takeWaiting + full "admitted" event per
    // peer, with a waiting-updated broadcast after each one). Bulk
    // admit is host/co-host only — a teacher may admit one peer at
    // a time, but not the whole room. The caller's current role is
    // re-checked from the room, like every other moderation
    // handler. An empty waiting room acks { ok: true, admitted: 0 },
    // not an error. A waiter who left mid-loop is skipped, not
    // counted, and non-waiting sockets are never touched.
    socket.on("admit-all-waiting", async (_payload: unknown, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canAdmitAllWaiting(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only the host or a co-host can admit all waiting peers" });
        }
        // Snapshot the list first: each admission shrinks it.
        const waiting = room.getWaitingList();
        let admitted = 0;
        for (const w of waiting) {
          if (await admitOneWaiting(room, w.socketId)) admitted++;
        }
        ack({ ok: true, admitted });
      } catch (err) {
        logger.error("admit-all-waiting failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Polls. Poll state lives on the Room (in-memory, dies with it).
    // Create is host/co-host/teacher only, re-checked from the room at
    // handler time like every other moderation handler; anyone in the
    // room may vote exactly once; close is the creator or a moderator.
    socket.on(
      "create-poll",
      (
        payload: {
          question?: unknown;
          options?: unknown;
          anonymous?: unknown;
          allowMultiple?: unknown;
          durationSeconds?: unknown;
          isQuiz?: unknown;
          correctOptionIndex?: unknown;
        },
        ack: Ack,
      ) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!canCreatePoll(ownRole() ?? "student")) {
            return ack({ ok: false, error: "only a host, co-host or teacher can create polls" });
          }
          if (!isValidPollQuestion(payload?.question)) {
            return ack({ ok: false, error: "question must be 1 to 200 characters" });
          }
          const options = sanitizePollOptions(payload?.options);
          if (!options) {
            return ack({ ok: false, error: "options must be 2 to 5 options of 1 to 100 characters each" });
          }
          const anonymous = payload?.anonymous ?? false;
          if (typeof anonymous !== "boolean") {
            return ack({ ok: false, error: "anonymous must be a boolean" });
          }
          const allowMultiple = payload?.allowMultiple ?? false;
          if (typeof allowMultiple !== "boolean") {
            return ack({ ok: false, error: "allowMultiple must be a boolean" });
          }
          const durationSeconds = payload?.durationSeconds;
          if (durationSeconds !== undefined && !isValidPollDurationSeconds(durationSeconds)) {
            return ack({ ok: false, error: "durationSeconds must be an integer from 10 to 3600" });
          }
          const quizError = quizPollError(
            payload?.isQuiz,
            payload?.correctOptionIndex,
            options.length,
            allowMultiple,
          );
          if (quizError) return ack({ ok: false, error: quizError });
          const isQuiz = payload?.isQuiz === true;
          const poll = room.createPoll(socket.id, (payload.question as string).trim(), options, anonymous, {
            allowMultiple,
            durationSeconds: durationSeconds as number | undefined,
            isQuiz,
            correctOptionIndex: isQuiz ? (payload.correctOptionIndex as number) : undefined,
          });
          // The server owns the countdown: on expiry the poll closes
          // exactly like a manual close, with the same poll-closed
          // shape. The timer handle lives on the room and is cleared
          // on manual close and on room close (see room.ts).
          if (durationSeconds !== undefined) {
            const pollId = poll.id;
            const delayMs = (durationSeconds as number) * 1000;
            room.setPollTimer(
              pollId,
              setTimeout(() => {
                const closed = room.closePoll(pollId);
                if (closed) io.to(room.id).emit("poll-closed", { poll: closed });
              }, delayMs),
            );
          }
          io.to(room.id).emit("poll-created", { poll });
          ack({ ok: true, poll });
        } catch (err) {
          logger.error("create-poll failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    socket.on(
      "vote-poll",
      (payload: { pollId?: unknown; optionIndex?: unknown; optionIndices?: unknown }, ack: Ack) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!isValidPollId(payload?.pollId)) {
            return ack({ ok: false, error: "pollId is required" });
          }
          const existing = room.getPollView(payload.pollId as string);
          if (!existing) return ack({ ok: false, error: "poll not found" });
          // Participation toggle: when voting is off, students are
          // blocked; moderators are not. Existing votes stand — only
          // new votes are blocked.
          if (!room.getParticipation().pollVotingEnabled && !canModerate(ownRole() ?? "student")) {
            return ack({ ok: false, error: "poll voting is disabled" });
          }
          // Multi-choice polls take optionIndices (a re-vote replaces
          // the previous selection); single-choice polls keep the
          // original optionIndex payload and the one-vote rule.
          let result: { poll: PollView } | { error: string };
          if (existing.allowMultiple) {
            if (!isValidPollOptionIndices(payload?.optionIndices, existing.options.length)) {
              return ack({
                ok: false,
                error: "optionIndices must be a non-empty array of distinct option indexes in range",
              });
            }
            result = room.votePoll(socket.id, payload.pollId as string, payload.optionIndices as number[]);
          } else {
            if (!isValidPollOptionIndex(payload?.optionIndex, existing.options.length)) {
              return ack({ ok: false, error: "optionIndex out of range" });
            }
            result = room.votePoll(socket.id, payload.pollId as string, payload.optionIndex as number);
          }
          if ("error" in result) return ack({ ok: false, error: result.error });
          io.to(room.id).emit("poll-updated", { poll: result.poll });
          ack({ ok: true, poll: result.poll });
        } catch (err) {
          logger.error("vote-poll failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    socket.on("close-poll", (payload: { pollId?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!isValidPollId(payload?.pollId)) {
          return ack({ ok: false, error: "pollId is required" });
        }
        const existing = room.getPollView(payload.pollId as string);
        if (!existing) return ack({ ok: false, error: "poll not found" });
        if (existing.status === "closed") {
          return ack({ ok: false, error: "poll already closed" });
        }
        const isCreator = existing.createdBy.socketId === socket.id;
        if (!isCreator && !canModerate(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only the poll creator or a moderator can close it" });
        }
        const poll = room.closePoll(payload.pollId as string);
        if (!poll) return ack({ ok: false, error: "poll not found" });
        io.to(room.id).emit("poll-closed", { poll });
        ack({ ok: true, poll });
      } catch (err) {
        logger.error("close-poll failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Teacher-controlled participation: host/co-host/teacher only,
    // re-checked from the room at handler time like every other
    // moderation handler. Each flag is optional, at least one must
    // be present, and absent flags keep their value. The toggles gate
    // students only — moderators are never blocked by them — and
    // existing votes stand when voting is switched off.
    socket.on(
      "set-participation",
      (payload: { reactionsEnabled?: unknown; pollVotingEnabled?: unknown }, ack: Ack) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!canModerate(ownRole() ?? "student")) {
            return ack({ ok: false, error: "only a host, co-host or teacher can change participation settings" });
          }
          const patchError = participationPatchError(payload?.reactionsEnabled, payload?.pollVotingEnabled);
          if (patchError) return ack({ ok: false, error: patchError });
          const participation = room.setParticipation({
            reactionsEnabled: payload?.reactionsEnabled as boolean | undefined,
            pollVotingEnabled: payload?.pollVotingEnabled as boolean | undefined,
          });
          io.to(room.id).emit("participation-changed", { ...participation });
          ack({ ok: true, participation });
        } catch (err) {
          logger.error("set-participation failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    socket.on("class-questions", (payload: { action?: unknown; id?: unknown; text?: unknown; selected?: unknown }, ack: Ack) => {
      const room = roomOf(socket);
      const role = room?.getPeerRole(socket.id);
      if (!room || !role) return ack({ ok: false, error: "Join the classroom first." });
      const userId = room.getPeerUserId(socket.id);
      const viewer = userId ? `account:${userId}` : `guest:${socket.id}`;
      try {
        if (payload?.action === "list") return ack({ ok: true, ...room.questions.list(viewer) });
        if (payload?.action === "ask" || payload?.action === "vote") {
          const question = payload.action === "ask"
            ? room.questions.ask(viewer, room.getPeerName(socket.id) ?? "Guest", payload.text)
            : room.questions.vote(viewer, payload.id, payload.selected);
          io.to(room.id).emit("class-question-updated", { question });
          return ack({ ok: true, question });
        }
        if (!canModerate(role)) return ack({ ok: false, error: "Only a moderator can answer or remove questions." });
        if (payload?.action === "answer") {
          const question = room.questions.answer(payload.id, payload.text);
          io.to(room.id).emit("class-question-updated", { question });
          return ack({ ok: true, question });
        }
        if (payload?.action === "remove") {
          const id = room.questions.remove(payload.id);
          io.to(room.id).emit("class-question-removed", { id });
          return ack({ ok: true });
        }
        return ack({ ok: false, error: "Unknown question action." });
      } catch (failure) {
        return ack({ ok: false, error: errMessage(failure) });
      }
    });

    socket.on(
      "consume",
      async (
        payload: { transportId?: string; producerId?: string; rtpCapabilities?: ms.RtpCapabilities },
        ack: Ack,
      ) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!payload?.transportId || !payload?.producerId || !payload?.rtpCapabilities) {
            return ack({ ok: false, error: "transportId, producerId and rtpCapabilities required" });
          }
          const consumer = await room.consume(
            socket.id,
            payload.transportId,
            payload.producerId,
            payload.rtpCapabilities,
          );
          ack({
            ok: true,
            id: consumer.id,
            kind: consumer.kind,
            rtpParameters: consumer.rtpParameters,
          });
        } catch (err) {
          logger.error("consume failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    socket.on("resume-consumer", async (payload: { consumerId?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!payload?.consumerId) return ack({ ok: false, error: "consumerId required" });
        await room.resumeConsumer(socket.id, payload.consumerId);
        ack({ ok: true });
      } catch (err) {
        logger.error("resume-consumer failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    const pauseToggle = (paused: boolean) => async (payload: { producerId?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!payload?.producerId) return ack({ ok: false, error: "producerId required" });
        await room.setProducerPaused(socket.id, payload.producerId, paused);
        ack({ ok: true });
      } catch (err) {
        logger.error("pause-toggle failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    };
    socket.on("pause-producer", pauseToggle(true));
    socket.on("resume-producer", pauseToggle(false));

    // Translated voice (Milestone 4): a listener opts in to Hindi audio
    // clips. The media-service only synthesizes when at least one peer
    // in the room has this on.
    socket.on("translated-voice", (payload: { on?: unknown }, ack: Ack) => {
      const room = roomOf(socket);
      if (!room) return ack({ ok: false, error: "not in a room" });
      if (!isValidBooleanFlag(payload?.on)) {
        return ack({ ok: false, error: "on must be a boolean" });
      }
      translatedVoiceWants.set(socket.id, payload.on);
      ack({ ok: true });
    });

    // Live subtitles (Milestone 2, capture pulled forward from Milestone 3):
    // a client sends 4s mic chunks; the media-service forwards each chunk
    // to the AI service and broadcasts the resulting subtitle to the room.
    // One chunk per room at a time — a second chunk while one is in flight
    // is rejected with "busy" and the client just sends the next chunk.
    socket.on(
      "audio-chunk",
      async (
        payload: { audio?: unknown; source?: unknown; target?: unknown },
        ack: Ack,
      ) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!room.mayPublish(socket.id, "audio")) return ack({ ok: false, error: "Only presenters can supply classroom audio." });
          const audio = payload?.audio;
          if (!isValidAudioChunk(audio)) {
            return ack({ ok: false, error: "audio chunk must be 1 byte to 1 MB" });
          }
          if (!isSupportedSubtitlePair(payload?.source, payload?.target)) {
            return ack({ ok: false, error: "only en->hi and hi->en subtitles are supported" });
          }
          if (transcribingRooms.has(room.id)) {
            return ack({ ok: false, error: "busy" });
          }
          transcribingRooms.add(room.id);
          try {
            const result = await transcribeChunk(
              audio,
              payload?.source as string,
              payload?.target as string,
            );
            if (!room.mayPublish(socket.id, "audio") || !result.original_text) {
              return ack({ ok: true, empty: true });
            }
            const peer = room.getPeerList().find((p) => p.socketId === socket.id);
            const subtitleId = randomUUID();
            io.to(room.id).emit("subtitle", {
              id: subtitleId,
              socketId: socket.id,
              name: peer?.name ?? "Guest",
              original: result.original_text,
              translated: result.translated_text,
              language: result.language,
              segments: result.segments,
              source: payload?.source as string,
              target: payload?.target as string,
              at: Date.now(),
            });
            // Translated voice (Milestone 4): one synthesis per chunk,
            // broadcast to the room. Best-effort — a failure here never
            // blocks the subtitle, which is already out. Only runs when
            // at least one peer in the room has translated voice on.
            const peers = room.getPeerList().map((p) => p.socketId);
            if (roomWantsTranslatedAudio(peers, translatedVoiceWants)) {
              try {
                const clip = await synthesizeSpeech(
                  result.translated_text,
                  payload?.target as string,
                );
                if (!room.mayPublish(socket.id, "audio")) return ack({ ok: true, empty: true });
                io.to(room.id).emit("subtitle-audio", {
                  id: subtitleId,
                  socketId: socket.id,
                  name: peer?.name ?? "Guest",
                  audio: clip,
                  at: Date.now(),
                });
              } catch (err) {
                logger.warn("subtitle audio failed:", errMessage(err));
              }
            }
            ack({ ok: true });
          } finally {
            transcribingRooms.delete(room.id);
          }
        } catch (err) {
          logger.error("audio-chunk failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    // Breakout rooms (Module 6). Host only. Each breakout is its own
    // Room (own Router) with id mainId + ":b" + number; a moved peer
    // leaves the main room like any leaver and re-joins the breakout
    // room through the normal join-room path, on the client's
    // `breakout-moved` instruction. The session roster lives on the
    // main Room (room.ts): the main peer list does NOT keep moved
    // peers, so the roster is how the host sees where everyone is.
    // A session may carry a time limit (durationMinutes on create,
    // set-breakout-duration later); the server owns the countdown.
    socket.on(
      "create-breakouts",
      async (payload: { count?: unknown; assignments?: unknown; durationMinutes?: unknown }, ack: Ack) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!canManageRoles(ownRole() ?? "student")) {
            return ack({ ok: false, error: "only the host can create breakout rooms" });
          }
          if (!isValidBreakoutCount(payload?.count)) {
            return ack({ ok: false, error: "count must be 1 to 8" });
          }
          const count = payload.count as number;
          // Optional time limit: 1-180 minutes, absent = no limit.
          // The server owns the countdown (see the timer below).
          let endsAt: number | null = null;
          let durationMinutes: number | null = null;
          if (payload?.durationMinutes !== undefined) {
            if (!isValidBreakoutDuration(payload.durationMinutes)) {
              return ack({ ok: false, error: "durationMinutes must be 1 to 180" });
            }
            durationMinutes = payload.durationMinutes as number;
            endsAt = breakoutEndsAt(durationMinutes);
          }
          if (room.hasBreakoutSession()) {
            return ack({ ok: false, error: "breakout session already active — recall first" });
          }
          const peerSocketIds = room.getPeerList().map((p) => p.socketId);
          let assignments: Map<string, number> | null = null;
          if (payload?.assignments !== undefined) {
            assignments = sanitizeBreakoutAssignments(
              payload.assignments,
              peerSocketIds,
              socket.id,
              count,
            );
            if (!assignments) {
              return ack({ ok: false, error: "assignments must name peers in this room with a breakout index in range (the host stays in the main room)" });
            }
          }
          const memberLists = buildBreakoutAssignment(peerSocketIds, socket.id, count, assignments);
          const session = room.createBreakoutSession(count, memberLists, endsAt);
          // The server owns the countdown: on expiry everyone is
          // recalled exactly like a manual recall, with reason
          // "time-up". The timer handle lives on the room and is
          // cleared on every session-end path (recall, close, room
          // close — see clearBreakoutSession / close in room.ts).
          if (endsAt !== null && durationMinutes !== null) {
            const minutes = durationMinutes;
            room.setBreakoutTimer(
              setTimeout(() => {
                recallBreakoutsToMain(room, "time-up");
              }, minutes * 60000),
            );
          }
          // Create the breakout Rooms eagerly (own Router each) so they
          // exist before the first peer joins them; each points back at
          // this room so a disconnect from a breakout can clean the roster.
          for (const info of session.rooms) {
            const breakoutRoom = await getOrCreateRoom(info.roomId);
            breakoutRoom.setParentRoomId(room.id);
          }
          io.to(room.id).emit("breakout-created", { session });
          // Tell each assigned peer to move (leave + re-join the breakout
          // room id). The session copy rides along so a peer inside a
          // breakout — cut off from main-room broadcasts — keeps a roster.
          for (const info of session.rooms) {
            for (const member of info.members) {
              io.to(member.socketId).emit("breakout-moved", {
                roomId: info.roomId,
                breakoutIndex: info.index,
                breakoutName: info.name,
                session,
              });
            }
          }
          ack({ ok: true, session });
        } catch (err) {
          logger.error("create-breakouts failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    socket.on(
      "move-to-breakout",
      async (payload: { socketId?: string; breakoutIndex?: unknown }, ack: Ack) => {
        try {
          const room = roomOf(socket);
          if (!room) return ack({ ok: false, error: "not in a room" });
          if (!canManageRoles(ownRole() ?? "student")) {
            return ack({ ok: false, error: "only the host can move participants to breakout rooms" });
          }
          const session = room.getBreakoutSession();
          if (!session) return ack({ ok: false, error: "no breakout session active" });
          const count = session.rooms.length;
          if (!isValidBreakoutIndex(payload?.breakoutIndex, count)) {
            return ack({ ok: false, error: "breakoutIndex out of range" });
          }
          const index = payload.breakoutIndex as number;
          const targetId = payload?.socketId ?? "";
          if (!isValidSocketId(targetId)) return ack({ ok: false, error: "socketId is required" });
          if (targetId === socket.id) return ack({ ok: false, error: "the host stays in the main room" });
          const targetSocket = io.sockets.sockets.get(targetId);
          if (!targetSocket) return ack({ ok: false, error: "participant not connected" });
          // The target is either still in the main room, or already in
          // another breakout of this session (moving between rooms).
          // Either way the move instruction is the same: leave the
          // current room and re-join the new breakout room id.
          const inMainRoom = room.getPeerList().some((p) => p.socketId === targetId);
          const inBreakout = room.getBreakoutIndex(targetId);
          if (!inMainRoom && inBreakout === null) {
            return ack({ ok: false, error: "participant not in this meeting" });
          }
          if (inBreakout !== null && inBreakout === index) {
            return ack({ ok: false, error: "participant is already in that breakout room" });
          }
          const targetRoomId = breakoutRoomId(room.id, index);
          const targetRoom = await getOrCreateRoom(targetRoomId);
          targetRoom.setParentRoomId(room.id);
          if (inBreakout !== null) {
            // Moving between breakouts: update the roster now, so the
            // disconnect from the old breakout is recognised as a move,
            // not a real leave (see leaveRoom).
            room.moveBreakoutMember(targetId, index);
          } else {
            // Moving out of the main room: add them to the roster now —
            // their leave from the main room must NOT drop them from it.
            const name =
              room.getPeerList().find((p) => p.socketId === targetId)?.name ?? "Guest";
            room.addBreakoutMember(targetId, name, index);
          }
          const updated = room.getBreakoutSession() as BreakoutSessionView;
          io.to(targetId).emit("breakout-moved", {
            roomId: targetRoomId,
            breakoutIndex: index,
            breakoutName: updated.rooms[index]?.name ?? "Breakout " + (index + 1),
            session: updated,
          });
          io.to(room.id).emit("breakout-updated", { session: updated });
          ack({ ok: true, session: updated });
        } catch (err) {
          logger.error("move-to-breakout failed:", errMessage(err));
          ack({ ok: false, error: "internal error" });
        }
      },
    );

    socket.on("broadcast-breakouts", (payload: { text?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canManageRoles(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only the host can broadcast to breakout rooms" });
        }
        const session = room.getBreakoutSession();
        if (!session) return ack({ ok: false, error: "no breakout session active" });
        const text = cleanBreakoutBroadcastText(payload?.text);
        if (!text) return ack({ ok: false, error: "empty message" });
        const message = { socketId: socket.id, name: ownName(), text, at: Date.now() };
        for (const info of session.rooms) {
          io.to(info.roomId).emit("breakout-broadcast", message);
        }
        ack({ ok: true });
      } catch (err) {
        logger.error("broadcast-breakouts failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    socket.on("recall-breakouts", (_payload: unknown, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canManageRoles(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only the host can recall breakout rooms" });
        }
        const session = room.getBreakoutSession();
        if (!session) return ack({ ok: false, error: "no breakout session active" });
        // End the session first: a peer disconnecting from a breakout
        // after this finds no membership to clean up (see leaveRoom).
        // Breakout Rooms are NOT closed here — they close naturally as
        // their peers leave for the main room.
        recallBreakoutsToMain(room, "host");
        ack({ ok: true });
      } catch (err) {
        logger.error("recall-breakouts failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Rename one breakout room. Host only, session required. The
    // updated session goes to the main room and every breakout room
    // (see broadcastBreakoutSession), so late joiners get the new
    // name from the join ack and occupants see it at once.
    socket.on("rename-breakout", (payload: { breakoutIndex?: unknown; name?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canManageRoles(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only the host can rename breakout rooms" });
        }
        const session = room.getBreakoutSession();
        if (!session) return ack({ ok: false, error: "no breakout session active" });
        if (!isValidBreakoutIndex(payload?.breakoutIndex, session.rooms.length)) {
          return ack({ ok: false, error: "breakoutIndex out of range" });
        }
        const name = cleanBreakoutRoomName(payload?.name);
        if (!name) return ack({ ok: false, error: "name must be 1 to 40 characters" });
        room.renameBreakoutRoom(payload.breakoutIndex as number, name);
        broadcastBreakoutSession(room);
        ack({ ok: true, session: room.getBreakoutSession() });
      } catch (err) {
        logger.error("rename-breakout failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Change the time limit of a running session. Host only, session
    // required. minutes 1-180 re-arms the server countdown (endsAt =
    // now + minutes); 0 clears the limit. The updated session goes
    // to the main room and every breakout room.
    socket.on("set-breakout-duration", (payload: { minutes?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canManageRoles(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only the host can set the breakout time limit" });
        }
        const session = room.getBreakoutSession();
        if (!session) return ack({ ok: false, error: "no breakout session active" });
        const minutes = payload?.minutes;
        if (minutes === 0) {
          room.clearBreakoutTimer();
          room.setBreakoutEndsAt(null);
        } else {
          if (!isValidBreakoutDuration(minutes)) {
            return ack({ ok: false, error: "minutes must be 1 to 180, or 0 to clear the limit" });
          }
          const value = minutes as number;
          room.clearBreakoutTimer();
          room.setBreakoutEndsAt(breakoutEndsAt(value));
          room.setBreakoutTimer(
            setTimeout(() => {
              recallBreakoutsToMain(room, "time-up");
            }, value * 60000),
          );
        }
        broadcastBreakoutSession(room);
        ack({ ok: true, session: room.getBreakoutSession() });
      } catch (err) {
        logger.error("set-breakout-duration failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Close all breakout rooms, now. Host only, session required.
    // Recalls everyone like recall-breakouts (reason "host") AND
    // immediately closes the breakout Room instances, rather than
    // waiting for them to empty naturally. Nobody is disconnected
    // and the meeting is not ended — everyone is already on their
    // way back to the main room on the breakout-recalled instruction.
    socket.on("close-breakouts", (_payload: unknown, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canManageRoles(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only the host can close breakout rooms" });
        }
        const session = room.getBreakoutSession();
        if (!session) return ack({ ok: false, error: "no breakout session active" });
        const breakoutRoomIds = room.getBreakoutRoomIds();
        recallBreakoutsToMain(room, "host");
        for (const breakoutRoomId of breakoutRoomIds) {
          const breakoutRoom = rooms.get(breakoutRoomId);
          if (!breakoutRoom) continue;
          breakoutRoom.close();
          rooms.delete(breakoutRoomId);
          void cleanupRoomFiles(breakoutRoomId);
          void cleanupRoomBoardFiles(breakoutRoomId);
        }
        ack({ ok: true });
      } catch (err) {
        logger.error("close-breakouts failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Move one peer from a breakout room back to the main room. Host
    // only. The roster is updated first, so the peer's leave from the
    // breakout is not treated as a real leave (see leaveRoom); then
    // the target gets breakout-moved with breakoutIndex null and
    // re-joins the main room through the normal join path. The
    // visiting host calls this for themself to return from a visit:
    // they are not host of the breakout room they sit in, so the
    // self-return is allowed when the visit marker names them, and
    // the marker is cleared while the parked record stays for the
    // adoption on rejoin.
    socket.on("move-to-main", (payload: { socketId?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        // The session lives on the main room: the caller is either
        // the host in the main room, or the visiting host in a
        // breakout room of it.
        const parentId = room.getParentRoomId();
        const mainRoom = parentId ? rooms.get(parentId) : room;
        if (!mainRoom) return ack({ ok: false, error: "not in a room" });
        const session = mainRoom.getBreakoutSession();
        if (!session) return ack({ ok: false, error: "no breakout session active" });
        const targetId = payload?.socketId ?? "";
        if (!isValidSocketId(targetId)) return ack({ ok: false, error: "socketId is required" });
        const visiting = mainRoom.getVisitingHost();
        const isSelfReturn = visiting !== null && visiting.socketId === socket.id && targetId === socket.id;
        const isHostHere = canManageRoles(room.getPeerRole(socket.id) ?? "student");
        if (!isHostHere && !isSelfReturn) {
          return ack({ ok: false, error: "only the host can move participants back to the main room" });
        }
        const targetSocket = io.sockets.sockets.get(targetId);
        if (!targetSocket) return ack({ ok: false, error: "participant not connected" });
        const decision = classifyMoveToMainTarget(
          {
            inRoster: mainRoom.getBreakoutIndex(targetId) !== null,
            currentRoomId: targetSocket.data.roomId as string | undefined,
          },
          mainRoom.id,
          session.rooms.map((r) => r.roomId),
        );
        if (decision === "already-in-main") {
          return ack({ ok: false, error: "participant is already in the main room" });
        }
        if (decision === "not-in-breakout") {
          return ack({ ok: false, error: "participant is not in a breakout room" });
        }
        if (isSelfReturn) {
          // The visit is over; the return transit window opens so
          // the adoption in join-room recognises the host coming back.
          mainRoom.clearVisitingHost();
          armVisitExpiry(mainRoom);
        }
        mainRoom.removeBreakoutMember(targetId);
        const updated = mainRoom.getBreakoutSession() as BreakoutSessionView;
        io.to(targetId).emit("breakout-moved", {
          roomId: mainRoom.id,
          breakoutIndex: null,
          session: updated,
        });
        broadcastBreakoutSession(mainRoom);
        ack({ ok: true, session: updated });
      } catch (err) {
        logger.error("move-to-main failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    // Host visit: drop into one breakout room temporarily. Host only,
    // session required. The host is added to that room's roster and
    // the visit is marked on the main room; their main-room peer
    // record is parked, not removed, when their socket leaves (see
    // leaveRoom), so no second host is promoted and the main room
    // does not close. The host joins the breakout room through the
    // normal join path and appears there as a visitor, never as its
    // host. Return is the host's own move-to-main. A second visit
    // while one is in progress is rejected.
    socket.on("visit-breakout", async (payload: { breakoutIndex?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!canManageRoles(ownRole() ?? "student")) {
          return ack({ ok: false, error: "only the host can visit breakout rooms" });
        }
        const session = room.getBreakoutSession();
        if (!session) return ack({ ok: false, error: "no breakout session active" });
        if (!isValidBreakoutIndex(payload?.breakoutIndex, session.rooms.length)) {
          return ack({ ok: false, error: "breakoutIndex out of range" });
        }
        const index = payload.breakoutIndex as number;
        if (room.getVisitingHost()) {
          return ack({ ok: false, error: "already visiting a breakout room — return to the main room first" });
        }
        const targetRoomId = breakoutRoomId(room.id, index);
        const targetRoom = await getOrCreateRoom(targetRoomId);
        targetRoom.setParentRoomId(room.id);
        const name = room.getPeerList().find((p) => p.socketId === socket.id)?.name ?? "Guest";
        room.addBreakoutMember(socket.id, name, index);
        room.setVisitingHost(socket.id, index);
        armVisitExpiry(room);
        const updated = room.getBreakoutSession() as BreakoutSessionView;
        broadcastBreakoutSession(room);
        io.to(socket.id).emit("breakout-moved", {
          roomId: targetRoomId,
          breakoutIndex: index,
          breakoutName: updated.rooms[index]?.name ?? "Breakout " + (index + 1),
          session: updated,
          visit: true,
        });
        ack({ ok: true, session: updated });
      } catch (err) {
        logger.error("visit-breakout failed:", errMessage(err));
        ack({ ok: false, error: "internal error" });
      }
    });

    socket.on("leave-room", () => leaveRoom(socket));
    socket.on("disconnect", () => {
      logger.info(`socket disconnected: ${socket.id}`);
      leaveRoom(socket);
    });
  });

  return rooms;
}
