import type { WaitingReason } from "./waiting.js";
/**
 * Pure validation for the room-broadcast call events (reactions, hand raise,
 * live-subtitle audio chunks, translated-voice toggle). Kept free of
 * socket.io and mediasoup so it can be unit-tested without a running
 * server: see validation.test.ts (run with npm test). The emoji list must
 * match REACTION_EMOJIS in frontend/src/call/protocol.ts.
 */
import type { ChatFileAttachment } from "./chatFiles.js";

export const REACTION_EMOJIS = ["👍", "👎", "👏", "😂", "🥲", "😭", "🥳", "🥰", "😡", "☠️"] as const;

export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

/** Minimum gap between two reactions from the same socket, to stop mash-spam. */
export const REACTION_MIN_GAP_MS = 500;

export function isAllowedReaction(emoji: unknown): emoji is ReactionEmoji {
  return typeof emoji === "string" && (REACTION_EMOJIS as readonly string[]).includes(emoji);
}

export function canSendReaction(lastSentAt: number | undefined, now: number): boolean {
  return now - (lastSentAt ?? 0) >= REACTION_MIN_GAP_MS;
}

export function isValidHandRaise(raised: unknown): raised is boolean {
  return typeof raised === "boolean";
}

/** Live subtitles (Milestone 2): one mic chunk is a 4s webm/opus clip. */
export const SUBTITLE_CHUNK_MAX_BYTES = 1_000_000;

export function isValidAudioChunk(data: unknown): data is Buffer {
  return Buffer.isBuffer(data) && data.length > 0 && data.length <= SUBTITLE_CHUNK_MAX_BYTES;
}

/** Subtitles support both directions between English and Hindi for now
 *  (the AI service's only pairs). Same-language pairs are not supported. */
export function isSupportedSubtitlePair(source: unknown, target: unknown): boolean {
  return (source === "en" && target === "hi") || (source === "hi" && target === "en");
}

/** A client toggle flag (translated-voice on/off) must be a boolean. */
export function isValidBooleanFlag(value: unknown): value is boolean {
  return typeof value === "boolean";
}

// ---------------------------------------------------------------------------
// Chat file sharing
// ---------------------------------------------------------------------------

/** One file per chat message, at most 10 MB. */
export const CHAT_FILE_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Allowlist by MIME type — deny-by-default, so executables, scripts and
 * HTML (which could run in the room) are rejected. The frontend mirrors
 * this list in src/call/chatFiles.ts for its pre-upload check; the server
 * list here is the authority.
 */
export const ALLOWED_CHAT_FILE_MIMES: readonly string[] = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/zip",
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "audio/webm",
  "video/mp4",
  "video/webm",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  // Legacy Office formats (OLE compound documents, .xls / .ppt).
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
];

export function isAllowedChatFileMime(mime: unknown): mime is string {
  return typeof mime === "string" && (ALLOWED_CHAT_FILE_MIMES as readonly string[]).includes(mime);
}

export function isValidChatFileSize(size: unknown): size is number {
  return typeof size === "number" && size > 0 && size <= CHAT_FILE_MAX_BYTES;
}

/** File extension derived from the MIME type — the stored name is a random
 *  UUID plus this extension, never the client-supplied filename. */
export function extFromChatMime(mime: string): string {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/gif":
      return "gif";
    case "image/webp":
      return "webp";
    case "application/pdf":
      return "pdf";
    case "text/plain":
      return "txt";
    case "text/csv":
      return "csv";
    case "application/zip":
      return "zip";
    case "audio/mpeg":
      return "mp3";
    case "audio/wav":
      return "wav";
    case "audio/ogg":
      return "ogg";
    case "audio/webm":
      return "webm";
    case "video/mp4":
      return "mp4";
    case "video/webm":
      return "webm";
    case "application/msword":
      return "doc";
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return "docx";
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return "xlsx";
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return "pptx";
    case "application/vnd.ms-excel":
      return "xls";
    case "application/vnd.ms-powerpoint":
      return "ppt";
    default:
      return "bin";
  }
}

// ---------------------------------------------------------------------------
// Chat file content sniffing (magic bytes)
// ---------------------------------------------------------------------------

/**
 * Check the file's leading bytes against its declared MIME type, so a
 * renamed executable (or a script saved as .png) is rejected even when
 * the declared MIME is allowlisted. Every allowlisted MIME has a sniff
 * rule here — nothing is accepted on the declared type alone.
 *
 *   images/audio/video containers: their well-known magic signatures
 *   PDF: "%PDF" — ZIP/OOXML: "PK" plus the format's directory marker
 *     ("word/", "xl/", "ppt/") for docx/xlsx/pptx, plain "PK" for .zip
 *   legacy Office (.doc/.xls/.ppt): the OLE compound-document signature
 *   text/plain and text/csv: no magic exists, so the bytes must decode
 *     as UTF-8 with no NUL byte (a binary blob cannot pass as text)
 */
function startsWith(data: Buffer, prefix: number[]): boolean {
  if (data.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (data[i] !== prefix[i]) return false;
  }
  return true;
}

function isPlainTextBytes(data: Buffer): boolean {
  if (data.length === 0) return false;
  if (data.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(data);
    return true;
  } catch {
    return false;
  }
}

function isZipWithMarker(data: Buffer, marker: string): boolean {
  if (!startsWith(data, [0x50, 0x4b, 0x03, 0x04]) && !startsWith(data, [0x50, 0x4b, 0x05, 0x06]) && !startsWith(data, [0x50, 0x4b, 0x07, 0x08])) return false;
  return data.includes(Buffer.from(marker, "utf-8"));
}

