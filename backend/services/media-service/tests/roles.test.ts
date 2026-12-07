import { describe, expect, test } from "vitest";
import {
  canAdmitAllWaiting,
  canManageRoles,
  canModerate,
  canRemoveParticipant,
  classroomRoleRank,
  isClassroomRole,
  isJoinableClassroomRole,
} from "../src/signaling/validation.ts";

describe("isClassroomRole", () => {
  test("accepts the four roles and nothing else", () => {
    expect(isClassroomRole("host")).toBe(true);
    expect(isClassroomRole("co-host")).toBe(true);
    expect(isClassroomRole("teacher")).toBe(true);
    expect(isClassroomRole("student")).toBe(true);
    expect(isClassroomRole("admin")).toBe(false);
    expect(isClassroomRole("HOST")).toBe(false);
    expect(isClassroomRole("")).toBe(false);
    expect(isClassroomRole(undefined)).toBe(false);
    expect(isClassroomRole(null)).toBe(false);
    expect(isClassroomRole(42)).toBe(false);
  });
});

describe("isJoinableClassroomRole", () => {
  test("only teacher and student may be asked for on join", () => {
    expect(isJoinableClassroomRole("teacher")).toBe(true);
    expect(isJoinableClassroomRole("student")).toBe(true);
    expect(isJoinableClassroomRole("host")).toBe(false);
    expect(isJoinableClassroomRole("co-host")).toBe(false);
    expect(isJoinableClassroomRole(undefined)).toBe(false);
  });
});

describe("canModerate", () => {
  test("host, co-host and teacher may moderate; students may not", () => {
    expect(canModerate("host")).toBe(true);
    expect(canModerate("co-host")).toBe(true);
    expect(canModerate("teacher")).toBe(true);
    expect(canModerate("student")).toBe(false);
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
  test("ranks host above co-host above teacher above student", () => {
    expect(classroomRoleRank("host")).toBe(3);
    expect(classroomRoleRank("co-host")).toBe(2);
    expect(classroomRoleRank("teacher")).toBe(1);
    expect(classroomRoleRank("student")).toBe(0);
    expect(classroomRoleRank("host")).toBeGreaterThan(classroomRoleRank("co-host"));
    expect(classroomRoleRank("co-host")).toBeGreaterThan(classroomRoleRank("teacher"));
    expect(classroomRoleRank("teacher")).toBeGreaterThan(classroomRoleRank("student"));
  });
});

describe("canRemoveParticipant", () => {
  test("the host can remove anyone (host immunity needs no special case)", () => {
    expect(canRemoveParticipant("host", "co-host")).toBe(true);
    expect(canRemoveParticipant("host", "teacher")).toBe(true);
    expect(canRemoveParticipant("host", "student")).toBe(true);
  });

  test("a co-host can remove teachers and students, but not a co-host or the host", () => {
    expect(canRemoveParticipant("co-host", "teacher")).toBe(true);
    expect(canRemoveParticipant("co-host", "student")).toBe(true);
    expect(canRemoveParticipant("co-host", "co-host")).toBe(false);
    expect(canRemoveParticipant("co-host", "host")).toBe(false);
  });

  test("a teacher can remove students only — not a co-host, a teacher, or the host", () => {
    expect(canRemoveParticipant("teacher", "student")).toBe(true);
    expect(canRemoveParticipant("teacher", "teacher")).toBe(false);
    expect(canRemoveParticipant("teacher", "co-host")).toBe(false);
    expect(canRemoveParticipant("teacher", "host")).toBe(false);
  });

  test("a student can remove nobody, not even another student", () => {
    expect(canRemoveParticipant("student", "student")).toBe(false);
    expect(canRemoveParticipant("student", "teacher")).toBe(false);
    expect(canRemoveParticipant("student", "co-host")).toBe(false);
    expect(canRemoveParticipant("student", "host")).toBe(false);
  });
});

describe("canAdmitAllWaiting", () => {
  test("only the host and a co-host may admit the whole waiting room", () => {
    expect(canAdmitAllWaiting("host")).toBe(true);
    expect(canAdmitAllWaiting("co-host")).toBe(true);
    expect(canAdmitAllWaiting("teacher")).toBe(false);
    expect(canAdmitAllWaiting("student")).toBe(false);
  });
});
