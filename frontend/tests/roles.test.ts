import { describe, expect, test } from "vitest";
import {
  CLASSROOM_ROLE_LABELS,
  canAdmitAllWaitingRole,
  canManageRoles,
  canModerateRole,
  canRemoveParticipantRole,
  classroomRoleRank,
} from "../src/call/protocol.ts";

describe("canModerateRole", () => {
  test("host, co-host and teacher may moderate; students may not", () => {
    expect(canModerateRole("host")).toBe(true);
    expect(canModerateRole("co-host")).toBe(true);
    expect(canModerateRole("teacher")).toBe(true);
    expect(canModerateRole("student")).toBe(false);
  });
});

describe("canManageRoles", () => {
  test("only the host may change roles and end the meeting", () => {
    expect(canManageRoles("host")).toBe(true);
    expect(canManageRoles("co-host")).toBe(false);
    expect(canManageRoles("teacher")).toBe(false);
    expect(canManageRoles("student")).toBe(false);
  });
});

describe("classroomRoleRank", () => {
  test("ranks host above co-host above teacher above student, mirroring the server", () => {
    expect(classroomRoleRank("host")).toBe(3);
    expect(classroomRoleRank("co-host")).toBe(2);
    expect(classroomRoleRank("teacher")).toBe(1);
    expect(classroomRoleRank("student")).toBe(0);
  });
});

describe("canRemoveParticipantRole", () => {
  test("the host can remove anyone; the host row stays unremovable only because nothing outranks host", () => {
    expect(canRemoveParticipantRole("host", "co-host")).toBe(true);
    expect(canRemoveParticipantRole("host", "teacher")).toBe(true);
    expect(canRemoveParticipantRole("host", "student")).toBe(true);
    expect(canRemoveParticipantRole("host", "host")).toBe(false);
  });

  test("a teacher cannot remove a co-host, and a co-host cannot remove a co-host", () => {
    expect(canRemoveParticipantRole("teacher", "co-host")).toBe(false);
    expect(canRemoveParticipantRole("co-host", "co-host")).toBe(false);
  });

  test("a co-host can remove a teacher, a teacher can remove a student, a student can remove nobody", () => {
    expect(canRemoveParticipantRole("co-host", "teacher")).toBe(true);
    expect(canRemoveParticipantRole("teacher", "student")).toBe(true);
    expect(canRemoveParticipantRole("student", "student")).toBe(false);
    expect(canRemoveParticipantRole("student", "teacher")).toBe(false);
  });
});

describe("canAdmitAllWaitingRole", () => {
  test("only the host and a co-host see the Admit all button; teachers do not", () => {
    expect(canAdmitAllWaitingRole("host")).toBe(true);
    expect(canAdmitAllWaitingRole("co-host")).toBe(true);
    expect(canAdmitAllWaitingRole("teacher")).toBe(false);
    expect(canAdmitAllWaitingRole("student")).toBe(false);
  });
});

describe("CLASSROOM_ROLE_LABELS", () => {
  test("every role has a short label", () => {
    expect(CLASSROOM_ROLE_LABELS.host).toBe("Host");
    expect(CLASSROOM_ROLE_LABELS["co-host"]).toBe("Co-host");
    expect(CLASSROOM_ROLE_LABELS.teacher).toBe("Teacher");
    expect(CLASSROOM_ROLE_LABELS.student).toBe("Student");
  });
});