export function isChatFileContentMatching(data: unknown, mime: unknown): boolean {
  if (!Buffer.isBuffer(data) || data.length === 0) return false;
  if (typeof mime !== "string" || !isAllowedChatFileMime(mime)) return false;
  switch (mime) {
    case "image/jpeg":
      return startsWith(data, [0xff, 0xd8, 0xff]);
    case "image/png":
      return startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/gif":
      return startsWith(data, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) || startsWith(data, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    case "image/webp":
      return startsWith(data, [0x52, 0x49, 0x46, 0x46]) && data.length >= 12 && data.toString("ascii", 8, 12) === "WEBP";
    case "application/pdf":
      return startsWith(data, [0x25, 0x50, 0x44, 0x46]);
    case "text/plain":
    case "text/csv":
      return isPlainTextBytes(data);
    case "application/zip":
      return startsWith(data, [0x50, 0x4b, 0x03, 0x04]) || startsWith(data, [0x50, 0x4b, 0x05, 0x06]) || startsWith(data, [0x50, 0x4b, 0x07, 0x08]);
    case "audio/mpeg":
      return startsWith(data, [0x49, 0x44, 0x33]) || startsWith(data, [0xff, 0xfb]) || startsWith(data, [0xff, 0xf3]) || startsWith(data, [0xff, 0xf2]);
    case "audio/wav":
      return startsWith(data, [0x52, 0x49, 0x46, 0x46]) && data.length >= 12 && data.toString("ascii", 8, 12) === "WAVE";
    case "audio/ogg":
      return startsWith(data, [0x4f, 0x67, 0x67, 0x53]);
    case "audio/webm":
    case "video/webm":
      return startsWith(data, [0x1a, 0x45, 0xdf, 0xa3]);
    case "video/mp4":
      return data.length >= 8 && data.toString("ascii", 4, 8) === "ftyp";
    case "application/msword":
    case "application/vnd.ms-excel":
    case "application/vnd.ms-powerpoint":
      return startsWith(data, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      return isZipWithMarker(data, "word/");
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return isZipWithMarker(data, "xl/");
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return isZipWithMarker(data, "ppt/");
    default:
      return false;
  }
}

/** Stored chat-file ids are exactly a UUID plus a short extension. */
export function isSafeChatFileId(id: unknown): id is string {
  return typeof id === "string" && /^[0-9a-f-]{36}\.[a-z0-9]{1,10}$/.test(id);
}

/** Display name for a chat file: trimmed, at most 100 chars, no path
 *  separators or control characters (safe for Content-Disposition). */
export function sanitizeFileName(name: string): string {
  return name
    .replace(/[\\/:*?"<>|\r\n\t]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}

/** Records shared in one room — the room-close cleanup uses this to find
 *  what to delete. Generic over any map whose values carry a roomId. */
export function collectRoomFiles<T extends { roomId: string }>(
  all: Map<string, T>,
  roomId: string,
): T[] {
  const out: T[] = [];
  for (const record of all.values()) {
    if (record.roomId === roomId) out.push(record);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Chat messages (room history)
// ---------------------------------------------------------------------------

/**
 * One public chat message as broadcast to the room. `id` is assigned
 * by the server (a random UUID) when the message is received, so
 * clients can address it for deletion; `file` is present on file
 * messages, which carry the same shape as text messages. The room
 * keeps the last CHAT_HISTORY_MAX_MESSAGES of these in memory, so
 * late joiners see recent chat; history dies with the room.
 */
export interface ChatMessage {
  id: string;
  socketId: string;
  name: string;
  text: string;
  at: number;
  file?: ChatFileAttachment;
}

/** Room chat history keeps the last 50 messages (oldest dropped). */
export const CHAT_HISTORY_MAX_MESSAGES = 50;

/** Append one message, dropping the oldest past the 50-message cap.
 *  Pure, so it is unit-tested here and reused by the Room. */
export function appendChatMessage(history: ChatMessage[], entry: ChatMessage): ChatMessage[] {
  return [...history, entry].slice(-CHAT_HISTORY_MAX_MESSAGES);
}

/** A chat-message id is the server-assigned UUID from the broadcast. */
export function isValidChatMessageId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Live Classroom roles. One role per peer in a room. */
export const CLASSROOM_ROLES = ["host", "co-host", "teacher", "student"] as const;
export type ClassroomRole = (typeof CLASSROOM_ROLES)[number];

export function isClassroomRole(value: unknown): value is ClassroomRole {
  return typeof value === "string" && (CLASSROOM_ROLES as readonly string[]).includes(value);
}

/** Roles a joiner may ask for. Host and co-host are assigned, never requested. */
export function isJoinableClassroomRole(value: unknown): value is "teacher" | "student" {
  return value === "teacher" || value === "student";
}

/** May mute all, remove a participant, lock the meeting. */
export function canModerate(role: ClassroomRole): boolean {
  return role === "host" || role === "co-host" || role === "teacher";
}

/** May change roles and end the meeting. Host only. */
export function canManageRoles(role: ClassroomRole): boolean {
  return role === "host";
}

/**
 * Rank order for removal: host > co-host > teacher > student.
 * A caller may only remove a participant strictly below them, so
 * host immunity follows automatically — nothing outranks host —
 * and equal ranks (co-host removing a co-host) are refused too.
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
 *  the target's. A student never qualifies; a teacher may remove
 *  students only; a co-host may remove teachers and students. */
export function canRemoveParticipant(callerRole: ClassroomRole, targetRole: ClassroomRole): boolean {
  return canModerate(callerRole) && classroomRoleRank(callerRole) > classroomRoleRank(targetRole);
}

// ---------------------------------------------------------------------------
// Participant management: lower-hand, mute-participant,
// disable-participant-video. Unlike removing a participant these
// are NOT rank-ordered — a teacher may lower a co-host's hand or
// mute a co-host, exactly like mute-all. The gate below is the
// shared pure core; the socket handlers map its result to the
// action's own ack error wording.
// ---------------------------------------------------------------------------

export type ModeratorTargetGate = "not-moderator" | "not-in-room" | "self";

/**
 * Gate for one moderator acting on one participant, checked in
 * this order: the caller must be a moderator (host, co-host or
 * teacher), the target must be a peer in the room, and the caller
 * may not target themself. Returns null when the action may
 * proceed. The self check comes last only because the caller is
 * always in their own room, so a self target always passes the
 * in-room check first.
 */
export function checkModeratorTarget(
  callerRole: ClassroomRole,
  callerSocketId: string,
  targetSocketId: string,
  targetInRoom: boolean,
): ModeratorTargetGate | null {
  if (!canModerate(callerRole)) return "not-moderator";
  if (!targetInRoom) return "not-in-room";
  if (targetSocketId === callerSocketId) return "self";
  return null;
}

/**
 * True when a producer is a camera video producer. The client
 * declares the source when producing: "mic" for audio, "cam" for
 * the camera, "screen" for screen share (see the frontend engine
 * produce path). Disabling a participant's video pauses camera
 * producers only — a screen share keeps running.
 */
export function isCameraVideoProducer(kind: unknown, source: unknown): boolean {
  return kind === "video" && source === "cam";
}

/** May delete a chat message: its own sender, or any moderator
 *  (host, co-host, teacher). Unlike removing a participant, delete
 *  is NOT rank-ordered — a teacher may delete a co-host's message,
 *  and a moderator may delete another moderator's message. */
export function canDeleteChatMessage(
  callerRole: ClassroomRole,
  callerSocketId: string,
  messageSocketId: string,
): boolean {
  return callerSocketId === messageSocketId || canModerate(callerRole);
}

/** May admit the whole waiting room at once: host or co-host only.
 *  Bulk admit is more powerful than a single admit (any moderator
 *  may do that one), so teachers are excluded here. */
export function canAdmitAllWaiting(role: ClassroomRole): boolean {
  return role === "host" || role === "co-host";
}

// ---------------------------------------------------------------------------
// Meeting codes
// ---------------------------------------------------------------------------

/**
 * Meeting codes: the public meeting id and the room id of a scheduled
 * meeting. 10 chars from the same 57-char alphabet as the
 * meetings-service (src/services/codes.ts — copied here, not imported
 * across services; ambiguous 0/O/1/l removed). Ad-hoc room codes are
 * 6 chars, so length alone separates the two generated formats — but
 * length is only a heuristic for routing the lookup, never a security
 * boundary: a 10-char room id is still looked up, and a 404 falls
 * back to the ad-hoc rules.
 */
export const MEETING_CODE_LENGTH = 10;
const MEETING_CODE_ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function isMeetingCode(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.length !== MEETING_CODE_LENGTH) return false;
  for (const ch of value) if (!MEETING_CODE_ALPHABET.includes(ch)) return false;
  return true;
}

/**
 * Which meeting a join-room is for: the client-supplied meetingId when
 * one was given, otherwise the room id itself when it looks like a
 * meeting code (a direct-URL join to /room/<code> carries no
 * meetingId). Undefined when neither names a meeting — the join then
 * follows the ad-hoc rules. The handler checks a supplied meetingId
 * against the room id before calling this, so a mismatched code never
 * reaches the lookup.
 */
export function resolveMeetingId(suppliedMeetingId: unknown, roomId: string): string | undefined {
  if (typeof suppliedMeetingId === "string" && suppliedMeetingId.trim().length > 0) {
    return suppliedMeetingId.trim();
  }
  if (isMeetingCode(roomId)) return roomId;
  return undefined;
}

// ---------------------------------------------------------------------------
// Waiting room
// ---------------------------------------------------------------------------

/** A waiting-room target is a connected socket id: a non-empty string. */
export function isValidSocketId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Waiting-room rule: the waiting room is ON by default for scheduled
 * meetings (the meetingId named a real meeting), and OFF for ad-hoc
 * rooms — unless the room is locked, in which case joiners wait
 * instead of being rejected with "meeting is locked". The first peer
 * in a room and the meeting owner never wait (socket.ts applies those
 * two bypasses on top of this rule).
 */
export function requiresWaitingRoom(meetingFound: boolean, roomLocked: boolean): boolean {
  return meetingFound || roomLocked;
}

/** Why a peer waits: "host" when the meeting requires the host to
 *  join first and the owner is not in yet, "admission" for the
 *  ordinary waiting room. Re-exported here so the join handler and
 *  the frontend mirror share one vocabulary (see waiting.ts). */
export type { WaitingReason } from "./waiting.js";

/**
 * Host-first waiting: the meeting requires the host to join first,
 * the joiner is not the owner, and the owner is not in the room yet.
 * Unlike the ordinary waiting room, this applies to the first peer
 * too — there is nobody inside yet, but nobody may join before the
 * host. The caller passes false for requireHostFirst when there is
 * no meeting (ad-hoc rooms never wait for a host).
 */
export function shouldWaitForHost(
  requireHostFirst: boolean,
  isOwner: boolean,
  ownerPresent: boolean,
): boolean {
  return requireHostFirst && !isOwner && !ownerPresent;
}

/**
 * Decide why a joiner waits (null = joins straight in). Host-first
 * wins over the ordinary waiting room: a peer parked for the host is
 * auto-admitted when the owner joins, while an "admission" waiter
 * still needs a moderator. The first-peer bypass of the ordinary
 * rule does not apply to host-first waiting.
 */
export function resolveWaitingReason(args: {
  requireHostFirst: boolean;
  isOwner: boolean;
  ownerPresent: boolean;
  meetingFound: boolean;
  roomLocked: boolean;
  roomHasPeers: boolean;
}): WaitingReason | null {
  if (shouldWaitForHost(args.requireHostFirst, args.isOwner, args.ownerPresent)) return "host";
  if (
    args.roomHasPeers &&
    !args.isOwner &&
    requiresWaitingRoom(args.meetingFound, args.roomLocked)
  ) {
    return "admission";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Duplicate sessions (preventDuplicates)
// ---------------------------------------------------------------------------

/**
 * Decide whether a joiner is a duplicate session: the meeting blocks
 * duplicates, the joiner is signed in, and a peer or a waiting socket
 * with the same user id is already in the room. The handler computes
 * the two presence flags itself (Room.hasPeerWithUserId, and
 * isUserIdWaiting on the waiting list) with its own socket id
 * excluded, so a socket re-emitting join-room is never a duplicate
 * of itself; guests (no user id) and ad-hoc rooms (no meeting, so
 * the flag is false) are never duplicates. A rejoin after a real
 * disconnect works because the old peer/waiter is gone by then.
 */
export function isDuplicateJoin(args: {
  preventDuplicates: boolean;
  userId?: string;
  peerWithSameUserId: boolean;
  waiterWithSameUserId: boolean;
}): boolean {
  if (!args.preventDuplicates) return false;
  if (!args.userId) return false;
  return args.peerWithSameUserId || args.waiterWithSameUserId;
}

// ---------------------------------------------------------------------------
// Polls (Live Classroom)
// ---------------------------------------------------------------------------

/** A poll question is 1-200 chars; each option 1-100 chars; 2-5 options. */
export const POLL_QUESTION_MAX_LENGTH = 200;
export const POLL_OPTION_MAX_LENGTH = 100;
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 5;

export function isValidPollQuestion(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length >= 1 &&
    value.trim().length <= POLL_QUESTION_MAX_LENGTH
  );
}

/**
 * Returns the trimmed options when the value is a valid option list
 * (2-5 options, each 1-100 chars after trimming), else null.
 */
export function sanitizePollOptions(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (value.length < POLL_MIN_OPTIONS || value.length > POLL_MAX_OPTIONS) return null;
  const options: string[] = [];
  for (const option of value) {
    if (typeof option !== "string") return null;
    const trimmed = option.trim();
    if (trimmed.length < 1 || trimmed.length > POLL_OPTION_MAX_LENGTH) return null;
    options.push(trimmed);
  }
  return options;
}

export function isValidPollOptions(value: unknown): boolean {
  return sanitizePollOptions(value) !== null;
}

export function isValidPollOptionIndex(value: unknown, optionCount: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < optionCount
  );
}

/** Poll timer: 10 seconds to 1 hour. Shorter would race the broadcast;
 *  longer belongs to a scheduled end, not a poll. */
export const POLL_DURATION_MIN_SECONDS = 10;
export const POLL_DURATION_MAX_SECONDS = 3600;

export function isValidPollDurationSeconds(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= POLL_DURATION_MIN_SECONDS &&
    value <= POLL_DURATION_MAX_SECONDS
  );
}

/** Epoch-ms a poll with this duration ends, from a given now. Pure, so
 *  the timer math is unit-testable without a Room. */
export function pollEndsAt(durationSeconds: number, now: number): number {
  return now + durationSeconds * 1000;
}

/**
 * A multi-choice vote: a non-empty array of distinct option indexes,
 * each an integer in range. Duplicates would double-count one voter
 * on one option, so they are rejected, not deduped.
 */
export function isValidPollOptionIndices(value: unknown, optionCount: number): value is number[] {
  if (!Array.isArray(value) || value.length < 1) return false;
  for (const index of value) {
    if (!isValidPollOptionIndex(index, optionCount)) return false;
  }
  return new Set(value).size === value.length;
}

/**
 * Quiz validation. Returns the ack error, or null when the quiz
 * fields are fine. correctOptionIndex is required exactly when
 * isQuiz is true, must be a valid option index, and a quiz is
 * single-choice only, so it can never combine with allowMultiple.
 * When isQuiz is absent it is treated as false.
 */
export function quizPollError(
  isQuiz: unknown,
  correctOptionIndex: unknown,
  optionCount: number,
  allowMultiple: boolean,
): string | null {
  if (isQuiz === undefined) return null;
  if (typeof isQuiz !== "boolean") return "isQuiz must be a boolean";
  if (!isQuiz) return null;
  if (allowMultiple) {
    return "quiz polls are single-choice only: isQuiz cannot be combined with allowMultiple";
  }
  if (!isValidPollOptionIndex(correctOptionIndex, optionCount)) {
    return "correctOptionIndex must be a valid option index";
  }
  return null;
}

/**
 * set-participation validation. Returns the ack error, or null when
 * the patch is fine: at least one flag present, each present flag a
 * boolean. Absent flags are left unchanged by the Room.
 */
export function participationPatchError(
  reactionsEnabled: unknown,
  pollVotingEnabled: unknown,
): string | null {
  if (reactionsEnabled === undefined && pollVotingEnabled === undefined) {
    return "at least one of reactionsEnabled or pollVotingEnabled is required";
  }
  if (reactionsEnabled !== undefined && typeof reactionsEnabled !== "boolean") {
    return "reactionsEnabled must be a boolean";
  }
  if (pollVotingEnabled !== undefined && typeof pollVotingEnabled !== "boolean") {
    return "pollVotingEnabled must be a boolean";
  }
  return null;
}

/** Poll ids are the server-generated UUIDs from create-poll. */
export function isValidPollId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** May create a poll: host, co-host or teacher — same set as canModerate. */
export function canCreatePoll(role: ClassroomRole): boolean {
  return canModerate(role);
}

/** One voter's picks, normalised: a single-choice vote is one index,
 *  a multi-choice vote is the array they picked. */
function pollVoteIndices(vote: number | number[]): number[] {
  return Array.isArray(vote) ? vote : [vote];
}

/**
 * Live tallies for a poll: counts[v] is how many votes option v has.
 * Votes for an out-of-range option (impossible through the handlers,
 * which validate first) are ignored rather than crashing the count.
 */
export function tallyPollVotes(
  votes: ReadonlyMap<string, number | number[]>,
  optionCount: number,
): number[] {
  const counts: number[] = [];
  for (let i = 0; i < optionCount; i++) counts.push(0);
  for (const vote of votes.values()) {
    for (const optionIndex of pollVoteIndices(vote)) {
      if (Number.isInteger(optionIndex) && optionIndex >= 0 && optionIndex < optionCount) {
        counts[optionIndex] += 1;
      }
    }
  }
  return counts;
}

/**
 * Per-option voter names, in vote order, for a non-anonymous poll.
 * nameOf maps a voter socket id to their display name; a voter whose
 * name cannot be resolved (they left mid-poll) is skipped. Anonymous
 * polls never call this — their views carry counts only.
 */
export function votersByOption(
  votes: ReadonlyMap<string, number | number[]>,
  optionCount: number,
  nameOf: (socketId: string) => string | undefined,
): string[][] {
  const voters: string[][] = [];
  for (let i = 0; i < optionCount; i++) voters.push([]);
  for (const [socketId, vote] of votes) {
    const name = nameOf(socketId);
    if (!name) continue;
    // A multi-choice voter appears under every option they picked.
    for (const optionIndex of pollVoteIndices(vote)) {
      if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= optionCount) continue;
      voters[optionIndex].push(name);
    }
  }
  return voters;
}

// ---------------------------------------------------------------------------
// Private chat (1:1 direct messages)
// ---------------------------------------------------------------------------

/** Private-message text, same limit as room chat (1-1000 chars). */
export const PRIVATE_MESSAGE_MAX_CHARS = 1000;

/**
 * Trim and cap private-message text, mirroring the room chat-message
 * handler (which trims and slices to 1000 chars). Returns "" for a
 * non-string or an empty/whitespace-only value, which the handler
 * rejects as an empty message.
 */
export function cleanPrivateMessageText(text: unknown): string {
  if (typeof text !== "string") return "";
  return text.trim().slice(0, PRIVATE_MESSAGE_MAX_CHARS);
}

/** The recipient of a private message: a non-empty socket id. Whether
 *  that socket is a peer of the sender's room is checked against the
 *  room in the handler, not here. */
export function isValidPrivateMessageTarget(toSocketId: unknown): toSocketId is string {
  return typeof toSocketId === "string" && toSocketId.length > 0;
}

// ---------------------------------------------------------------------------
// Whiteboard (Module 6, generalised: pages + elements)
// ---------------------------------------------------------------------------

/** Elements kept per page, in memory; the oldest is dropped past this cap. */
export const WHITEBOARD_MAX_ELEMENTS_PER_PAGE = 500;

/** Back-compat alias: the old per-room stroke cap was the same 500. */
export const WHITEBOARD_MAX_STROKES = 500;

/** The only stroke / shape / line / text colours, as hex values: black,
 *  red, blue, green, orange, purple. An allowlist (not a free hex regex)
 *  so a client cannot smuggle an arbitrary colour through. */
export const WHITEBOARD_COLORS = [
  "#000000",
  "#e03131",
  "#1971c2",
  "#2f9e44",
  "#f76707",
  "#7048e8",
] as const;

export type WhiteboardColor = (typeof WHITEBOARD_COLORS)[number];

/** Sticky-note colours, a separate small palette from the stroke
 *  colours: yellow, pink, green, blue. */
export const WHITEBOARD_STICKY_COLORS = [
  "#fff3bf",
  "#ffd6e8",
  "#d3f9d8",
  "#d0ebff",
] as const;

export type WhiteboardStickyColor = (typeof WHITEBOARD_STICKY_COLORS)[number];

export const WHITEBOARD_MIN_POINTS = 2;
export const WHITEBOARD_MAX_POINTS = 500;
export const WHITEBOARD_MIN_WIDTH = 1;
export const WHITEBOARD_MAX_WIDTH = 20;

/** Text on the board: 1-500 chars; a sticky note holds 1-200. */
export const WHITEBOARD_TEXT_MAX_LENGTH = 500;
export const WHITEBOARD_STICKY_TEXT_MAX_LENGTH = 200;

/** Text size, in points: 10-96. */
export const WHITEBOARD_TEXT_SIZE_MIN = 10;
export const WHITEBOARD_TEXT_SIZE_MAX = 96;

/** A page name is 1-40 chars after trimming. */
export const WHITEBOARD_PAGE_NAME_MAX_LENGTH = 40;

/** A PDF import creates at most 50 board pages. */
export const WHITEBOARD_PDF_MAX_PAGES = 50;

/** Eraser hit distance, in normalised canvas units: an eraser point
 *  within this of an element removes the whole element. */
export const WHITEBOARD_ERASE_THRESHOLD = 0.02;

/** Undo / redo stacks are capped per socket, so a long session cannot
 *  grow them without bound. */
export const WHITEBOARD_UNDO_STACK_MAX = 100;

/** One point, in normalised 0-1 canvas coordinates so different canvas
 *  sizes on different peers agree on where the stroke goes. */
export interface WhiteboardPoint {
  x: number;
  y: number;
}

/** Who made a board element: the peer who drew it. */
export interface WhiteboardAuthor {
  socketId: string;
  name: string;
}

/** One completed stroke. Kept for the old whiteboard-stroke path,
 *  which the Room still supports as a thin wrapper. */
export interface WhiteboardStroke {
  id: string;
  points: WhiteboardPoint[];
  color: string;
  width: number;
  by: { socketId: string; name: string };
  at: number;
}

/** One board element. Every element carries its page, its author and
 *  its creation time; the server assigns id, pageId, by and at, so a
 *  client payload never carries them. */
export interface WhiteboardStrokeElement {
  id: string;
  pageId: string;
  type: "stroke";
  points: WhiteboardPoint[];
  color: string;
  width: number;
  tool: "pen" | "marker";
  by: WhiteboardAuthor;
  at: number;
}

export interface WhiteboardShapeElement {
  id: string;
  pageId: string;
  type: "shape";
  shape: "rect" | "ellipse";
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  width: number;
  by: WhiteboardAuthor;
  at: number;
}

export interface WhiteboardLineElement {
  id: string;
  pageId: string;
  type: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
  by: WhiteboardAuthor;
  at: number;
}

export interface WhiteboardArrowElement {
  id: string;
  pageId: string;
  type: "arrow";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
  by: WhiteboardAuthor;
  at: number;
}

export interface WhiteboardTextElement {
  id: string;
  pageId: string;
  type: "text";
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
  by: WhiteboardAuthor;
  at: number;
}

export interface WhiteboardStickyElement {
  id: string;
  pageId: string;
  type: "sticky";
  x: number;
  y: number;
  text: string;
  color: string;
  by: WhiteboardAuthor;
  at: number;
}

export interface WhiteboardImageElement {
  id: string;
  pageId: string;
  type: "image";
  x: number;
  y: number;
  w: number;
  h: number;
  url: string;
  name?: string;
  by: WhiteboardAuthor;
  at: number;
}

/** A PDF page used as a page background. It has no x/y/w/h: it covers
 *  the whole page, and the client renders that PDF page from the URL
 *  with pdf.js. Created only by whiteboard-add-pdf, never by a client
 *  element payload. */
export interface WhiteboardPdfElement {
  id: string;
  pageId: string;
  type: "pdf";
  url: string;
  page: number;
  by: WhiteboardAuthor;
  at: number;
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

/** The client payload for one new element: the type payload without
 *  the server-assigned id, pageId, by and at. A pdf background is
 *  not in this union: clients cannot create one directly. */
export type WhiteboardElementInput =
  | { type: "stroke"; points: WhiteboardPoint[]; color: string; width: number; tool?: "pen" | "marker" }
  | { type: "shape"; shape: "rect" | "ellipse"; x: number; y: number; w: number; h: number; color: string; width: number }
  | { type: "line"; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { type: "arrow"; x1: number; y1: number; x2: number; y2: number; color: string; width: number }
  | { type: "text"; x: number; y: number; text: string; color: string; size: number }
  | { type: "sticky"; x: number; y: number; text: string; color: string }
  | { type: "image"; x: number; y: number; w: number; h: number; url: string; name?: string };

/** One board page: a name and its elements, in creation order. */
export interface WhiteboardPage {
  id: string;
  name: string;
  elements: WhiteboardElement[];
}

/** The short form the join ack and page events carry: id + name only. */
export interface WhiteboardPageSummary {
  id: string;
  name: string;
}

/** One undo step: the element a socket added, by page + id. The
 *  element itself is looked up on its page at undo time, so an
 *  element already erased or cleared is skipped, not resurrected. */
export interface WhiteboardUndoEntry {
  pageId: string;
  elementId: string;
}

/** One redo step: the whole removed element plus the index it sat
 *  at, so redo restores it at the same position. */
export interface WhiteboardRedoEntry {
  pageId: string;
  element: WhiteboardElement;
  index: number;
}

export function isValidWhiteboardPoint(value: unknown): value is WhiteboardPoint {
  if (typeof value !== "object" || value === null) return false;
  const point = value as { x?: unknown; y?: unknown };
  return (
    typeof point.x === "number" &&
    Number.isFinite(point.x) &&
    point.x >= 0 &&
    point.x <= 1 &&
    typeof point.y === "number" &&
    Number.isFinite(point.y) &&
    point.y >= 0 &&
    point.y <= 1
  );
}

export function isValidWhiteboardStrokePoints(points: unknown): points is WhiteboardPoint[] {
  if (!Array.isArray(points)) return false;
  if (points.length < WHITEBOARD_MIN_POINTS || points.length > WHITEBOARD_MAX_POINTS) return false;
  return points.every(isValidWhiteboardPoint);
}

export function isValidWhiteboardColor(color: unknown): color is WhiteboardColor {
  return typeof color === "string" && (WHITEBOARD_COLORS as readonly string[]).includes(color);
}

export function isValidWhiteboardWidth(width: unknown): width is number {
  return (
    typeof width === "number" &&
    Number.isFinite(width) &&
    width >= WHITEBOARD_MIN_WIDTH &&
    width <= WHITEBOARD_MAX_WIDTH
  );
}

/** The client payload for one completed stroke: points, colour, width. */
export function isValidWhiteboardStrokeInput(payload: unknown): boolean {
  if (typeof payload !== "object" || payload === null) return false;
  const input = payload as { points?: unknown; color?: unknown; width?: unknown };
  return (
    isValidWhiteboardStrokePoints(input.points) &&
    isValidWhiteboardColor(input.color) &&
    isValidWhiteboardWidth(input.width)
  );
}

/** Append one stroke, dropping the oldest past the 500-stroke cap.
 *  Pure, so it is unit-tested here and reused by the Room. */
export function appendWhiteboardStroke(
  strokes: WhiteboardStroke[],
  stroke: WhiteboardStroke,
): WhiteboardStroke[] {
  return [...strokes, stroke].slice(-WHITEBOARD_MAX_STROKES);
}

export function isValidWhiteboardTool(value: unknown): value is "pen" | "marker" {
  return value === "pen" || value === "marker";
}

export function isValidWhiteboardCoord(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

/** A rect / image span (w or h): finite, non-zero, at most 1 in
 *  magnitude. Negative spans are allowed in the payload and are
 *  normalised on commit (see normaliseWhiteboardRect). */
export function isValidWhiteboardSpan(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value !== 0 &&
    value >= -1 &&
    value <= 1
  );
}

export function isValidWhiteboardText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length >= 1 && value.trim().length <= maxLength;
}

export function isValidWhiteboardTextSize(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= WHITEBOARD_TEXT_SIZE_MIN &&
    value <= WHITEBOARD_TEXT_SIZE_MAX
  );
}

export function isValidWhiteboardStickyColor(color: unknown): color is WhiteboardStickyColor {
  return typeof color === "string" && (WHITEBOARD_STICKY_COLORS as readonly string[]).includes(color);
}

export function isValidWhiteboardPageId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function isValidWhiteboardPageName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length >= 1 &&
    value.trim().length <= WHITEBOARD_PAGE_NAME_MAX_LENGTH
  );
}

/** Trim a page name; fall back to the default when it is missing,
 *  blank or too long. The caller supplies the default (usually
 *  Page N for the next page number). */
export function sanitizeWhiteboardPageName(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > WHITEBOARD_PAGE_NAME_MAX_LENGTH) return fallback;
  return trimmed;
}

/** Default name for a new page: Page N, where N counts pages. */
export function defaultWhiteboardPageName(pageCount: number): string {
  return "Page " + (pageCount + 1);
}

/** Make a fresh empty page. */
export function createWhiteboardPage(id: string, name: string): WhiteboardPage {
  return { id, name, elements: [] };
}

/** A PDF import creates 1-50 board pages. */
export function isValidWhiteboardPdfPageCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= WHITEBOARD_PDF_MAX_PAGES
  );
}

