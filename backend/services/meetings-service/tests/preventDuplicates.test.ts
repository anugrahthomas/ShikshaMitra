import { describe, expect, test, vi } from "vitest";
import { createMeetingSchema, updateMeetingSchema } from "../src/validation.js";

/**
 * Duplicate-session blocking (preventDuplicates): the flag defaults
 * to true for scheduled meetings and false for instant ones, an
 * explicit value always wins, PATCH toggles it, duplicateMeeting
 * copies it, and the public shape carries it. createMeeting /
 * updateMeeting / duplicateMeeting hit Prisma, so the client is
 * mocked here — the store tests below assert on the data passed
 * to it.
 */

const mocks = vi.hoisted(() => {
  const create = vi.fn(async (args: { data: Record<string, unknown> }) => ({
    ...args.data,
    id: "507f1f77bcf86cd799439011",
    code: "Ab3dEf7hJk",
    createdAt: new Date("2026-11-24T10:00:00.000Z"),
    updatedAt: new Date("2026-11-24T10:00:00.000Z"),
  }));
  const update = vi.fn(async (args: { data: Record<string, unknown> }) => ({
    code: "Ab3dEf7hJk",
    title: "Maths 101",
    description: null,
    ownerId: "owner-1",
    ownerName: "Ana",
    type: "scheduled",
    status: "scheduled",
    startAt: new Date("2026-11-25T10:00:00.000Z"),
    endAt: null,
    timezone: "Asia/Kolkata",
    passwordHash: null,
    requireHostFirst: true,
    preventDuplicates: true,
    recurrence: null,
    createdAt: new Date("2026-11-24T10:00:00.000Z"),
    updatedAt: new Date("2026-11-24T10:00:00.000Z"),
    ...args.data,
  }));
  return { create, update };
});

vi.mock("../src/db.js", () => ({
  prisma: { meeting: { create: mocks.create, update: mocks.update } },
}));

import { createMeeting, duplicateMeeting, toPublic, updateMeeting } from "../src/store/meetingStore.js";
import type { MeetingRow } from "../src/store/meetingStore.js";

describe("createMeetingSchema / updateMeetingSchema", () => {
  test("create accepts an explicit preventDuplicates either way", () => {
    const on = createMeetingSchema.parse({
      title: "Class",
      startAt: "2026-11-25T10:00:00.000Z",
      preventDuplicates: true,
    });
    expect(on.preventDuplicates).toBe(true);
    const off = createMeetingSchema.parse({
      title: "Class",
      startAt: "2026-11-25T10:00:00.000Z",
      preventDuplicates: false,
    });
    expect(off.preventDuplicates).toBe(false);
  });

  test("create leaves preventDuplicates undefined when omitted", () => {
    const parsed = createMeetingSchema.parse({
      title: "Class",
      startAt: "2026-11-25T10:00:00.000Z",
    });
    expect(parsed.preventDuplicates).toBe(undefined);
  });

  test("create rejects a non-boolean preventDuplicates", () => {
    expect(() =>
      createMeetingSchema.parse({
        title: "Class",
        startAt: "2026-11-25T10:00:00.000Z",
        preventDuplicates: "yes",
      }),
    ).toThrow();
  });

  test("update accepts preventDuplicates and leaves it undefined when omitted", () => {
    expect(updateMeetingSchema.parse({ preventDuplicates: false }).preventDuplicates).toBe(false);
    expect(updateMeetingSchema.parse({ title: "New" }).preventDuplicates).toBe(undefined);
  });
});

