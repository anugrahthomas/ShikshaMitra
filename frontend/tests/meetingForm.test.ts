import { describe, expect, test } from "vitest";
import {
  buildCreateMeetingInput,
  buildRecurrence,
  buildUpdateMeetingInput,
  type MeetingFormInput,
} from "../src/meetings/meetingForm.ts";

/**
 * The Meetings page form payloads: the create/edit bodies carry the
 * "require the host to join first" flag exactly as the checkbox sets
 * it, and the rest of the payload is unchanged.
 */

function form(overrides: Partial<MeetingFormInput> = {}): MeetingFormInput {
  return {
    code: null,
    title: "Maths 101",
    description: "",
    start: "2026-11-25T10:00",
    end: "2026-11-25T11:00",
    timezone: "Asia/Kolkata",
    password: "",
    clearPassword: false,
    requireHostFirst: true,
    preventDuplicates: true,
    recurrence: "none",
    interval: 1,
    endMode: "never",
    count: 10,
    until: "",
    ...overrides,
  };
}

describe("buildCreateMeetingInput", () => {
  test("sends requireHostFirst true when the box is checked (the default)", () => {
    const body = buildCreateMeetingInput(form());
    expect(body.requireHostFirst).toBe(true);
    expect(body.type).toBe("scheduled");
    expect(body.title).toBe("Maths 101");
  });

  test("sends requireHostFirst false when the box is unchecked", () => {
    const body = buildCreateMeetingInput(form({ requireHostFirst: false }));
    expect(body.requireHostFirst).toBe(false);
  });

  test("sends preventDuplicates true when the box is checked (the default)", () => {
    const body = buildCreateMeetingInput(form());
    expect(body.preventDuplicates).toBe(true);
  });

  test("sends preventDuplicates false when the box is unchecked", () => {
    const body = buildCreateMeetingInput(form({ preventDuplicates: false }));
    expect(body.preventDuplicates).toBe(false);
  });

  test("the rest of the create payload is unchanged", () => {
    const body = buildCreateMeetingInput(
      form({ description: "Fractions", password: "class123" }),
    );
    expect(body.description).toBe("Fractions");
    expect(body.password).toBe("class123");
    expect(body.timezone).toBe("Asia/Kolkata");
    expect(body.startAt).toBe(new Date("2026-11-25T10:00").toISOString());
    expect(body.endAt).toBe(new Date("2026-11-25T11:00").toISOString());
    expect(body.recurrence).toBe(undefined);
  });

  test("a blank description and password are omitted, not sent empty", () => {
    const body = buildCreateMeetingInput(form());
    expect(body.description).toBe(undefined);
    expect(body.password).toBe(undefined);
  });
});

describe("buildUpdateMeetingInput", () => {
  test("sends requireHostFirst true and false on edit", () => {
    expect(buildUpdateMeetingInput(form({ code: "Ab3dEf7hJk" })).requireHostFirst).toBe(true);
    expect(
      buildUpdateMeetingInput(form({ code: "Ab3dEf7hJk", requireHostFirst: false }))
        .requireHostFirst,
    ).toBe(false);
  });

  test("sends preventDuplicates true and false on edit", () => {
    expect(buildUpdateMeetingInput(form({ code: "Ab3dEf7hJk" })).preventDuplicates).toBe(true);
    expect(
      buildUpdateMeetingInput(form({ code: "Ab3dEf7hJk", preventDuplicates: false }))
        .preventDuplicates,
    ).toBe(false);
  });

  test("the rest of the update payload is unchanged", () => {
    const body = buildUpdateMeetingInput(
      form({ code: "Ab3dEf7hJk", description: "Fractions" }),
    );
    expect(body.title).toBe("Maths 101");
    expect(body.description).toBe("Fractions");
    expect(body.startAt).toBe(new Date("2026-11-25T10:00").toISOString());
    expect(body.endAt).toBe(new Date("2026-11-25T11:00").toISOString());
    expect(body.timezone).toBe("Asia/Kolkata");
    expect(body.recurrence).toBe(null);
    expect(body.password).toBe(undefined);
  });

  test("a blank description clears it, and clearPassword sends an empty password", () => {
    const body = buildUpdateMeetingInput(form({ code: "Ab3dEf7hJk", clearPassword: true }));
    expect(body.description).toBe(null);
    expect(body.password).toBe("");
  });

  test("a new password is sent when one is typed", () => {
    const body = buildUpdateMeetingInput(form({ code: "Ab3dEf7hJk", password: "newpass" }));
    expect(body.password).toBe("newpass");
  });
});

describe("buildRecurrence", () => {
  test("no recurrence gives null", () => {
    expect(buildRecurrence(form())).toBe(null);
  });

  test("a weekly rule with a count keeps its shape", () => {
    const rule = buildRecurrence(form({ recurrence: "weekly", interval: 2, endMode: "count", count: 5 }));
    expect(rule).toEqual({ freq: "weekly", interval: 2, count: 5 });
  });
});
