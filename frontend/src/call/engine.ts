import { Device, types as mc } from "mediasoup-client";
import { io, type Socket } from "socket.io-client";
import type { AppDispatch } from "../store/index.ts";
import {
  callEnded,
  camChanged,
  chatMessageReceived,
  chatOpenChanged,
  handRaiseReceived,
  reactionReceived,
  subtitleReceived,
  subtitlesChanged,
  translatedVoiceChanged,
  translatedAudioPlaying,
  joinConnected,
  joinFailed,
  joinStarted,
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
  peerScreenStarted,
  peerScreenStopped,
  screenShareChanged,
  speakersUpdated,
} from "../store/callSlice.ts";
import { streamRegistry } from "./streams.ts";
import { SubtitleCapture } from "./subtitles.ts";
import { checkChatFile, chatFilesUploadUrl } from "./chatFiles.ts";
import type {
  ChatMessageIn,
  HandRaiseIn,
  ReactionIn,
  SubtitleIn,
  SubtitleAudioIn,
  ConsumeAck,
  JoinAck,
  MediaKind,
  PeerInfo,
  ServerProducerInfo,
  TransportParams,
} from "./protocol.ts";

const MEDIA_URL =
  (import.meta.env.VITE_MEDIA_URL as string | undefined) ?? "http://localhost:4001";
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
  private handRaised = false;
  private subtitleCapture: SubtitleCapture | null = null;
  private subtitlesOn = false;
  private subtitleSource = "en";
  private subtitleTarget = "hi";
  private localAudioTrack: MediaStreamTrack | null = null;
  private translatedVoiceOn = false;
  private audioQueue: ArrayBuffer[] = [];
  private audioPlaying = false;
  private currentAudio: HTMLAudioElement | null = null;

  constructor(private opts: StartCallOpts) {}

  private get dispatch(): AppDispatch {
    return this.opts.dispatch;
  }

  /* ---------------- join / leave ---------------- */

  async join(): Promise<void> {
    if (this.joined) return;
    this.joined = true;
    const { roomId, name, avatarUrl, token } = this.opts;
    const dispatch = this.dispatch;
    dispatch(joinStarted({ roomId }));

    try {
      const socket: Socket = io(MEDIA_URL, { transports: ["websocket"] });
      this.socket = socket;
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

      const joinAck = await emitAck<JoinAck>(socket, "join-room", {
        roomId,
        name,
        avatarUrl,
        token,
      });
      if (!joinAck.routerRtpCapabilities) throw new Error("no RTP capabilities from server");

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

      // Local camera + mic.
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Camera/mic unavailable: this page must be served over HTTPS or from localhost " +
            "(secure context). On a phone over LAN, use https:// and accept the cert warning.",
        );
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      if (this.cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRegistry.set("local-cam", stream);
      const [audioTrack] = stream.getAudioTracks();
      const [videoTrack] = stream.getVideoTracks();
      this.localAudioTrack = audioTrack ?? null;
      if (audioTrack) {
        this.producers.audio = await sendTransport.produce({
          track: audioTrack,
          appData: { source: "mic" },
        });
      }
      if (videoTrack) {
        this.producers.video = await sendTransport.produce({
          track: videoTrack,
          appData: { source: "cam" },
          encodings: [
            { maxBitrate: 100_000, scalabilityMode: "S1T3" },
            { maxBitrate: 300_000, scalabilityMode: "S1T3" },
            { maxBitrate: 900_000, scalabilityMode: "S1T3" },
          ],
          codecOptions: { videoGoogleStartBitrate: 1000 },
        });
      }

      // Existing peers + their producers.
      if (this.cancelled) return;
      for (const peer of joinAck.peers ?? []) {
        if (peer.socketId !== socket.id) {
          dispatch(
            peerJoined({ socketId: peer.socketId, name: peer.name, avatarUrl: peer.avatarUrl }),
          );
        }
      }
      for (const info of joinAck.producers ?? []) {
        void this.consumeProducer(info);
      }

      // Live server events.
      socket.on("peer-joined", ({ socketId: id, name: n, avatarUrl: a }: PeerInfo) => {
        dispatch(peerJoined({ socketId: id, name: n, avatarUrl: a }));
      });
      socket.on("peer-left", ({ socketId: id }: { socketId: string }) => {
        for (const [producerId, meta] of this.producerMeta) {
          if (meta.socketId === id) this.dropProducer(producerId);
        }
        dispatch(peerLeft({ socketId: id }));
      });
      socket.on("new-producer", (info: ServerProducerInfo) => {
        dispatch(
          peerJoined({ socketId: info.socketId, name: info.name, avatarUrl: info.avatarUrl }),
        );
        void this.consumeProducer(info);
      });
      socket.on("producer-closed", ({ producerId }: { producerId: string }) => {
        this.dropProducer(producerId);
      });
      socket.on("consumer-closed", ({ consumerId }: { consumerId: string }) => {
        const entry = this.consumers.get(consumerId);
        if (entry) this.dropProducer(entry.producerId);
      });
      const pausedHandler =
        (paused: boolean) =>
        ({ producerId }: { producerId: string }) => {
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
            message: { ...msg, id: `${msg.at}-${msg.socketId}`, mine },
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
      socket.on("subtitle-audio", (msg: SubtitleAudioIn) => {
        // Translated voice is a per-listener choice: clips only play
        // when this client has it on. The queue is capped so a fast
        // speaker cannot pile up stale clips.
        if (!this.translatedVoiceOn) return;
        this.audioQueue.push(msg.audio);
        if (this.audioQueue.length > 3) this.audioQueue.shift();
        this.playNextTranslatedClip();
      });

      if (!this.cancelled) dispatch(joinConnected({ socketId: socket.id ?? "" }));
      this.syncSubtitleCapture();
    } catch (err) {
      if (!this.cancelled) {
        dispatch(joinFailed({ error: err instanceof Error ? err.message : String(err) }));
      }
    }
  }

  leave(): void {
    this.cancelled = true;
    this.subtitleCapture?.stop();
    this.subtitleCapture = null;
    this.subtitlesOn = false;
    this.subtitleSource = "en";
    this.subtitleTarget = "hi";
    this.localAudioTrack = null;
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
    streamRegistry.clear();
    this.socket?.disconnect();
    this.socket = null;
    this.joined = false;
    this.handRaised = false;
    this.dispatch(callEnded());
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
        peerJoined({ socketId: info.socketId, name: info.name, avatarUrl: info.avatarUrl }),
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

  async toggleMic(): Promise<void> {
    const producer = this.producers.audio;
    if (!producer) return;
    const socket = this.socket;
    if (producer.paused) {
      await producer.resume();
      this.dispatch(micChanged({ on: true }));
      if (socket) emitAck(socket, "resume-producer", { producerId: producer.id }).catch(() => {});
    } else {
      await producer.pause();
      this.dispatch(micChanged({ on: false }));
      if (socket) emitAck(socket, "pause-producer", { producerId: producer.id }).catch(() => {});
    }
    this.syncSubtitleCapture();
  }

  async toggleCamera(): Promise<void> {
    const producer = this.producers.video;
    if (!producer) return;
    const socket = this.socket;
    if (producer.paused) {
      await producer.resume();
      this.dispatch(camChanged({ on: true }));
      if (socket) emitAck(socket, "resume-producer", { producerId: producer.id }).catch(() => {});
    } else {
      await producer.pause();
      this.dispatch(camChanged({ on: false }));
      if (socket) emitAck(socket, "pause-producer", { producerId: producer.id }).catch(() => {});
    }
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
    if (!sendTransport || this.producers.screen) return;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const [track] = stream.getVideoTracks();
      if (!track) {
        stream.getTracks().forEach((t) => t.stop());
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
      console.warn("screen share cancelled/failed", err);
    }
  }

  async toggleScreenShare(): Promise<void> {
    if (this.producers.screen) this.stopScreenShare();
    else await this.startScreenShare();
  }

  async sendChat(text: string): Promise<void> {
    const socket = this.socket;
    const clean = text.trim();
    if (!socket || !clean) return;
    await emitAck(socket, "chat-message", { text: clean }).catch(() => {});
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
    const res = await fetch(chatFilesUploadUrl(), { method: "POST", body: form });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? "file upload failed");
    }
  }

  async sendReaction(emoji: string): Promise<void> {
    const socket = this.socket;
    if (!socket || !emoji) return;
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
  toggleMic: () => {
    void getEngine()?.toggleMic();
  },
  toggleCamera: () => {
    void getEngine()?.toggleCamera();
  },
  toggleScreenShare: () => {
    void getEngine()?.toggleScreenShare();
  },
  sendChat: (text: string) => {
    void getEngine()?.sendChat(text);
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
};