/** A 1-based page number inside a PDF. The upper bound is the PDF's
 *  own page count, checked by the handler against pageCount. */
export function isValidWhiteboardPdfPage(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

/** An eraser drag is 1-500 points in 0-1 (a single tap erases too,
 *  so one point is enough, unlike a stroke which needs two). */
export function isValidWhiteboardErasePoints(points: unknown): points is WhiteboardPoint[] {
  if (!Array.isArray(points)) return false;
  if (points.length < 1 || points.length > WHITEBOARD_MAX_POINTS) return false;
  return points.every(isValidWhiteboardPoint);
}

/** Normalise a rect: negative w/h flip the origin so w and h come
 *  out positive. A client dragging up-left sends a negative span;
 *  the stored element always has a positive one. */
export function normaliseWhiteboardRect(
  x: number,
  y: number,
  w: number,
  h: number,
): { x: number; y: number; w: number; h: number } {
  const nx = w < 0 ? x + w : x;
  const ny = h < 0 ? y + h : y;
  return { x: nx, y: ny, w: Math.abs(w), h: Math.abs(h) };
}

export type WhiteboardElementInputResult =
  | { ok: true; input: WhiteboardElementInput }
  | { ok: false; error: string };

/**
 * Validate one client element payload (no id/by/at: the server
 * assigns those) and normalise it: rect/image spans are flipped
 * positive, text is trimmed, and a stroke without a tool is a pen
 * stroke. Returns the first problem as an error string, or the
 * normalised input. A pdf payload is rejected here: pdf backgrounds
 * are created only by whiteboard-add-pdf.
 */
export function parseWhiteboardElementInput(payload: unknown): WhiteboardElementInputResult {
  if (typeof payload !== "object" || payload === null) {
    return { ok: false, error: "element is required" };
  }
  const input = payload as Record<string, unknown>;
  switch (input.type) {
    case "stroke": {
      if (!isValidWhiteboardStrokePoints(input.points)) {
        return { ok: false, error: "stroke needs 2-500 points in 0-1" };
      }
      if (!isValidWhiteboardColor(input.color)) {
        return { ok: false, error: "stroke colour must be one of the allowlisted colours" };
      }
      if (!isValidWhiteboardWidth(input.width)) {
        return { ok: false, error: "stroke width must be 1-20" };
      }
      if (input.tool !== undefined && !isValidWhiteboardTool(input.tool)) {
        return { ok: false, error: "stroke tool must be pen or marker" };
      }
      return {
        ok: true,
        input: {
          type: "stroke",
          points: input.points as WhiteboardPoint[],
          color: input.color as string,
          width: input.width as number,
          tool: (input.tool as "pen" | "marker" | undefined) ?? "pen",
        },
      };
    }
    case "shape": {
      if (input.shape !== "rect" && input.shape !== "ellipse") {
        return { ok: false, error: "shape must be rect or ellipse" };
      }
      if (!isValidWhiteboardCoord(input.x) || !isValidWhiteboardCoord(input.y)) {
        return { ok: false, error: "shape x and y must be in 0-1" };
      }
      if (!isValidWhiteboardSpan(input.w) || !isValidWhiteboardSpan(input.h)) {
        return { ok: false, error: "shape w and h must be non-zero and at most 1 in magnitude" };
      }
      if (!isValidWhiteboardColor(input.color)) {
        return { ok: false, error: "shape colour must be one of the allowlisted colours" };
      }
      if (!isValidWhiteboardWidth(input.width)) {
        return { ok: false, error: "shape width must be 1-20" };
      }
      const rect = normaliseWhiteboardRect(
        input.x as number,
        input.y as number,
        input.w as number,
        input.h as number,
      );
      return {
        ok: true,
        input: {
          type: "shape",
          shape: input.shape as "rect" | "ellipse",
          x: rect.x,
          y: rect.y,
          w: rect.w,
          h: rect.h,
          color: input.color as string,
          width: input.width as number,
        },
      };
    }
    case "line": {
      if (
        !isValidWhiteboardCoord(input.x1) ||
        !isValidWhiteboardCoord(input.y1) ||
        !isValidWhiteboardCoord(input.x2) ||
        !isValidWhiteboardCoord(input.y2)
      ) {
        return { ok: false, error: "line endpoints must be in 0-1" };
      }
      if (!isValidWhiteboardColor(input.color)) {
        return { ok: false, error: "line colour must be one of the allowlisted colours" };
      }
      if (!isValidWhiteboardWidth(input.width)) {
        return { ok: false, error: "line width must be 1-20" };
      }
      return {
        ok: true,
        input: {
          type: "line",
          x1: input.x1 as number,
          y1: input.y1 as number,
          x2: input.x2 as number,
          y2: input.y2 as number,
          color: input.color as string,
          width: input.width as number,
        },
      };
    }
    case "arrow": {
      if (
        !isValidWhiteboardCoord(input.x1) ||
        !isValidWhiteboardCoord(input.y1) ||
        !isValidWhiteboardCoord(input.x2) ||
        !isValidWhiteboardCoord(input.y2)
      ) {
        return { ok: false, error: "arrow endpoints must be in 0-1" };
      }
      if (!isValidWhiteboardColor(input.color)) {
        return { ok: false, error: "arrow colour must be one of the allowlisted colours" };
      }
      if (!isValidWhiteboardWidth(input.width)) {
        return { ok: false, error: "arrow width must be 1-20" };
      }
      return {
        ok: true,
        input: {
          type: "arrow",
          x1: input.x1 as number,
          y1: input.y1 as number,
          x2: input.x2 as number,
          y2: input.y2 as number,
          color: input.color as string,
          width: input.width as number,
        },
      };
    }
    case "text": {
      if (!isValidWhiteboardCoord(input.x) || !isValidWhiteboardCoord(input.y)) {
        return { ok: false, error: "text x and y must be in 0-1" };
      }
      if (!isValidWhiteboardText(input.text, WHITEBOARD_TEXT_MAX_LENGTH)) {
        return { ok: false, error: "text must be 1-500 characters" };
      }
      if (!isValidWhiteboardColor(input.color)) {
        return { ok: false, error: "text colour must be one of the allowlisted colours" };
      }
      if (!isValidWhiteboardTextSize(input.size)) {
        return { ok: false, error: "text size must be 10-96" };
      }
      return {
        ok: true,
        input: {
          type: "text",
          x: input.x as number,
          y: input.y as number,
          text: (input.text as string).trim(),
          color: input.color as string,
          size: input.size as number,
        },
      };
    }
    case "sticky": {
      if (!isValidWhiteboardCoord(input.x) || !isValidWhiteboardCoord(input.y)) {
        return { ok: false, error: "sticky x and y must be in 0-1" };
      }
      if (!isValidWhiteboardText(input.text, WHITEBOARD_STICKY_TEXT_MAX_LENGTH)) {
        return { ok: false, error: "sticky text must be 1-200 characters" };
      }
      if (!isValidWhiteboardStickyColor(input.color)) {
        return { ok: false, error: "sticky colour must be one of the four sticky colours" };
      }
      return {
        ok: true,
        input: {
          type: "sticky",
          x: input.x as number,
          y: input.y as number,
          text: (input.text as string).trim(),
          color: input.color as string,
        },
      };
    }
    case "image": {
      if (!isValidWhiteboardCoord(input.x) || !isValidWhiteboardCoord(input.y)) {
        return { ok: false, error: "image x and y must be in 0-1" };
      }
      if (!isValidWhiteboardSpan(input.w) || !isValidWhiteboardSpan(input.h)) {
        return { ok: false, error: "image w and h must be non-zero and at most 1 in magnitude" };
      }
      if (!isBoardFileUrl(input.url)) {
        return { ok: false, error: "image url must be a board-file url" };
      }
      const rect = normaliseWhiteboardRect(
        input.x as number,
        input.y as number,
        input.w as number,
        input.h as number,
      );
      const name = typeof input.name === "string" ? input.name.trim().slice(0, 100) : "";
      const imageInput: {
        type: "image";
        x: number;
        y: number;
        w: number;
        h: number;
        url: string;
        name?: string;
      } = {
        type: "image",
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
        url: input.url as string,
      };
      if (name) imageInput.name = name;
      return { ok: true, input: imageInput };
    }
    case "pdf":
      return { ok: false, error: "pdf backgrounds are created by whiteboard-add-pdf" };
    default:
      return { ok: false, error: "unknown element type" };
  }
}

/** Build the stored element from a parsed client input, assigning
 *  the server-side id, page, author and timestamp. */
export function buildWhiteboardElement(
  input: WhiteboardElementInput,
  id: string,
  pageId: string,
  by: WhiteboardAuthor,
  at: number,
): WhiteboardElement {
  switch (input.type) {
    case "stroke":
      // The input tool is optional (parse defaults it to pen), but
      // the stored element requires one: fill it in here.
      return { ...input, tool: input.tool ?? "pen", id, pageId, by, at };
    case "shape":
      return { ...input, id, pageId, by, at };
    case "line":
      return { ...input, id, pageId, by, at };
    case "arrow":
      return { ...input, id, pageId, by, at };
    case "text":
      return { ...input, id, pageId, by, at };
    case "sticky":
      return { ...input, id, pageId, by, at };
    case "image":
      return { ...input, id, pageId, by, at };
  }
}

// ---------------------------------------------------------------------------
// Board files (whiteboard images + PDFs)
// ---------------------------------------------------------------------------

/** One board file, at most 10 MB. Board files are images and PDFs
 *  only: they are placed on the whiteboard, never rendered as chat. */
export const BOARD_FILE_MAX_BYTES = 10 * 1024 * 1024;

/** Allowlist by MIME type, deny-by-default: images plus PDF only. */
export const ALLOWED_BOARD_FILE_MIMES: readonly string[] = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/pdf",
];

