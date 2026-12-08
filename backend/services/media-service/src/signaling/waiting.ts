/**
 * Pure waiting-room list helpers (no socket.io, no mediasoup), so they
 * can be unit-tested without a running server: see tests/waiting.test.ts.
 * The Room class (mediasoup/room.ts) stores the list and the join payload
 * each waiting peer needs for admission; these helpers are the list
 * operations it uses.
 */

/**
 * Why a peer is parked in the waiting room: "host" when the meeting
 * requires the host to join first and the owner is not in the room
 * yet (auto-admitted when the owner joins), "admission" for the
 * ordinary waiting room (scheduled meeting, locked room).
 */
export type WaitingReason = "host" | "admission";

export interface WaitingPeerInfo {
  socketId: string;
  name: string;
  avatarUrl?: string;
  /** auth-service user id, when the peer joined with a valid JWT */
  userId?: string;
  /** when the peer asked to join (Date.now()) */
  requestedAt: number;
  /** why this peer is waiting — moderators see it in the list */
  reason: WaitingReason;
}

/**
 * Everything admission needs to complete the join server-side, saved
 * when the peer is parked in the waiting room: the display name and
 * avatar, the verified user id, the account role from their JWT, and
 * the meeting code they joined with (if any).
 */
export interface WaitingJoinPayload {
  name: string;
  avatarUrl?: string;
  userId?: string;
  tokenRole: "teacher" | "student";
  meetingId?: string;
  /** why this peer was parked — carried so admission keeps the reason */
  reason: WaitingReason;
}

/** Add a peer to the waiting list. A socket already waiting stays put (no duplicate). */
export function addWaitingPeer(list: WaitingPeerInfo[], peer: WaitingPeerInfo): WaitingPeerInfo[] {
  if (list.some((p) => p.socketId === peer.socketId)) return list;
  return [...list, peer];
}

/** Remove a peer from the waiting list. Removing a socket that is not waiting is a no-op. */
export function removeWaitingPeer(list: WaitingPeerInfo[], socketId: string): WaitingPeerInfo[] {
  return list.filter((p) => p.socketId !== socketId);
}

export function findWaitingPeer(list: WaitingPeerInfo[], socketId: string): WaitingPeerInfo | undefined {
  return list.find((p) => p.socketId === socketId);
}

/**
 * True when a waiting socket carries this auth-service user id.
 * `excludeSocketId` skips one socket — the joiner's own — so a
 * socket re-emitting join-room while it is already waiting is not
 * treated as a duplicate of itself. Guests carry no user id, so
 * callers must not call this with an undefined user id.
 */
export function isUserIdWaiting(
  list: WaitingPeerInfo[],
  userId: string,
  excludeSocketId?: string,
): boolean {
  return list.some((p) => p.userId === userId && p.socketId !== excludeSocketId);
}

/** The waiters parked for one reason — e.g. the "host" waiters the
 *  owner auto-admits on joining, while "admission" waiters stay put. */
export function waitingWithReason(list: WaitingPeerInfo[], reason: WaitingReason): WaitingPeerInfo[] {
  return list.filter((p) => p.reason === reason);
}
