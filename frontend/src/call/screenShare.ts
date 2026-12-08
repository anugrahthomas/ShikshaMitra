/** Screen-share helpers: user-facing error text, the
 *  getDisplayMedia availability check, and the presenter label for
 *  the header badge. Pure, so Vitest can import them without a
 *  browser or a mediasoup transport. */

/** What the user sees when starting a share fails. A cancelled
 *  picker and a denied permission both arrive as NotAllowedError in
 *  most browsers, so one message covers both — it tells the user to
 *  try again rather than guessing which happened. */
export function screenShareErrorMessage(err: unknown): string {
  if (!err || typeof err !== "object" || !("name" in err)) {
    return "Screen sharing failed to start. Try again.";
  }
  const name = (err as { name?: unknown }).name;
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Screen sharing was blocked or cancelled. Try again and choose what to share when the browser asks.";
  }
  if (name === "NotFoundError") {
    return "No screen was selected. Try again and pick a screen, window or tab.";
  }
  if (name === "AbortError") {
    return "Screen sharing was cancelled. Try again when you are ready.";
  }
  return "Screen sharing failed to start. Try again.";
}

/** True when getDisplayMedia exists on this page. False on an
 *  unsupported browser or an insecure context, where the engine
 *  reports the failure instead of calling into nothing. */
export function isScreenShareSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getDisplayMedia === "function"
  );
}

/** Header label naming the presenter, or null when nobody shares.
 *  sharerNames are the other peers currently sharing, in join order. */
export function presenterLabel(ownSharing: boolean, sharerNames: string[]): string | null {
  if (!ownSharing && sharerNames.length === 0) return null;
  if (ownSharing && sharerNames.length === 0) return "You are presenting";
  if (!ownSharing && sharerNames.length === 1) return sharerNames[0] + " is presenting";
  if (!ownSharing) {
    return sharerNames[0] + " and " + (sharerNames.length - 1) + " more are presenting";
  }
  if (sharerNames.length === 1) return "You and " + sharerNames[0] + " are presenting";
  return "You and " + sharerNames.length + " others are presenting";
}
