export interface EntryMedia {
  micOn: boolean;
  camOn: boolean;
}

export interface RoomEntryState {
  name: string;
  media?: EntryMedia;
  meetingId?: string;
  meetingTitle?: string;
  joinToken?: string;
}

export const PRIVATE_ENTRY: EntryMedia = { micOn: false, camOn: false };

const CLASS_CODE = /^[abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/;
const ROOM_CODE = /^[a-z0-9_-]{1,64}$/i;
const LINK_ROOM_CODE = /^[^\u0000-\u001f\u007f]{1,64}$/u;

export function entryInputKinds(media?: EntryMedia): ("audio" | "video")[] {
  const { micOn = true, camOn = true } = media ?? {};
  const kinds: ("audio" | "video")[] = [];
  if (micOn) kinds.push("audio");
  if (camOn) kinds.push("video");
  return kinds;
}

export interface JoinTarget {
  kind: "class" | "room" | "lookup";
  code: string;
}

export function parseJoinTarget(input: string, origin: string): JoinTarget | null {
  const value = input.trim();
  if (ROOM_CODE.test(value)) {
    return CLASS_CODE.test(value)
      ? { kind: "lookup", code: value }
      : { kind: "room", code: value.toUpperCase() };
  }
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin || url.username || url.password) return null;
    const path = url.pathname.match(/^\/(m|room)\/([^/]+)\/?$/);
    if (!path) return null;
    const code = decodeURIComponent(path[2]);
    if (path[1] === "m") return CLASS_CODE.test(code) ? { kind: "class", code } : null;
    if (!LINK_ROOM_CODE.test(code) || !code.trim()) return null;
    return { kind: CLASS_CODE.test(code) ? "lookup" : "room", code };
  } catch {
    return null;
  }
}

/** Only a class lobby can be used as a post-login destination. */
export function classReturnPath(code: unknown): string | null {
  return typeof code === "string" && CLASS_CODE.test(code) ? `/m/${code}` : null;
}
