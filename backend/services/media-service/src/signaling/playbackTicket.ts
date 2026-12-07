import jwt from "jsonwebtoken";
import { config } from "../config.js";

const PURPOSE = "recording-playback";

export function signPlaybackTicket(roomId: string, recordingId: string): string {
  return jwt.sign({ roomId, purpose: PURPOSE }, config.jwtSecret, {
    algorithm: "HS256", subject: recordingId, expiresIn: "2h",
  });
}

export function validPlaybackTicket(ticket: string, roomId: string, recordingId: string): boolean {
  try {
    const data = jwt.verify(ticket, config.jwtSecret, { algorithms: ["HS256"] });
    return typeof data !== "string" && data.purpose === PURPOSE && data.roomId === roomId && data.sub === recordingId;
  } catch {
    return false;
  }
}
