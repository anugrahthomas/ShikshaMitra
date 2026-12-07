/**
 * Device enumeration and persistence for microphone, camera and
 * speaker (audio-output) selection.
 *
 * Pure and dependency-free: the live getUserMedia / producer calls
 * live in the engine (src/call/engine.ts) and the picker UI lives in
 * Controls; this module only lists devices, labels them, remembers
 * the choice in localStorage, and picks the stored-or-default device.
 * Labels are empty until the user grants camera/mic permission, so
 * every device gets a numbered fallback label and a menu entry is
 * never blank.
 */

export interface DeviceOption {
  deviceId: string;
  label: string;
  kind: MediaDeviceKind;
}

export interface DeviceLists {
  audioInputs: DeviceOption[];
  videoInputs: DeviceOption[];
  audioOutputs: DeviceOption[];
}

export type StoredDeviceKind = "mic" | "cam" | "speaker";

export const DEVICE_STORAGE_KEYS: Record<StoredDeviceKind, string> = {
  mic: "last:device:mic",
  cam: "last:device:cam",
  speaker: "last:device:speaker",
};

const FALLBACK_PREFIX: Record<MediaDeviceKind, string> = {
  audioinput: "Microphone",
  videoinput: "Camera",
  audiooutput: "Speaker",
};

/** Numbered fallback label for a device whose label is still empty
 *  (permission not granted yet). Index counts per kind, in
 *  enumeration order, so the first mic is "Microphone 1". */
export function fallbackLabel(kind: MediaDeviceKind, index: number): string {
  return FALLBACK_PREFIX[kind] + " " + (index + 1);
}

/** Attach labels to raw enumerated devices, filling in a numbered
 *  fallback wherever the browser reports an empty label. Blank
 *  labels are numbered in order per kind; a real label does not
 *  consume a number, so [blank, "USB Mic", blank] reads
 *  Microphone 1, USB Mic, Microphone 2. */
export function withFallbackLabels(
  devices: Array<Pick<MediaDeviceInfo, "deviceId" | "label" | "kind">>,
): DeviceOption[] {
  const counts: Record<string, number> = {};
  return devices.map((d) => {
    if (d.label) {
      return { deviceId: d.deviceId, kind: d.kind, label: d.label };
    }
    const seen = counts[d.kind] ?? 0;
    counts[d.kind] = seen + 1;
    return {
      deviceId: d.deviceId,
      kind: d.kind,
      label: fallbackLabel(d.kind, seen),
    };
  });
}

/** Split labelled devices into the three picker lists. */
export function splitDevices(devices: DeviceOption[]): DeviceLists {
  return {
    audioInputs: devices.filter((d) => d.kind === "audioinput"),
    videoInputs: devices.filter((d) => d.kind === "videoinput"),
    audioOutputs: devices.filter((d) => d.kind === "audiooutput"),
  };
}

/** Enumerate the available devices, split into mic / camera /
 *  speaker lists. Returns empty lists where media devices are
 *  unavailable (non-secure context, no permission API) instead of
 *  throwing, so the picker can render an empty state. */
export async function listMediaDevices(): Promise<DeviceLists> {
  const empty: DeviceLists = { audioInputs: [], videoInputs: [], audioOutputs: [] };
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== "function"
  ) {
    return empty;
  }
  const raw = await navigator.mediaDevices.enumerateDevices();
  return splitDevices(withFallbackLabels(raw));
}

/** True when the browser can route audio to a chosen output device.
 *  Safari has no setSinkId, so the Speaker section must be hidden
 *  there rather than offered as a dead picker. */
export function supportsAudioOutput(): boolean {
  if (typeof HTMLMediaElement === "undefined") return false;
  return "setSinkId" in HTMLMediaElement.prototype;
}

/** Read the remembered device id for one kind, or null when nothing
 *  was stored yet. Never throws (private-mode storage can deny access). */
export function getStoredDeviceId(kind: StoredDeviceKind): string | null {
  try {
    return window.localStorage.getItem(DEVICE_STORAGE_KEYS[kind]);
  } catch {
    return null;
  }
}

/** Remember the chosen device id for one kind. Never throws. */
export function storeDeviceId(kind: StoredDeviceKind, deviceId: string): void {
  try {
    window.localStorage.setItem(DEVICE_STORAGE_KEYS[kind], deviceId);
  } catch {
    /* storage unavailable — the choice just does not persist */
  }
}

/** Forget the remembered device id for one kind. Never throws. */
export function clearStoredDeviceId(kind: StoredDeviceKind): void {
  try {
    window.localStorage.removeItem(DEVICE_STORAGE_KEYS[kind]);
  } catch {
    /* storage unavailable — nothing to clear */
  }
}

/** The device to use from a list: the stored one when it is still
 *  present, else the browser default (deviceId "default"), else the
 *  first device. Undefined when the list is empty. */
export function pickStoredOrDefault(
  devices: DeviceOption[],
  storedId: string | null | undefined,
): DeviceOption | undefined {
  if (devices.length === 0) return undefined;
  if (storedId) {
    const stored = devices.find((d) => d.deviceId === storedId);
    if (stored) return stored;
  }
  return devices.find((d) => d.deviceId === "default") ?? devices[0];
}
