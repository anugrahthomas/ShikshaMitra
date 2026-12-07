import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CallEngine } from "../src/call/engine.ts";
import { store } from "../src/store/index.ts";

const { produce, getUserMedia, audience } = vi.hoisted(() => ({
  produce: vi.fn(() => Promise.resolve({ close: vi.fn() })),
  getUserMedia: vi.fn(),
  audience: { enabled: false },
}));

vi.mock("mediasoup-client", () => ({
  Device: class {
    async load() {}
    createSendTransport() { return { on: vi.fn(), close: vi.fn(), produce }; }
    createRecvTransport() { return { on: vi.fn(), close: vi.fn() }; }
  },
}));

vi.mock("socket.io-client", () => ({
  io: () => ({
    id: "socket-1",
    on: vi.fn(),
    once(event: string, callback: () => void) {
      if (event === "connect") queueMicrotask(callback);
    },
    emit(event: string, _payload: unknown, callback: (ack: object) => void) {
      callback(event === "join-room" ? { ok: true, routerRtpCapabilities: {}, format: audience.enabled ? "webinar" : "interactive" } : { ok: true });
    },
    disconnect: vi.fn(),
  }),
}));

class TestStream {
  private tracks: MediaStreamTrack[];
  constructor(tracks: MediaStreamTrack[] = []) { this.tracks = tracks; }
  getTracks() { return this.tracks; }
  addTrack(track: MediaStreamTrack) { this.tracks.push(track); }
}

let engine: CallEngine | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  produce.mockClear();
  getUserMedia.mockReset();
  audience.enabled = false;
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("MediaStream", TestStream);
});

afterEach(() => {
  engine?.leave();
  engine = undefined;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("joins with both inputs off and acquires one microphone on repeated enable clicks", async () => {
  engine = new CallEngine({ roomId: "ABC123", name: "Guest", dispatch: store.dispatch, initialMedia: { micOn: false, camOn: false } });
  await engine.join();
  expect(store.getState().call).toMatchObject({ status: "connected", micOn: false, camOn: false });
  expect(getUserMedia).not.toHaveBeenCalled();

  const track = { kind: "audio", stop: vi.fn(), getSettings: () => ({}) } as unknown as MediaStreamTrack;
  getUserMedia.mockResolvedValue(new TestStream([track]));
  await Promise.all([engine.toggleMic(), engine.toggleMic()]);
  expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({ audio: true });
  expect(produce).toHaveBeenCalledTimes(1);
  expect(store.getState().call).toMatchObject({ micOn: true, camOn: false });
});

test("can join when a requested camera permission is denied", async () => {
  getUserMedia.mockRejectedValue(new Error("Camera denied"));
  engine = new CallEngine({ roomId: "ABC123", name: "Guest", dispatch: store.dispatch, initialMedia: { micOn: false, camOn: true } });
  await engine.join();
  expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } });
  expect(store.getState().call).toMatchObject({ status: "connected", micOn: false, camOn: false });
  expect(store.getState().call.activityNotice).toContain("camera");
});


test("webinar audience entry never opens devices, even if they were requested in the lobby", async () => {
  audience.enabled = true;
  engine = new CallEngine({ roomId: "ABC123", name: "Attendee", dispatch: store.dispatch, initialMedia: { micOn: true, camOn: true } });
  await engine.join();
  await engine.toggleMic();
  await engine.toggleCamera();
  expect(store.getState().call).toMatchObject({ status: "connected", format: "webinar", micOn: false, camOn: false });
  expect(getUserMedia).not.toHaveBeenCalled();
});
