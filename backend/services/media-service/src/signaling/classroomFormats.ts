export type ClassroomFormat = "interactive" | "audio-only" | "webinar" | "large-classroom";

export function usesPresenterStage(format: ClassroomFormat): boolean {
  return format === "webinar" || format === "large-classroom";
}

export function allowedClassroomMedia(format: ClassroomFormat, role: string, kind: "audio" | "video", presenter = false): boolean {
  if (usesPresenterStage(format)) return presenter || role === "host" || role === "co-host";
  return format !== "audio-only" || kind === "audio";
}

export const WEBINAR_PEER_LIMIT = 200;
export const WEBINAR_PRESENTER_LIMIT = 8;
