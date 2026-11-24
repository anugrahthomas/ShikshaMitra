import { types as ms } from "mediasoup";
import type { Server as SocketServer } from "socket.io";
import { config } from "../config.js";
import { logger } from "../logger.js";

const MEDIA_CODECS: ms.RtpCodecCapability[] = [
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
  transports: Map<string, ms.WebRtcTransport>;
  producers: Map<string, { producer: ms.Producer; transportId: string; source?: string }>;
  consumers: Map<string, { consumer: ms.Consumer; transportId: string }>;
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
  private audioObserver: ms.AudioLevelObserver;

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

  addPeer(socketId: string, name: string, avatarUrl?: string, userId?: string): void {
    if (!this.peers.has(socketId)) {
      this.peers.set(socketId, {
        name,
        avatarUrl,
        userId,
        transports: new Map(),
        producers: new Map(),
        consumers: new Map(),
      });
      logger.info(`room ${this.id}: peer joined ${name} (${socketId})`);
    }
  }

  getPeerList(): PeerInfo[] {
    return [...this.peers.entries()].map(([socketId, peer]) => ({
      socketId,
      name: peer.name,
      avatarUrl: peer.avatarUrl,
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
    const transport = peer.transports.get(transportId);
    if (!transport) throw new Error("transport not found");
    const producer = await transport.produce({ kind, rtpParameters, appData });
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
    this.peers.delete(socketId);
    logger.info(`room ${this.id}: peer left ${peer.name} (${socketId})`);
    return this.peers.size;
  }

  close(): void {
    try {
      this.router.close();
    } catch {
      /* already closed */
    }
    this.peers.clear();
  }
}