export function isAllowedBoardFileMime(mime: unknown): mime is string {
  return typeof mime === "string" && (ALLOWED_BOARD_FILE_MIMES as readonly string[]).includes(mime);
}

export function isValidBoardFileSize(size: unknown): size is number {
  return typeof size === "number" && size > 0 && size <= BOARD_FILE_MAX_BYTES;
}

/** Stored board-file ids are exactly a UUID plus a short extension,
 *  the same shape as chat-file ids. */
export function isSafeBoardFileId(id: unknown): id is string {
  return typeof id === "string" && /^[0-9a-f-]{36}\.[a-z0-9]{1,10}$/.test(id);
}

/** Public URL prefix for board files, as the browser requests them
 *  (the gateway strips /api/media before forwarding). */
export const BOARD_FILE_URL_PREFIX = "/api/media/board-files";

/** An element image / pdf url must name a board file by its public
 *  URL, never an arbitrary remote URL: the client cannot smuggle in
 *  an image the server never vetted. */
export function isBoardFileUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!value.startsWith(BOARD_FILE_URL_PREFIX + "/")) return false;
  return isSafeBoardFileId(value.slice(BOARD_FILE_URL_PREFIX.length + 1));
}

/**
 * CORS headers for a file download (board or chat). The browser fetches
 * these cross-origin (frontend :5173, gateway :3000), and anonymous
 * image loads plus pdf.js fetches need Access-Control-Allow-Origin or
 * the load fails and any canvas the file is drawn to stays tainted.
 * The origin is the configured frontend origin (the same value the
 * socket.io CORS and the gateway cors middleware use); the proof query
 * still gates the download, so this opens nothing new. An empty origin
 * sets no header rather than sending an invalid one.
 */
