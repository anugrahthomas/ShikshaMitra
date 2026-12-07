import { describe, expect, test } from "vitest";
import { buildJoinRoomPayload } from "../src/call/protocol.ts";

/**
 * The join-room payload CallEngine.join emits (see engine.ts): the
 * link page's password-unlock token rides along as joinToken, and
 * every optional field that is absent stays off the wire entirely.
 */

describe("buildJoinRoomPayload", () => {
  test("passes joinToken through when present", () => {
    const payload = buildJoinRoomPayload({
      roomId: "Ab3dEf7hJk",
      name: "Ana",
      role: "student",
      meetingId: "Ab3dEf7hJk",
      joinToken: "eyJhbGciOiJIUzI1NiJ9.test",
    });
    expect(payload.joinToken).toBe("eyJhbGciOiJIUzI1NiJ9.test");
    expect(payload.roomId).toBe("Ab3dEf7hJk");
    expect(payload.name).toBe("Ana");
    expect(payload.role).toBe("student");
    expect(payload.meetingId).toBe("Ab3dEf7hJk");
  });

  test("omits joinToken when absent", () => {
    const payload = buildJoinRoomPayload({
      roomId: "ABC123",
      name: "Bo",
      role: "student",
    });
    expect("joinToken" in payload).toBe(false);
    expect(payload.joinToken).toBe(undefined);
  });

  test("omits every absent optional field, keeps the ones given", () => {
    const bare = buildJoinRoomPayload({ roomId: "ABC123", name: "Bo", role: "host" });
    expect(bare).toEqual({ roomId: "ABC123", name: "Bo", role: "host" });
    const full = buildJoinRoomPayload({
      roomId: "Ab3dEf7hJk",
      name: "Ana",
      avatarUrl: "https://localhost:3000/avatars/a.png",
      token: "access-token",
      role: "teacher",
      meetingId: "Ab3dEf7hJk",
      joinToken: "join-token",
    });
    expect(full).toEqual({
      roomId: "Ab3dEf7hJk",
      name: "Ana",
      avatarUrl: "https://localhost:3000/avatars/a.png",
      token: "access-token",
      role: "teacher",
      meetingId: "Ab3dEf7hJk",
      joinToken: "join-token",
    });
  });

  test("an explicitly undefined joinToken is omitted, not sent as undefined", () => {
    const payload = buildJoinRoomPayload({
      roomId: "Ab3dEf7hJk",
      name: "Ana",
      role: "student",
      meetingId: "Ab3dEf7hJk",
      joinToken: undefined,
    });
    expect("joinToken" in payload).toBe(false);
  });
});
