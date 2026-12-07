import { describe, expect, test } from "vitest";
import { Room } from "../src/mediasoup/room.ts";
import {
  checkModeratorTarget,
  isCameraVideoProducer,
  type ClassroomRole,
} from "../src/signaling/validation.ts";

// Participant management: stored hand state, the flat moderator
// gate, and the per-peer pause behind mute-participant and
// disable-participant-video. The socket handlers themselves have no
// harness (no socket-handler tests exist anywhere); their pure cores
// live in validation.ts and on Room, and are tested here.

describe("checkModeratorTarget", () => {
  test("host, co-host and teacher pass; a student is refused first", () => {
    expect(checkModeratorTarget("host", "me", "s2", true)).toBe(null);
    expect(checkModeratorTarget("co-host", "me", "s2", true)).toBe(null);
    expect(checkModeratorTarget("teacher", "me", "s2", true)).toBe(null);
    expect(checkModeratorTarget("student", "me", "s2", true)).toBe("not-moderator");
  });

  test("a missing target is refused", () => {
    expect(checkModeratorTarget("host", "me", "gone", false)).toBe("not-in-room");
    expect(checkModeratorTarget("teacher", "me", "", false)).toBe("not-in-room");
  });

  test("targeting yourself is refused", () => {
    expect(checkModeratorTarget("host", "me", "me", true)).toBe("self");
    expect(checkModeratorTarget("teacher", "me", "me", true)).toBe("self");
  });

  test("the moderator check runs before the target and self checks", () => {
    expect(checkModeratorTarget("student", "me", "gone", false)).toBe("not-moderator");
    expect(checkModeratorTarget("student", "me", "me", true)).toBe("not-moderator");
  });
});

describe("isCameraVideoProducer", () => {
  test("a video producer with source cam is a camera producer", () => {
    expect(isCameraVideoProducer("video", "cam")).toBe(true);
  });

  test("screen share, unsourced video and audio are not camera producers", () => {
    expect(isCameraVideoProducer("video", "screen")).toBe(false);
    expect(isCameraVideoProducer("video", undefined)).toBe(false);
    expect(isCameraVideoProducer("video", "CAM")).toBe(false);
    expect(isCameraVideoProducer("audio", "mic")).toBe(false);
    expect(isCameraVideoProducer("audio", "cam")).toBe(false);
  });
});

/** One fake mediasoup producer: pause() flips paused and counts calls. */
interface FakeProducer {
  kind: string;
  paused: boolean;
  pauseCalls: number;
  pause: () => Promise<void>;
}

function fakeProducer(kind: string, paused = false): FakeProducer {
  const producer: FakeProducer = {
    kind,
    paused,
    pauseCalls: 0,
    pause: async () => {
      producer.paused = true;
      producer.pauseCalls += 1;
    },
  };
  return producer;
}

type ProducerEntry = { producer: FakeProducer; transportId: string; source?: string };

function seedPeer(
  name: string,
  role: ClassroomRole,
  producers: Map<string, ProducerEntry> = new Map(),
  handRaised = false,
) {
  return {
    name,
    avatarUrl: undefined,
    userId: undefined,
    accountRole: undefined,
    role,
    handRaised,
    transports: new Map(),
    producers,
    consumers: new Map(),
  };
}

/**
 * A Room without a mediasoup Router: Room.create needs a worker,
 * and the methods below touch no media state, so the tests seed the
 * private peers map and a fake io directly (same bare-prototype
 * trick as roomChatHistory.test.ts).
 */
function bareRoom(peers: Map<string, unknown>): {
  room: Room;
  emitted: { event: string; payload: unknown }[];
} {
  const room = Object.create(Room.prototype) as Room;
  const emitted: { event: string; payload: unknown }[] = [];
  const fields = room as unknown as Record<string, unknown>;
  fields.id = "room1";
  fields.peers = peers;
  fields.attendanceRows = [];
  // getPeerList filters parked peers (breakout host visits), so the
  // bare instance needs the set the constructor normally creates.
  fields.parkedPeerIds = new Set<string>();
  fields.io = {
    to: (_roomId: string) => ({
      emit: (event: string, payload: unknown) => {
        emitted.push({ event, payload });
      },
    }),
  };
  return { room, emitted };
}

