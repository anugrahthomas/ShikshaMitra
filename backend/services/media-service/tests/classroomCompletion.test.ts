import { beforeAll, describe, expect, test, vi } from "vitest";
import { allowedClassroomMedia } from "../src/signaling/classroomFormats.js";
import { QuestionBoard } from "../src/signaling/questions.js";

beforeAll(() => {
  vi.stubEnv("JWT_SECRET", "playback-ticket-test-secret-not-for-production");
});

describe("staged classrooms", () => {
  test("checks format separately from role and temporary presenter access", () => {
    expect(allowedClassroomMedia("interactive", "student", "video")).toBe(true);
    expect(allowedClassroomMedia("audio-only", "host", "video")).toBe(false);
    expect(allowedClassroomMedia("audio-only", "student", "audio")).toBe(true);
    expect(allowedClassroomMedia("webinar", "teacher", "audio")).toBe(false);
    expect(allowedClassroomMedia("large-classroom", "student", "video")).toBe(false);
    expect(allowedClassroomMedia("large-classroom", "student", "video", true)).toBe(true);
    expect(allowedClassroomMedia("webinar", "co-host", "video")).toBe(true);
  });
});

test("counts votes once, returns individual vote state, and closes voting on answers", () => {
  const board = new QuestionBoard();
  const question = board.ask("account:student", "Student", " How does this work? ");
  expect(question.text).toBe("How does this work?");
  board.vote("account:viewer", question.id, true);
  expect(board.vote("account:viewer", question.id, true).votes).toBe(1);
  expect(board.list("account:viewer").votedIds).toEqual([question.id]);
  expect(board.list("account:student").votedIds).toEqual([]);
  expect(board.answer(question.id, "Use the formula.").answer).toBe("Use the formula.");
  expect(() => board.vote("account:student", question.id, true)).toThrow("already been answered");
  board.remove(question.id);
  expect(board.list("account:viewer").questions).toEqual([]);
});

test("playback tickets are restricted to one recording in one room and cannot be altered", async () => {
  const { signPlaybackTicket, validPlaybackTicket } = await import("../src/signaling/playbackTicket.js");
  const ticket = signPlaybackTicket("room-a", "recording-a");
  expect(validPlaybackTicket(ticket, "room-a", "recording-a")).toBe(true);
  expect(validPlaybackTicket(ticket, "room-b", "recording-a")).toBe(false);
  expect(validPlaybackTicket(ticket, "room-a", "recording-b")).toBe(false);
  expect(validPlaybackTicket(ticket + "tampered", "room-a", "recording-a")).toBe(false);
});
