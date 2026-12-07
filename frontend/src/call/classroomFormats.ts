import type { ClassroomRole } from "./protocol.ts";

export type ClassroomFormat = "interactive" | "audio-only" | "webinar" | "large-classroom";

export const CLASSROOM_FORMAT_LABELS: Record<ClassroomFormat, string> = {
  interactive: "Interactive class",
  "audio-only": "Audio-only class",
  webinar: "Webinar",
  "large-classroom": "Large classroom",
};

export function usesPresenterStage(format: ClassroomFormat): boolean {
  return format === "webinar" || format === "large-classroom";
}

export function canPublishClassroomMedia(format: ClassroomFormat, role: ClassroomRole, kind: "audio" | "video", presenter = false): boolean {
  if (usesPresenterStage(format)) return presenter || role === "host" || role === "co-host";
  return format !== "audio-only" || kind === "audio";
}
