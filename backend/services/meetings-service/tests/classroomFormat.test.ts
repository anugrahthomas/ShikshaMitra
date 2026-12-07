import { expect, test } from "vitest";
import { createMeetingSchema, updateMeetingSchema } from "../src/validation.js";

test("accepts staged and audio-only formats on creation and edit", () => {
  for (const format of ["interactive", "audio-only", "webinar", "large-classroom"]) {
    expect(createMeetingSchema.parse({ title: "Class", type: "instant", format }).format).toBe(format);
    expect(updateMeetingSchema.parse({ format }).format).toBe(format);
  }
  expect(updateMeetingSchema.safeParse({ format: "unknown" }).success).toBe(false);
});