export function fileDownloadCorsHeaders(origin: string): Record<string, string> {
  if (typeof origin !== "string" || origin.trim() === "") return {};
  return { "Access-Control-Allow-Origin": origin };
}

// ---------------------------------------------------------------------------
// Whiteboard eraser, element lists and drawing gate
// ---------------------------------------------------------------------------

/** May draw on the board: moderators always; students only while
 *  drawing is enabled. */
export function isWhiteboardDrawingAllowed(
  role: ClassroomRole,
  drawingEnabled: boolean,
): boolean {
  return canModerate(role) || drawingEnabled;
}

/** Distance from a point to a line segment, in normalised units. */
export function distancePointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 0) {
    t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
    if (t < 0) t = 0;
    if (t > 1) t = 1;
  }
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/** Bounding box of one element, in normalised units. A stroke spans
 *  its points; a pdf background covers the whole page (it has no
 *  x/y/w/h of its own), so any eraser point hits it. */
export function whiteboardElementBBox(
  element: WhiteboardElement,
): { x: number; y: number; w: number; h: number } {
  switch (element.type) {
    case "stroke": {
      let minX = 1;
      let minY = 1;
      let maxX = 0;
      let maxY = 0;
      for (const p of element.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }
    case "shape":
    case "image":
      return { x: element.x, y: element.y, w: element.w, h: element.h };
    case "line":
    case "arrow": {
      const minX = Math.min(element.x1, element.x2);
      const minY = Math.min(element.y1, element.y2);
      return {
        x: minX,
        y: minY,
        w: Math.max(element.x1, element.x2) - minX,
        h: Math.max(element.y1, element.y2) - minY,
      };
    }
    case "text":
    case "sticky":
      // No measured size on the server: a text block is treated as a
      // small box around its anchor point (about 20 percent of the
      // canvas wide, 6 percent tall), expanded by the threshold.
      return { x: element.x, y: element.y, w: 0.2, h: 0.06 };
    case "pdf":
      return { x: 0, y: 0, w: 1, h: 1 };
  }
}

function pointInExpandedBBox(
  point: WhiteboardPoint,
  box: { x: number; y: number; w: number; h: number },
  threshold: number,
): boolean {
  return (
    point.x >= box.x - threshold &&
    point.x <= box.x + box.w + threshold &&
    point.y >= box.y - threshold &&
    point.y <= box.y + box.h + threshold
  );
}

/**
 * True when any eraser point hits this element. Whole elements are
 * removed, never partial paths. Strokes, lines and arrows are hit by
 * closeness to their segments; shapes, text, stickies and images by
 * their bounding box expanded by the threshold; a pdf background
 * covers the whole page, so any eraser point hits it.
 */
export function isWhiteboardElementHit(
  element: WhiteboardElement,
  points: WhiteboardPoint[],
  threshold: number = WHITEBOARD_ERASE_THRESHOLD,
): boolean {
  switch (element.type) {
    case "stroke": {
      for (const point of points) {
        for (let i = 0; i + 1 < element.points.length; i++) {
          const a = element.points[i];
          const b = element.points[i + 1];
          if (distancePointToSegment(point.x, point.y, a.x, a.y, b.x, b.y) <= threshold) {
            return true;
          }
        }
      }
      return false;
    }
    case "line":
    case "arrow": {
      for (const point of points) {
        if (
          distancePointToSegment(point.x, point.y, element.x1, element.y1, element.x2, element.y2) <= threshold
        ) {
          return true;
        }
      }
      return false;
    }
    default: {
      const box = whiteboardElementBBox(element);
      for (const point of points) {
        if (pointInExpandedBBox(point, box, threshold)) return true;
      }
      return false;
    }
  }
}

/**
 * Ids the eraser removes: elements hit by any eraser point that the
 * caller may erase. A student erases only their own elements; a
 * moderator may erase anyone's. Order follows the element list.
 */
export function filterErasableElements(
  elements: WhiteboardElement[],
  points: WhiteboardPoint[],
  callerSocketId: string,
  isModerator: boolean,
  threshold: number = WHITEBOARD_ERASE_THRESHOLD,
): string[] {
  const removed: string[] = [];
  for (const element of elements) {
    if (!isModerator && element.by.socketId !== callerSocketId) continue;
    if (isWhiteboardElementHit(element, points, threshold)) removed.push(element.id);
  }
  return removed;
}

/** Append one element, dropping the oldest past the per-page cap.
 *  Pure, so it is unit-tested here and reused by the Room. */
export function appendWhiteboardElement(
  elements: WhiteboardElement[],
  element: WhiteboardElement,
): WhiteboardElement[] {
  return [...elements, element].slice(-WHITEBOARD_MAX_ELEMENTS_PER_PAGE);
}

/** Remove elements by id. Returns the survivors plus the ids that
 *  were actually present. */
export function removeWhiteboardElements(
  elements: WhiteboardElement[],
  ids: string[],
): { elements: WhiteboardElement[]; removedIds: string[] } {
  const wanted = new Set(ids);
  const kept: WhiteboardElement[] = [];
  const removedIds: string[] = [];
  for (const element of elements) {
    if (wanted.has(element.id)) removedIds.push(element.id);
    else kept.push(element);
  }
  return { elements: kept, removedIds };
}

/** Find one element across pages: the page, the element and its
 *  index on that page (the index is what redo restores). */
export function findWhiteboardElement(
  pages: WhiteboardPage[],
  pageId: string,
  elementId: string,
): { page: WhiteboardPage; element: WhiteboardElement; index: number } | null {
  for (const page of pages) {
    if (page.id !== pageId) continue;
    for (let i = 0; i < page.elements.length; i++) {
      if (page.elements[i].id === elementId) {
        return { page, element: page.elements[i], index: i };
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Recording (Module 6)
// ---------------------------------------------------------------------------

/**
 * Room id as it may appear in a recording filename: only letters,
 * digits, dash and underscore (max 40 chars), so a hostile room id
 * can never smuggle a path separator into RECORDINGS_DIR. Falls
 * back to "room" when nothing safe remains.
 */
export function sanitizeRecordingRoomId(roomId: string): string {
  const safe = roomId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  return safe.length > 0 ? safe : "room";
}

/**
 * Server-built recording filename: sanitized room id + UTC timestamp
 * + .mp4. Never built from user input beyond the sanitized room id.
 */
export function buildRecordingFileName(roomId: string, startedAt: number): string {
  const stamp = new Date(startedAt).toISOString().replace(/:/g, "-").replace(/\./g, "-");
  return sanitizeRecordingRoomId(roomId) + "-" + stamp + ".mp4";
}

/** Recording record ids are the server-generated UUIDs from stop-recording. */
export function isSafeRecordingId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)
  );
}

/** A download filename is accepted only when it looks exactly like a
 *  server-built recording name (one .mp4, no path, no double extension). */
export function isSafeRecordingFileName(name: unknown): name is string {
  return typeof name === "string" && /^[A-Za-z0-9_-]+\.mp4$/.test(name);
}

/** Recording is host-only to start (stopping is the same host check
 *  in the handler — the starter is not tracked separately). */
export function canStartRecording(role: ClassroomRole): boolean {
  return role === "host";
}

// ---------------------------------------------------------------------------
// Attendance reports (Module 6)
// ---------------------------------------------------------------------------

/** One join session of one peer. A peer who leaves and rejoins gets a
 *  second row — every join is recorded separately, never merged. */
export interface AttendanceRow {
  socketId: string;
  name: string;
  /** auth-service user id, when the peer joined signed in */
  userId?: string;
  /** epoch-ms the peer joined */
  joinedAt: number;
  /** epoch-ms the peer left; undefined while still in the room */
  leftAt?: number;
  /** ms in the room; set when the peer leaves */
  durationMs?: number;
}

/** One attendee line in the finished report: one row per join session. */
export interface AttendanceAttendee {
  name: string;
  userId?: string;
  joinedAt: number;
  leftAt: number;
  durationMs: number;
  /** how many separate join sessions this person had in the meeting
   *  (same userId, or same name for guests); 1 for a single stay */
  joinCount: number;
}

/**
 * The finished report for one room. `meetingId` is the meeting code
 * for a scheduled meeting, null for an ad-hoc room. `qualitySummary`
 * is opaque: the quality-analytics worker writes its end-of-meeting
 * summary here and this module passes it through untouched.
 */
export interface AttendanceReport {
  meetingId: string | null;
  roomId: string;
  startedAt: number;
  endedAt: number;
  attendees: AttendanceAttendee[];
  qualitySummary?: unknown;
}

/** Duration of one stay, never negative (clock skew guard). */
export function attendanceDurationMs(joinedAt: number, leftAt: number): number {
  return Math.max(0, leftAt - joinedAt);
}

/**
 * Turn raw join rows into finished attendee lines. Rows still open at
 * `endedAt` (peers still in the room when it closed) are closed at
 * `endedAt`. `joinCount` counts every session by the same identity —
 * the userId when signed in, otherwise the display name.
 */
export function finalizeAttendanceRows(
  rows: AttendanceRow[],
  endedAt: number,
): AttendanceAttendee[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = row.userId ? "u:" + row.userId : "n:" + row.name;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return rows.map((row) => {
    const leftAt = row.leftAt ?? endedAt;
    const key = row.userId ? "u:" + row.userId : "n:" + row.name;
    const attendee: AttendanceAttendee = {
      name: row.name,
      joinedAt: row.joinedAt,
      leftAt,
      durationMs: attendanceDurationMs(row.joinedAt, leftAt),
      joinCount: counts.get(key) ?? 1,
    };
    if (row.userId) attendee.userId = row.userId;
    return attendee;
  });
}

/** Build the finished report for a room from its raw join rows. */
export function buildAttendanceReport(
  meetingId: string | null,
  roomId: string,
  startedAt: number,
  endedAt: number,
  rows: AttendanceRow[],
  qualitySummary?: unknown,
): AttendanceReport {
  const report: AttendanceReport = {
    meetingId,
    roomId,
    startedAt,
    endedAt,
    attendees: finalizeAttendanceRows(rows, endedAt),
  };
  if (qualitySummary !== undefined) report.qualitySummary = qualitySummary;
  return report;
}

// ---------------------------------------------------------------------------
// Quality analytics (Module 6)
// ---------------------------------------------------------------------------

/**
 * End-of-meeting quality summary. Each client samples its own
 * mediasoup stats every 5s (own outbound + each peer's inbound as
 * seen by that client) and, on leave, sends its averaged view as a
 * `quality-report`. The server keeps one view per sender and merges
 * them: a peer's own view of itself (its outbound send quality) wins
 * over observers' inbound views of that peer, and a peer who left
 * without reporting (crashed tab) still appears from an observer's
 * view. The merged summary is stored on the room with
 * setQualitySummary and rides into the attendance report untouched
 * as its opaque `qualitySummary` field.
 */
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

/** At most 50 peers in one report — far above any classroom. */
export const QUALITY_MAX_PEERS = 50;
/** Sanity caps for one averaged row: no real call exceeds these. */
export const QUALITY_MAX_BITRATE_KBPS = 100_000;
export const QUALITY_MAX_LOSS_PCT = 100;
export const QUALITY_MAX_JITTER_MS = 10_000;
export const QUALITY_MAX_RTT_MS = 10_000;
export const QUALITY_MAX_SAMPLES = 100_000;

function isQualityNumber(value: unknown, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max;
}

function isValidQualityPeerAverage(value: unknown): value is QualityPeerAverage {
  if (typeof value !== "object" || value === null) return false;
  const peer = value as {
    socketId?: unknown;
    name?: unknown;
    avgBitrateKbps?: unknown;
    avgPacketLossPct?: unknown;
    avgJitterMs?: unknown;
    avgRttMs?: unknown;
    samples?: unknown;
  };
  if (!isValidSocketId(peer.socketId)) return false;
  if (typeof peer.name !== "string" || peer.name.trim().length < 1 || peer.name.length > 100) {
    return false;
  }
  if (peer.avgBitrateKbps !== undefined && !isQualityNumber(peer.avgBitrateKbps, QUALITY_MAX_BITRATE_KBPS)) {
    return false;
  }
  if (peer.avgPacketLossPct !== undefined && !isQualityNumber(peer.avgPacketLossPct, QUALITY_MAX_LOSS_PCT)) {
    return false;
  }
  if (peer.avgJitterMs !== undefined && !isQualityNumber(peer.avgJitterMs, QUALITY_MAX_JITTER_MS)) {
    return false;
  }
  if (peer.avgRttMs !== undefined && !isQualityNumber(peer.avgRttMs, QUALITY_MAX_RTT_MS)) {
    return false;
  }
  if (
    typeof peer.samples !== "number" ||
    !Number.isInteger(peer.samples) ||
    peer.samples < 1 ||
    peer.samples > QUALITY_MAX_SAMPLES
  ) {
    return false;
  }
  return true;
}

/** A client `quality-report` payload: a sampledAt timestamp plus 1-50 averaged peer rows. */
export function isValidQualityReport(payload: unknown): payload is QualitySummary {
  if (typeof payload !== "object" || payload === null) return false;
  const report = payload as { sampledAt?: unknown; peers?: unknown };
  if (typeof report.sampledAt !== "number" || !Number.isFinite(report.sampledAt) || report.sampledAt <= 0) {
    return false;
  }
  if (!Array.isArray(report.peers)) return false;
  if (report.peers.length < 1 || report.peers.length > QUALITY_MAX_PEERS) return false;
  return report.peers.every(isValidQualityPeerAverage);
}

/**
 * Return a cleaned copy of a valid quality report (trimmed names,
 * only the known fields), or null when the payload is invalid.
 * The handler stores the cleaned copy, never the raw payload.
 */
export function sanitizeQualityReport(payload: unknown): QualitySummary | null {
  if (!isValidQualityReport(payload)) return null;
  return {
    sampledAt: payload.sampledAt,
    peers: payload.peers.map((peer) => {
      const row: QualityPeerAverage = {
        socketId: peer.socketId,
        name: peer.name.trim(),
        samples: peer.samples,
      };
      if (peer.avgBitrateKbps !== undefined) row.avgBitrateKbps = peer.avgBitrateKbps;
      if (peer.avgPacketLossPct !== undefined) row.avgPacketLossPct = peer.avgPacketLossPct;
      if (peer.avgJitterMs !== undefined) row.avgJitterMs = peer.avgJitterMs;
      if (peer.avgRttMs !== undefined) row.avgRttMs = peer.avgRttMs;
      return row;
    }),
  };
}

/**
 * Merge every sender's view into one room summary. For each peer,
 * the entry from that peer's own report wins (its outbound view of
 * itself); otherwise the first observer's view is used, so a peer
 * who never reported still appears. sampledAt is the newest report
 * time. Undefined when no report carries any peer row.
 */
export function mergeQualitySummaries(
  reports: Array<{ senderSocketId: string; summary: QualitySummary }>,
): QualitySummary | undefined {
  const bySocketId = new Map<string, QualityPeerAverage>();
  const observers = new Map<string, QualityPeerAverage>();
  let sampledAt = 0;
  for (const report of reports) {
    if (report.summary.sampledAt > sampledAt) sampledAt = report.summary.sampledAt;
    for (const peer of report.summary.peers) {
      if (peer.socketId === report.senderSocketId) {
        bySocketId.set(peer.socketId, peer);
      } else if (!observers.has(peer.socketId)) {
        observers.set(peer.socketId, peer);
      }
    }
  }
  const peers: QualityPeerAverage[] = [];
  for (const [socketId, peer] of observers) {
    peers.push(bySocketId.get(socketId) ?? peer);
  }
  for (const [socketId, peer] of bySocketId) {
    if (!observers.has(socketId)) peers.push(peer);
  }
  if (peers.length === 0) return undefined;
  return { sampledAt, peers };
}

// ---------------------------------------------------------------------------
// Breakout rooms (Module 6)
// ---------------------------------------------------------------------------

/** A breakout session has 1-8 rooms. */
export const BREAKOUT_MIN_COUNT = 1;
export const BREAKOUT_MAX_COUNT = 8;

/** Broadcast text to all breakouts, same limit as room chat (1-1000 chars). */
export const BREAKOUT_BROADCAST_MAX_CHARS = 1000;

export function isValidBreakoutCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= BREAKOUT_MIN_COUNT &&
    value <= BREAKOUT_MAX_COUNT
  );
}

