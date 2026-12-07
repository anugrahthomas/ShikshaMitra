import { describe, expect, test } from "vitest";
import { isMeetingCode, newMeetingCode } from "../src/services/codes.js";
import {
  checkMeetingPassword,
  createMeetingSchema,
  hashMeetingPassword,
  updateMeetingSchema,
} from "../src/validation.js";

describe("meeting codes", () => {
  test("newMeetingCode is 10 URL-safe chars with no ambiguous lookalikes", () => {
    for (let i = 0; i < 50; i++) {
      const code = newMeetingCode();
      expect(code).toHaveLength(10);
      expect(code).toMatch(/^[A-Za-z0-9]{10}$/);
      expect(code).not.toMatch(/[0O1l]/);
      expect(isMeetingCode(code)).toBe(true);
    }
  });

  test("codes are (practically) unique across a batch", () => {
    const codes = new Set(Array.from({ length: 500 }, () => newMeetingCode()));
    expect(codes.size).toBe(500);
  });

  test("isMeetingCode rejects wrong lengths and bad characters", () => {
    expect(isMeetingCode("short")).toBe(false);
    expect(isMeetingCode("toolongcode12")).toBe(false);
    expect(isMeetingCode("bad-code!1")).toBe(false);
    expect(isMeetingCode("Ab3dEf7hJk")).toBe(true);
  });
});

describe("createMeetingSchema", () => {
  test("accepts a scheduled meeting with recurrence and a password", () => {
    const parsed = createMeetingSchema.parse({
      title: "Maths 101",
      description: "Fractions",
      startAt: "2026-11-25T10:00:00.000Z",
      endAt: "2026-11-25T11:00:00.000Z",
      timezone: "Asia/Kolkata",
      password: "class123",
      recurrence: { freq: "weekly", interval: 1, count: 10 },
    });
    expect(parsed.title).toBe("Maths 101");
    expect(parsed.recurrence?.freq).toBe("weekly");
  });

  test("an instant meeting needs no startAt", () => {
    const parsed = createMeetingSchema.parse({ type: "instant", title: "Quick call" });
    expect(parsed.type).toBe("instant");
  });

  test("a scheduled meeting without startAt is rejected", () => {
    expect(() => createMeetingSchema.parse({ title: "No time" })).toThrow();
  });

  test("count and until together are rejected", () => {
    expect(() =>
      createMeetingSchema.parse({
        title: "Bad rule",
        startAt: "2026-11-25T10:00:00.000Z",
        recurrence: { freq: "daily", interval: 1, count: 5, until: "2026-12-01T00:00:00.000Z" },
      }),
    ).toThrow();
  });

  test("an invalid timezone is rejected", () => {
    expect(() =>
      createMeetingSchema.parse({
        title: "Bad tz",
        startAt: "2026-11-25T10:00:00.000Z",
        timezone: "Mars/Olympus",
      }),
    ).toThrow();
  });

  test("a password shorter than 4 chars is rejected", () => {
    expect(() =>
      createMeetingSchema.parse({
        type: "instant",
        title: "Weak",
        password: "abc",
      }),
    ).toThrow();
  });

  test("an instant meeting with endAt is rejected", () => {
    expect(() =>
      createMeetingSchema.parse({
        type: "instant",
        title: "Quick call",
        endAt: "2026-11-25T11:00:00.000Z",
      }),
    ).toThrow(/instant meetings cannot have endAt or recurrence/);
  });

  test("an instant meeting with recurrence is rejected", () => {
    expect(() =>
      createMeetingSchema.parse({
        type: "instant",
        title: "Quick call",
        recurrence: { freq: "daily", interval: 1, count: 5 },
      }),
    ).toThrow(/instant meetings cannot have endAt or recurrence/);
  });

  test("a scheduled meeting may still carry endAt and recurrence", () => {
    const parsed = createMeetingSchema.parse({
      title: "Class",
      startAt: "2026-11-25T10:00:00.000Z",
      endAt: "2026-11-25T11:00:00.000Z",
      recurrence: { freq: "daily", interval: 1, count: 5 },
    });
    expect(parsed.endAt).toBe("2026-11-25T11:00:00.000Z");
    expect(parsed.recurrence?.freq).toBe("daily");
  });
});

describe("updateMeetingSchema", () => {
  test("an empty password clears it; omitting it leaves it alone", () => {
    expect(updateMeetingSchema.parse({ password: "" }).password).toBe("");
    expect(updateMeetingSchema.parse({ title: "New" }).password).toBe(undefined);
  });

  test("a 1-3 char password is rejected on update, like on create", () => {
    for (const bad of ["a", "ab", "abc"]) {
      expect(() => updateMeetingSchema.parse({ password: bad })).toThrow();
    }
  });

  test("a 4+ char password is accepted on update", () => {
    expect(updateMeetingSchema.parse({ password: "abcd" }).password).toBe("abcd");
    expect(updateMeetingSchema.parse({ password: "class123" }).password).toBe("class123");
  });

  test("recurrence can be cleared with null", () => {
    expect(updateMeetingSchema.parse({ recurrence: null }).recurrence).toBe(null);
  });
});

describe("meeting passwords", () => {
  test("hash then check round-trips, wrong password fails", async () => {
    const hash = await hashMeetingPassword("class123");
    expect(hash).not.toBe("class123");
    expect(await checkMeetingPassword("class123", hash)).toBe(true);
    expect(await checkMeetingPassword("wrong", hash)).toBe(false);
  });
});