describe("Room hand state", () => {
  test("addPeer starts a peer with their hand lowered", () => {
    const seeded = bareRoom(new Map<string, unknown>());
    seeded.room.addPeer("s1", "Ana", undefined, undefined, "host");
    expect(seeded.room.getPeerList()).toEqual([
      { socketId: "s1", name: "Ana", avatarUrl: undefined, role: "host", handRaised: false },
    ]);
  });

  test("setHandRaised stores the state and getPeerList carries it", () => {
    const peers = new Map<string, unknown>();
    peers.set("s1", seedPeer("Ana", "host"));
    peers.set("s2", seedPeer("Ben", "student", new Map(), true));
    const seeded = bareRoom(peers);
    expect(seeded.room.getPeerList().find((p) => p.socketId === "s2")?.handRaised).toBe(true);
    expect(seeded.room.setHandRaised("s1", true)).toBe(true);
    expect(seeded.room.getPeerList().find((p) => p.socketId === "s1")?.handRaised).toBe(true);
    expect(seeded.room.setHandRaised("s1", false)).toBe(true);
    expect(seeded.room.getPeerList().find((p) => p.socketId === "s1")?.handRaised).toBe(false);
  });

  test("setHandRaised returns false for a socket that is not in the room", () => {
    const seeded = bareRoom(new Map<string, unknown>());
    expect(seeded.room.setHandRaised("gone", true)).toBe(false);
  });
});

describe("Room.pausePeerProducers", () => {
  test("audio pauses only the target's unpaused audio producers", async () => {
    const mic = fakeProducer("audio");
    const mutedMic = fakeProducer("audio", true);
    const cam = fakeProducer("video");
    const targetProducers = new Map<string, ProducerEntry>();
    targetProducers.set("p-mic", { producer: mic, transportId: "t1", source: "mic" });
    targetProducers.set("p-muted", { producer: mutedMic, transportId: "t1", source: "mic" });
    targetProducers.set("p-cam", { producer: cam, transportId: "t1", source: "cam" });
    const otherMic = fakeProducer("audio");
    const otherProducers = new Map<string, ProducerEntry>();
    otherProducers.set("p-other", { producer: otherMic, transportId: "t2", source: "mic" });
    const peers = new Map<string, unknown>();
    peers.set("s1", seedPeer("Ana", "host", targetProducers));
    peers.set("s2", seedPeer("Ben", "student", otherProducers));
    const seeded = bareRoom(peers);
    expect(await seeded.room.pausePeerProducers("s1", "audio")).toBe(1);
    expect(mic.paused).toBe(true);
    expect(mic.pauseCalls).toBe(1);
    expect(mutedMic.pauseCalls).toBe(0);
    expect(cam.pauseCalls).toBe(0);
    expect(otherMic.pauseCalls).toBe(0);
    expect(seeded.emitted).toEqual([{ event: "producer-paused", payload: { producerId: "p-mic" } }]);
  });

  test("video pauses only the camera producer, never screen share", async () => {
    const cam = fakeProducer("video");
    const screen = fakeProducer("video");
    const camPaused = fakeProducer("video", true);
    const producers = new Map<string, ProducerEntry>();
    producers.set("p-cam", { producer: cam, transportId: "t1", source: "cam" });
    producers.set("p-screen", { producer: screen, transportId: "t1", source: "screen" });
    producers.set("p-cam-paused", { producer: camPaused, transportId: "t1", source: "cam" });
    const peers = new Map<string, unknown>();
    peers.set("s1", seedPeer("Ana", "student", producers));
    const seeded = bareRoom(peers);
    expect(await seeded.room.pausePeerProducers("s1", "video")).toBe(1);
    expect(cam.paused).toBe(true);
    expect(cam.pauseCalls).toBe(1);
    expect(screen.paused).toBe(false);
    expect(screen.pauseCalls).toBe(0);
    expect(camPaused.pauseCalls).toBe(0);
    expect(seeded.emitted).toEqual([{ event: "producer-paused", payload: { producerId: "p-cam" } }]);
    // A second disable finds nothing new to pause.
    expect(await seeded.room.pausePeerProducers("s1", "video")).toBe(0);
    expect(seeded.emitted.length).toBe(1);
  });

  test("an unknown peer pauses nothing and emits nothing", async () => {
    const seeded = bareRoom(new Map<string, unknown>());
    expect(await seeded.room.pausePeerProducers("gone", "audio")).toBe(0);
    expect(await seeded.room.pausePeerProducers("gone", "video")).toBe(0);
    expect(seeded.emitted).toEqual([]);
  });

  test("pauseAllAudio still pauses every other peer's audio (refactor check)", async () => {
    const mic1 = fakeProducer("audio");
    const mic2 = fakeProducer("audio");
    const producers1 = new Map<string, ProducerEntry>();
    producers1.set("p1", { producer: mic1, transportId: "t1", source: "mic" });
    const producers2 = new Map<string, ProducerEntry>();
    producers2.set("p2", { producer: mic2, transportId: "t2", source: "mic" });
    const peers = new Map<string, unknown>();
    peers.set("s1", seedPeer("Ana", "host", producers1));
    peers.set("s2", seedPeer("Ben", "student", producers2));
    const seeded = bareRoom(peers);
    expect(await seeded.room.pauseAllAudio("s1")).toBe(1);
    expect(mic1.pauseCalls).toBe(0);
    expect(mic2.pauseCalls).toBe(1);
    expect(seeded.emitted).toEqual([{ event: "producer-paused", payload: { producerId: "p2" } }]);
  });
});