describe("createMeeting defaults", () => {
  test("a scheduled meeting defaults to preventDuplicates true", async () => {
    mocks.create.mockClear();
    await createMeeting({
      title: "Maths 101",
      startAt: "2026-11-25T10:00:00.000Z",
      ownerId: "owner-1",
      ownerName: "Ana",
    });
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.create.mock.calls[0][0].data.preventDuplicates).toBe(true);
  });

  test("an instant meeting defaults to preventDuplicates false", async () => {
    mocks.create.mockClear();
    await createMeeting({ type: "instant", title: "Quick call", ownerId: "owner-1", ownerName: "Ana" });
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.create.mock.calls[0][0].data.preventDuplicates).toBe(false);
  });

  test("an explicit false on a scheduled meeting is honoured", async () => {
    mocks.create.mockClear();
    await createMeeting({
      title: "Open class",
      startAt: "2026-11-25T10:00:00.000Z",
      preventDuplicates: false,
      ownerId: "owner-1",
      ownerName: "Ana",
    });
    expect(mocks.create.mock.calls[0][0].data.preventDuplicates).toBe(false);
  });

  test("an explicit true on an instant meeting is honoured", async () => {
    mocks.create.mockClear();
    await createMeeting({
      type: "instant",
      title: "Gated call",
      preventDuplicates: true,
      ownerId: "owner-1",
      ownerName: "Ana",
    });
    expect(mocks.create.mock.calls[0][0].data.preventDuplicates).toBe(true);
  });
});

describe("updateMeeting", () => {
  test("PATCH toggles preventDuplicates off and back on", async () => {
    mocks.update.mockClear();
    await updateMeeting("Ab3dEf7hJk", { preventDuplicates: false });
    expect(mocks.update.mock.calls[0][0].data.preventDuplicates).toBe(false);
    await updateMeeting("Ab3dEf7hJk", { preventDuplicates: true });
    expect(mocks.update.mock.calls[1][0].data.preventDuplicates).toBe(true);
  });

  test("PATCH without the flag leaves it out of the update", async () => {
    mocks.update.mockClear();
    await updateMeeting("Ab3dEf7hJk", { title: "New title" });
    expect(mocks.update.mock.calls[0][0].data.preventDuplicates).toBe(undefined);
    expect("preventDuplicates" in mocks.update.mock.calls[0][0].data).toBe(false);
  });
});

describe("toPublic", () => {
  function row(preventDuplicates: boolean): MeetingRow {
    return {
      id: "507f1f77bcf86cd799439011",
      code: "Ab3dEf7hJk",
      title: "Maths 101",
      description: null,
      ownerId: "owner-1",
      ownerName: "Ana",
      type: "scheduled",
      status: "scheduled",
      startAt: new Date("2026-11-25T10:00:00.000Z"),
      endAt: null,
      timezone: "Asia/Kolkata",
      passwordHash: null,
      requireHostFirst: true,
      preventDuplicates,
      recurrence: null,
      createdAt: new Date("2026-11-24T10:00:00.000Z"),
      updatedAt: new Date("2026-11-24T10:00:00.000Z"),
    };
  }

  test("includes preventDuplicates true", () => {
    expect(toPublic(row(true)).preventDuplicates).toBe(true);
  });

  test("includes preventDuplicates false", () => {
    expect(toPublic(row(false)).preventDuplicates).toBe(false);
  });
});

describe("duplicateMeeting", () => {
  function row(preventDuplicates: boolean): MeetingRow {
    return {
      id: "507f1f77bcf86cd799439011",
      code: "Ab3dEf7hJk",
      title: "Maths 101",
      description: null,
      ownerId: "owner-1",
      ownerName: "Ana",
      type: "scheduled",
      status: "scheduled",
      startAt: new Date("2026-11-25T10:00:00.000Z"),
      endAt: null,
      timezone: "Asia/Kolkata",
      passwordHash: null,
      requireHostFirst: true,
      preventDuplicates,
      recurrence: null,
      createdAt: new Date("2026-11-24T10:00:00.000Z"),
      updatedAt: new Date("2026-11-24T10:00:00.000Z"),
    };
  }

  test("a copy keeps preventDuplicates true", async () => {
    mocks.create.mockClear();
    await duplicateMeeting(row(true));
    expect(mocks.create.mock.calls[0][0].data.preventDuplicates).toBe(true);
  });

  test("a copy keeps preventDuplicates false", async () => {
    mocks.create.mockClear();
    await duplicateMeeting(row(false));
    expect(mocks.create.mock.calls[0][0].data.preventDuplicates).toBe(false);
  });
});
