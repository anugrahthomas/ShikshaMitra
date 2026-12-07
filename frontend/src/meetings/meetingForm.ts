import type { ClassroomFormat } from "../call/classroomFormats.ts";
import type { CreateMeetingInput, RecurrenceRule, UpdateMeetingInput } from "../store/meetingsApi.ts";
import { fromInputValue } from "./dates.ts";

/**
 * The Meetings page create/edit form, as pure input for the payload
 * builders below. The page's FormState is this shape; keeping the
 * builders here (instead of inline in submitForm) makes what the
 * form sends unit-testable without rendering the page.
 */
export interface MeetingFormInput {
  code: string | null;
  title: string;
  format?: ClassroomFormat;
  description: string;
  start: string;
  end: string;
  timezone: string;
  password: string;
  clearPassword: boolean;
  recurrence: "none" | "daily" | "weekly" | "monthly";
  interval: number;
  endMode: "never" | "count" | "until";
  count: number;
  until: string;
  /** joiners wait until the host joins; on by default for scheduled meetings */
  requireHostFirst: boolean;
  /** one session per signed-in account; on by default for scheduled meetings */
  preventDuplicates: boolean;
}

export function buildRecurrence(form: MeetingFormInput): RecurrenceRule | null {
  if (form.recurrence === "none") return null;
  const rule: RecurrenceRule = { freq: form.recurrence, interval: Math.max(1, form.interval) };
  if (form.endMode === "count") rule.count = Math.max(1, form.count);
  if (form.endMode === "until" && form.until) {
    // until is an instant, inclusive: send the end of the chosen day.
    const until = new Date(form.until + "T23:59:59");
    rule.until = until.toISOString();
  }
  return rule;
}

/**
 * The create-meeting body for a filled-in form. Callers validate the
 * title and start time first (the page's submitForm does); the
 * builders assume they are valid.
 */
export function buildCreateMeetingInput(form: MeetingFormInput): CreateMeetingInput {
  const startAt = fromInputValue(form.start);
  const endAt = form.end ? fromInputValue(form.end) : null;
  const recurrence = buildRecurrence(form);
  return {
    title: form.title.trim(),
    ...(form.format ? { format: form.format } : {}),
    description: form.description.trim() === "" ? undefined : form.description.trim(),
    type: "scheduled",
    startAt: startAt.toISOString(),
    endAt: endAt ? endAt.toISOString() : undefined,
    timezone: form.timezone,
    password: form.password.trim() === "" ? undefined : form.password.trim(),
    recurrence: recurrence ?? undefined,
    requireHostFirst: form.requireHostFirst,
    preventDuplicates: form.preventDuplicates,
  };
}

/** The update-meeting body for a filled-in form (form.code is set). */
export function buildUpdateMeetingInput(form: MeetingFormInput): UpdateMeetingInput {
  const startAt = fromInputValue(form.start);
  const endAt = form.end ? fromInputValue(form.end) : null;
  const body: UpdateMeetingInput = {
    title: form.title.trim(),
    ...(form.format ? { format: form.format } : {}),
    description: form.description.trim() === "" ? null : form.description.trim(),
    startAt: startAt.toISOString(),
    endAt: endAt ? endAt.toISOString() : null,
    timezone: form.timezone,
    recurrence: buildRecurrence(form),
    requireHostFirst: form.requireHostFirst,
    preventDuplicates: form.preventDuplicates,
  };
  if (form.clearPassword) body.password = "";
  else if (form.password.trim() !== "") body.password = form.password.trim();
  return body;
}
