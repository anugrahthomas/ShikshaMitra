import { randomUUID } from "node:crypto";
import type { Server as SocketServer, Socket } from "socket.io";
import type { types as ms } from "mediasoup";
import { WorkerManager } from "../mediasoup/worker.js";
import { Room } from "../mediasoup/room.js";
import { verifyAccessToken } from "../auth.js";
import {
  canSendReaction,
  isAllowedReaction,
  isSupportedSubtitlePair,
  isValidAudioChunk,
  isValidBooleanFlag,
  isValidHandRaise,
} from "./validation.js";
import { roomWantsTranslatedAudio, synthesizeSpeech, transcribeChunk } from "./subtitles.js";
import { cleanupRoomFiles } from "./chatFiles.js";
import { logger } from "../logger.js";

type Ack = (response: Record<string, unknown>) => void;

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Socket.io signaling protocol.
 *
 * Client → server (all acked with { ok, ... } | { ok: false, error }):
 *   join-room        { roomId, name?, avatarUrl?, token? } → { routerRtpCapabilities, producers[], peers[] }
 *     (token: auth-service JWT access token — verified when present,
 *      rejected when invalid; guests join without one)
 *     (each producer: { producerId, socketId, kind, name, source?, paused, avatarUrl? })
 *     (each peer: { socketId, name, avatarUrl? })
 *   create-transport { direction: 'send'|'recv' } → { id, iceParameters, iceCandidates, dtlsParameters }
 *   connect-transport{ transportId, dtlsParameters }
 *   produce          { transportId, kind, rtpParameters } → { producerId }
 *   consume          { transportId, producerId, rtpCapabilities } → { id, kind, rtpParameters }
 *   resume-consumer  { consumerId }
 *   pause-producer   { producerId }   (mute)
 *   resume-producer  { producerId }   (unmute)
 *   chat-message     { text }         (broadcast to room)
 *   (chat files go over HTTP instead — POST /chat-files with the file +
 *    roomId + socketId; the service broadcasts the same `chat-message`
 *    event with a `file` attachment. See signaling/chatFiles.ts.)
 *   reaction         { emoji }        (broadcast to room; emoji must be one of the 10 in REACTION_EMOJIS)
 *   hand-raise       { raised }       (broadcast to room; raised must be a boolean)
 *   translated-voice { on }           (listener wants translated audio clips)
 *   audio-chunk      { audio: Buffer, source, target } (live subtitle chunk; forwarded to the AI service; one per room at a time, "busy" while one is in flight)
 *   leave-room       {}
 *
 * Server → client:
 *   peer-joined      { socketId, name, avatarUrl? }
 *   peer-left        { socketId }
 *   new-producer     { producerId, socketId, kind, name, source?, avatarUrl? }
 *   producer-closed  { producerId }
 *   producer-paused  { producerId } / producer-resumed { producerId }
 *   consumer-closed  { consumerId, producerId }
 *   active-speaker   { producerId | null }
 *   chat-message     { socketId, name, text, at, file? } — file is
 *     { id, name, size, mime, url } when the message carries a file
 *   reaction         { socketId, name, emoji, at }
 *   hand-raise       { socketId, name, raised, at }
 *   subtitle         { id, socketId, name, original, translated, language, segments, source, target, at }
 *   subtitle-audio   { id, socketId, name, audio, at }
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

  async function getOrCreateRoom(roomId: string): Promise<Room> {
    let room = rooms.get(roomId);
    if (!room) {
      room = await Room.create(roomId, workers.next(), io);
      rooms.set(roomId, room);
      logger.info(`room created: ${roomId}`);
    }
    return room;
  }

  function roomOf(socket: Socket): Room | undefined {
    const roomId = socket.data.roomId as string | undefined;
    return roomId ? rooms.get(roomId) : undefined;
  }

  function leaveRoom(socket: Socket): void {
    translatedVoiceWants.delete(socket.id);
    const room = roomOf(socket);
    if (!room) return;
    const roomId = room.id;
    const remaining = room.removePeer(socket.id);
    socket.leave(roomId);
    socket.data.roomId = undefined;
    io.to(roomId).emit("peer-left", { socketId: socket.id });
    if (remaining === 0) {
      room.close();
      rooms.delete(roomId);
      // Last peer out: the call is over, delete the room's shared files.
      void cleanupRoomFiles(roomId);
      logger.info(`room closed (empty): ${roomId}`);
    }
  }

  io.on("connection", (socket) => {
    logger.info(`socket connected: ${socket.id}`);

    socket.on(
      "join-room",
      async (
        payload: { roomId?: string; name?: string; avatarUrl?: string; token?: string },
        ack: Ack,
      ) => {
        try {
          const roomId = payload?.roomId?.trim();
          if (!roomId) return ack({ ok: false, error: "roomId is required" });
          if (socket.data.roomId && socket.data.roomId !== roomId) leaveRoom(socket);

          // Optional authentication: a valid auth-service JWT attaches the
          // user id to the peer; an invalid one rejects the join outright.
          // Guests (no token) are still allowed in.
          let userId: string | undefined;
          if (typeof payload.token === "string" && payload.token.length > 0) {
            const verified = verifyAccessToken(payload.token);
            if (!verified) return ack({ ok: false, error: "invalid token" });
            userId = verified.sub;
          }

          const room = await getOrCreateRoom(roomId);
          const name = (payload.name ?? "Guest").slice(0, 40) || "Guest";
          const avatarUrl =
            typeof payload.avatarUrl === "string" && payload.avatarUrl.startsWith("http")
              ? payload.avatarUrl.slice(0, 500)
              : undefined;
          room.addPeer(socket.id, name, avatarUrl, userId);
          await socket.join(roomId);
          socket.data.roomId = roomId;

          socket.to(roomId).emit("peer-joined", { socketId: socket.id, name, avatarUrl });
          ack({
            ok: true,
            routerRtpCapabilities: room.router.rtpCapabilities,
            producers: room.getProducerList(socket.id),
            peers: room.getPeerList(),
          });
        } catch (err) {
          logger.error("join-room failed:", errMessage(err));
          ack({ ok: false, error: errMessage(err) });
        }
      },
    );

    socket.on("create-transport", async (payload: { direction?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        const direction = payload?.direction === "recv" ? "recv" : "send";
        const params = await room.createTransport(socket.id, direction);
        ack({ ok: true, ...params });
      } catch (err) {
        ack({ ok: false, error: errMessage(err) });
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
          ack({ ok: false, error: errMessage(err) });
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
          const kind = payload.kind === "video" ? "video" : "audio";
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
            source,
          });
          ack({ ok: true, producerId: producer.id });
        } catch (err) {
          logger.error("produce failed:", errMessage(err));
          ack({ ok: false, error: errMessage(err) });
        }
      },
    );

    socket.on("chat-message", (payload: { text?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        const text = (payload?.text ?? "").trim().slice(0, 1000);
        if (!text) return ack({ ok: false, error: "empty message" });
        const name =
          room.getPeerList().find((p) => p.socketId === socket.id)?.name ?? "Guest";
        io.to(room.id).emit("chat-message", {
          socketId: socket.id,
          name,
          text,
          at: Date.now(),
        });
        ack({ ok: true });
      } catch (err) {
        ack({ ok: false, error: errMessage(err) });
      }
    });

    socket.on("reaction", (payload: { emoji?: string }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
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
        ack({ ok: false, error: errMessage(err) });
      }
    });

    socket.on("hand-raise", (payload: { raised?: unknown }, ack: Ack) => {
      try {
        const room = roomOf(socket);
        if (!room) return ack({ ok: false, error: "not in a room" });
        if (!isValidHandRaise(payload?.raised)) {
          return ack({ ok: false, error: "raised must be a boolean" });
        }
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
        ack({ ok: false, error: errMessage(err) });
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
          ack({ ok: false, error: errMessage(err) });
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
        ack({ ok: false, error: errMessage(err) });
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
        ack({ ok: false, error: errMessage(err) });
      }
    };
    socket.on("pause-producer", pauseToggle(true));
    socket.on("resume-producer", pauseToggle(false));

    // Translated voice (Milestone 4): a listener opts in to Hindi audio
    // clips. The media-service only synthesizes when at least one peer
    // in the room has this on.
    socket.on("translated-voice", (payload: { on?: unknown }, ack: Ack) => {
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
            if (!result.original_text) {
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
          ack({ ok: false, error: errMessage(err) });
        }
      },
    );

    socket.on("leave-room", () => leaveRoom(socket));
    socket.on("disconnect", () => {
      logger.info(`socket disconnected: ${socket.id}`);
      leaveRoom(socket);
    });
  });

  return rooms;
}