export function isValidBreakoutIndex(value: unknown, count: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < count
  );
}

/**
 * Breakout room id scheme: the main room id plus ":b" plus the 1-based
 * room number, e.g. main room "abc123" room 1 is "abc123:b1". Distinct
 * from the main room id by construction, and deterministic, so a
 * breakout room can be re-created by id if it emptied and closed.
 */
export function breakoutRoomId(mainRoomId: string, index: number): string {
  return mainRoomId + ":b" + (index + 1);
}

/** Display name for breakout room `index` (0-based). */
export function breakoutRoomName(index: number): string {
  return "Breakout " + (index + 1);
}

/**
 * Split `socketIds` evenly into `count` rooms: contiguous chunks whose
 * sizes differ by at most 1 (the first rooms take the remainder).
 * Pure, so it is unit-tested here and reused by create-breakouts.
 */
export function autoSplitBreakouts(socketIds: string[], count: number): string[][] {
  const rooms: string[][] = [];
  for (let i = 0; i < count; i++) rooms.push([]);
  if (socketIds.length === 0) return rooms;
  const base = Math.floor(socketIds.length / count);
  const extra = socketIds.length % count;
  let at = 0;
  for (let i = 0; i < count; i++) {
    const size = base + (i < extra ? 1 : 0);
    rooms[i] = socketIds.slice(at, at + size);
    at += size;
  }
  return rooms;
}

