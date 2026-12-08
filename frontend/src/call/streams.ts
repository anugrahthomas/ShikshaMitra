import { useSyncExternalStore } from "react";

/**
 * Registry for live MediaStreams, keyed by a stable string
 * ("local-cam", "local-screen", `cam-<producerId>`, …).
 *
 * MediaStreams are non-serialisable, so they live outside Redux. Components
 * read them with useMediaStream(), which re-renders on every set/remove.
 */
class StreamRegistry {
  private streams = new Map<string, MediaStream>();
  private listeners = new Set<() => void>();

  set(key: string, stream: MediaStream): void {
    this.streams.set(key, stream);
    this.emit();
  }

  remove(key: string): void {
    if (this.streams.delete(key)) this.emit();
  }

  get(key: string): MediaStream | null {
    return this.streams.get(key) ?? null;
  }

  clear(): void {
    if (this.streams.size > 0) {
      for (const s of this.streams.values()) s.getTracks().forEach((t) => t.stop());
      this.streams.clear();
      this.emit();
    }
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}

export const streamRegistry = new StreamRegistry();

/** Re-render whenever the stream for `key` is set or removed. */
export function useMediaStream(key: string | null): MediaStream | null {
  return useSyncExternalStore(
    streamRegistry.subscribe,
    () => (key ? streamRegistry.get(key) : null),
  );
}
