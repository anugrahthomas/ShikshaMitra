import { afterEach, expect, test, vi } from "vitest";
import {
  DEVICE_STORAGE_KEYS,
  clearStoredDeviceId,
  fallbackLabel,
  getStoredDeviceId,
  listMediaDevices,
  pickStoredOrDefault,
  splitDevices,
  storeDeviceId,
  supportsAudioOutput,
  withFallbackLabels,
  type DeviceOption,
} from "../src/call/devices.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

function fakeDevice(
  deviceId: string,
  label: string,
  kind: MediaDeviceKind,
): MediaDeviceInfo {
  return { deviceId, label, kind, groupId: "" } as MediaDeviceInfo;
}

function option(deviceId: string, label: string, kind: MediaDeviceKind): DeviceOption {
  return { deviceId, label, kind };
}

/** In-memory localStorage stand-in: Vitest runs in node, so there is
 *  no real localStorage to read. */
function installFakeStorage(values: Record<string, string> = {}) {
  const store: Record<string, string> = { ...values };
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => (key in store ? store[key] : null),
      setItem: (key: string, value: string) => {
        store[key] = value;
      },
      removeItem: (key: string) => {
        delete store[key];
      },
    },
  });
  return store;
}

test("fallbackLabel numbers per kind starting at 1", () => {
  expect(fallbackLabel("audioinput", 0)).toBe("Microphone 1");
  expect(fallbackLabel("audioinput", 1)).toBe("Microphone 2");
  expect(fallbackLabel("videoinput", 0)).toBe("Camera 1");
  expect(fallbackLabel("audiooutput", 2)).toBe("Speaker 3");
});

test("withFallbackLabels keeps real labels and numbers the blank ones per kind", () => {
  const labelled = withFallbackLabels([
    fakeDevice("mic-1", "", "audioinput"),
    fakeDevice("mic-2", "USB Mic", "audioinput"),
    fakeDevice("mic-3", "", "audioinput"),
    fakeDevice("cam-1", "", "videoinput"),
    fakeDevice("spk-1", "", "audiooutput"),
  ]);
  expect(labelled.map((d) => d.label)).toEqual([
    "Microphone 1",
    "USB Mic",
    "Microphone 2",
    "Camera 1",
    "Speaker 1",
  ]);
  expect(labelled[1].deviceId).toBe("mic-2");
  expect(labelled[3].kind).toBe("videoinput");
});

test("withFallbackLabels never leaves a blank label", () => {
  const labelled = withFallbackLabels([fakeDevice("x", "", "audioinput")]);
  expect(labelled[0].label.length).toBeGreaterThan(0);
});

test("splitDevices sorts devices into mic, camera and speaker lists", () => {
  const lists = splitDevices([
    option("m1", "Mic", "audioinput"),
    option("c1", "Cam", "videoinput"),
    option("s1", "Spk", "audiooutput"),
    option("m2", "Mic 2", "audioinput"),
  ]);
  expect(lists.audioInputs.map((d) => d.deviceId)).toEqual(["m1", "m2"]);
  expect(lists.videoInputs.map((d) => d.deviceId)).toEqual(["c1"]);
  expect(lists.audioOutputs.map((d) => d.deviceId)).toEqual(["s1"]);
});

test("listMediaDevices enumerates and labels devices", async () => {
  vi.stubGlobal("navigator", {
    mediaDevices: {
      enumerateDevices: async () => [
        fakeDevice("mic-1", "", "audioinput"),
        fakeDevice("cam-1", "FaceTime Camera", "videoinput"),
        fakeDevice("spk-1", "", "audiooutput"),
      ],
    },
  });
  const lists = await listMediaDevices();
  expect(lists.audioInputs[0].label).toBe("Microphone 1");
  expect(lists.videoInputs[0].label).toBe("FaceTime Camera");
  expect(lists.audioOutputs[0].label).toBe("Speaker 1");
});

test("listMediaDevices returns empty lists without a mediaDevices API", async () => {
  vi.stubGlobal("navigator", {});
  const lists = await listMediaDevices();
  expect(lists).toEqual({ audioInputs: [], videoInputs: [], audioOutputs: [] });
});

test("supportsAudioOutput is false without setSinkId and true with it", () => {
  vi.stubGlobal("HTMLMediaElement", { prototype: {} });
  expect(supportsAudioOutput()).toBe(false);
  vi.stubGlobal("HTMLMediaElement", {
    prototype: { setSinkId: () => Promise.resolve() },
  });
  expect(supportsAudioOutput()).toBe(true);
});

test("device storage keys are namespaced per kind", () => {
  expect(DEVICE_STORAGE_KEYS.mic).toBe("last:device:mic");
  expect(DEVICE_STORAGE_KEYS.cam).toBe("last:device:cam");
  expect(DEVICE_STORAGE_KEYS.speaker).toBe("last:device:speaker");
});

test("store and read back a chosen device id per kind", () => {
  installFakeStorage();
  expect(getStoredDeviceId("mic")).toBeNull();
  storeDeviceId("mic", "mic-2");
  storeDeviceId("cam", "cam-1");
  storeDeviceId("speaker", "spk-1");
  expect(getStoredDeviceId("mic")).toBe("mic-2");
  expect(getStoredDeviceId("cam")).toBe("cam-1");
  expect(getStoredDeviceId("speaker")).toBe("spk-1");
});

test("clearStoredDeviceId forgets only that kind", () => {
  const store = installFakeStorage({
    "last:device:mic": "mic-1",
    "last:device:cam": "cam-1",
  });
  clearStoredDeviceId("mic");
  expect(getStoredDeviceId("mic")).toBeNull();
  expect(getStoredDeviceId("cam")).toBe("cam-1");
  expect(store["last:device:mic"]).toBeUndefined();
});

test("storage helpers return null instead of throwing when storage denies access", () => {
  vi.stubGlobal("window", {
    localStorage: {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    },
  });
  expect(getStoredDeviceId("mic")).toBeNull();
  expect(() => storeDeviceId("mic", "mic-1")).not.toThrow();
  expect(() => clearStoredDeviceId("mic")).not.toThrow();
});

test("pickStoredOrDefault returns the stored device when it is present", () => {
  const devices = [
    option("default", "Default Mic", "audioinput"),
    option("mic-2", "USB Mic", "audioinput"),
  ];
  expect(pickStoredOrDefault(devices, "mic-2")?.deviceId).toBe("mic-2");
});

test("pickStoredOrDefault falls back to the default device when stored is gone", () => {
  const devices = [
    option("mic-1", "Mic 1", "audioinput"),
    option("default", "Default Mic", "audioinput"),
  ];
  expect(pickStoredOrDefault(devices, "mic-9")?.deviceId).toBe("default");
  expect(pickStoredOrDefault(devices, null)?.deviceId).toBe("default");
  expect(pickStoredOrDefault(devices, undefined)?.deviceId).toBe("default");
});

test("pickStoredOrDefault falls back to the first device when there is no default", () => {
  const devices = [
    option("mic-1", "Mic 1", "audioinput"),
    option("mic-2", "Mic 2", "audioinput"),
  ];
  expect(pickStoredOrDefault(devices, null)?.deviceId).toBe("mic-1");
});

test("pickStoredOrDefault is undefined for an empty list", () => {
  expect(pickStoredOrDefault([], "mic-1")).toBeUndefined();
  expect(pickStoredOrDefault([], null)).toBeUndefined();
});