/**
 * Validate a manual assignment map (socketId -> breakout index):
 * every key must be a peer currently in the main room, every value an
 * in-range index. Assignments naming the host are invalid — the host
 * stays in the main room (see buildBreakoutAssignment). Returns the
 * assignment as a Map, or null when invalid.
 */
export function sanitizeBreakoutAssignments(
  value: unknown,
  peerSocketIds: string[],
  hostSocketId: string,
  count: number,
): Map<string, number> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const out = new Map<string, number>();
  for (const [socketId, index] of Object.entries(value as Record<string, unknown>)) {
    if (socketId === hostSocketId) return null;
    if (!peerSocketIds.includes(socketId)) return null;
    if (!isValidBreakoutIndex(index, count)) return null;
    out.set(socketId, index as number);
  }
  return out;
}

/**
 * Build the per-room member lists for a new breakout session. With no
 * assignments, every peer except the host is auto-split evenly (the
 * host stays in the main room). With assignments, only the assigned
 * peers move — everyone else stays in the main room.
 */
export function buildBreakoutAssignment(
  peerSocketIds: string[],
  hostSocketId: string,
  count: number,
  assignments?: Map<string, number> | null,
): string[][] {
  const rooms: string[][] = [];
  for (let i = 0; i < count; i++) rooms.push([]);
  if (!assignments) {
    const movers = peerSocketIds.filter((id) => id !== hostSocketId);
    const split = autoSplitBreakouts(movers, count);
    for (let i = 0; i < count; i++) rooms[i] = split[i];
    return rooms;
  }
  for (const [socketId, index] of assignments) {
    rooms[index].push(socketId);
  }
  return rooms;
}

/**
 * Trim and cap breakout broadcast text, mirroring the room chat-message
 * handler. Returns "" for a non-string or an empty/whitespace-only
 * value, which the handler rejects as an empty message.
 */
export function cleanBreakoutBroadcastText(text: unknown): string {
  if (typeof text !== "string") return "";
  return text.trim().slice(0, BREAKOUT_BROADCAST_MAX_CHARS);
}

/** Breakout room display names are 1-40 characters after trimming. */
export const BREAKOUT_NAME_MAX_CHARS = 40;

/**
 * Trim and cap a breakout room name, mirroring
 * cleanBreakoutBroadcastText. Returns "" for a non-string or an
 * empty/whitespace-only value, which the handler rejects as an
 * invalid name.
 */
export function cleanBreakoutRoomName(name: unknown): string {
  if (typeof name !== "string") return "";
  return name.trim().slice(0, BREAKOUT_NAME_MAX_CHARS);
}

/** A breakout session time limit is 1-180 minutes. */
export const BREAKOUT_MIN_DURATION_MINUTES = 1;
export const BREAKOUT_MAX_DURATION_MINUTES = 180;

export function isValidBreakoutDuration(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= BREAKOUT_MIN_DURATION_MINUTES &&
    value <= BREAKOUT_MAX_DURATION_MINUTES
  );
}

/**
 * Epoch-ms at which a session with `durationMinutes` ends. `now` is
 * injectable so the math is unit-testable.
 */
export function breakoutEndsAt(durationMinutes: number, now: number = Date.now()): number {
  return now + durationMinutes * 60000;
}

/**
 * Two breakout identities are the same peer when their auth user ids
 * match (signed in), or — for guests, who have no user id — when their
 * display names match. A signed-in peer never matches a guest by name
 * alone. Used to recognise a peer across the socket-id change of a
 * leave + re-join move, e.g. the host returning from a breakout visit.
 */
export function isSameBreakoutIdentity(
  a: { name: string; userId?: string },
  b: { name: string; userId?: string },
): boolean {
  if (a.userId !== undefined || b.userId !== undefined) {
    return a.userId !== undefined && a.userId === b.userId;
  }
  return a.name === b.name;
}

/**
 * Pure core of the move-to-main target check: where is the target
 * right now? `currentRoomId` is the room the target's socket is
 * currently in (undefined when it has none). "ok" when the target is
 * in a breakout — on the session roster, or physically in one of its
 * rooms (a roster miss after a re-join still counts: the roster is
 * refreshed on rejoin, but a same-name collision can leave it stale).
 */
export function classifyMoveToMainTarget(
  target: { inRoster: boolean; currentRoomId: string | undefined },
  mainRoomId: string,
  breakoutRoomIds: string[],
): "ok" | "already-in-main" | "not-in-breakout" {
  if (target.currentRoomId === mainRoomId) return "already-in-main";
  if (target.inRoster) return "ok";
  if (target.currentRoomId !== undefined && breakoutRoomIds.includes(target.currentRoomId)) return "ok";
  return "not-in-breakout";
}
