import { Readable } from "node:stream";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  listUsers: vi.fn(),
  updateUser: vi.fn(),
  findByEmail: vi.fn(),
  findInviteByTokenHash: vi.fn(),
  createInvite: vi.fn(),
  listInvites: vi.fn(),
  createUser: vi.fn(),
  revokeOtherRefreshTokens: vi.fn(),
  sendTemplate: vi.fn(),
}));

vi.mock("../src/db.js", () => ({
  prisma: { user: { findUnique: mocks.findUnique, updateMany: mocks.updateMany } },
}));
vi.mock("../src/store/userStore.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../src/store/userStore.js")>(),
  listUsers: mocks.listUsers,
  updateUser: mocks.updateUser,
  findByEmail: mocks.findByEmail,
  findInviteByTokenHash: mocks.findInviteByTokenHash,
  createInvite: mocks.createInvite,
  listInvites: mocks.listInvites,
  createUser: mocks.createUser,
}));
vi.mock("../src/services/session.js", () => ({
  revokeOtherRefreshTokens: mocks.revokeOtherRefreshTokens,
}));
vi.mock("../src/services/emailClient.js", () => ({ sendTemplate: mocks.sendTemplate }));

process.env.JWT_SECRET = "test-secret-that-is-long-enough-1234";
const { default: router } = await import("../src/routes/admin.js");
const { signAccessToken, verifyAccessToken } = await import("../src/services/tokens.js");
const { setAdminAccessForEmail } = await import("../src/store/userStore.js");

const userId = "65f05df56be4f04e676960aa";
const memberId = "65f05df56be4f04e676960ab";
const account = { id: userId, email: "admin@example.test", name: "Ana" };
const teacherToken = signAccessToken({ ...account, role: "teacher" });
const studentToken = signAccessToken({ ...account, role: "student" });

interface RouteRequest {
  method?: string;
  path: string;
  token?: string;
  body?: unknown;
  csv?: string;
}

// Exercise the actual Express router and middleware without opening a network port.
function request({ method = "GET", path, token, body, csv }: RouteRequest) {
  const boundary = "test-boundary";
  const upload = csv === undefined ? "" :
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="users.csv"\r\nContent-Type: text/csv\r\n\r\n${csv}\r\n--${boundary}--\r\n`;
  const headers: Record<string, string> = {};
  if (token) headers.authorization = "Bearer " + token;
  if (upload) {
    headers["content-type"] = "multipart/form-data; boundary=" + boundary;
    headers["content-length"] = String(Buffer.byteLength(upload));
  }
  const req = Object.assign(Readable.from(upload ? [Buffer.from(upload)] : []), {
    method, url: path, headers, body, query: {},
  }) as unknown as Request;

  return new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    let status = 200;
    const res = {
      status(code: number) {
        status = code;
        return this;
      },
      json(payload: unknown) {
        resolve({ status, body: payload });
        return this;
      },
    } as unknown as Response;
    router(req, res, (error?: unknown) => reject(error ?? new Error("Route did not respond")));
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findUnique.mockResolvedValue({ isAdmin: true, status: "active" });
  mocks.listUsers.mockResolvedValue([]);
  mocks.listInvites.mockResolvedValue([]);
});

describe("admin routes", () => {
  test.each([
    ["GET", "/admin/users"],
    ["PATCH", `/admin/users/${memberId}/role`],
    ["PATCH", `/admin/users/${memberId}/status`],
    ["GET", "/admin/invites"],
    ["POST", "/admin/invites"],
    ["POST", "/admin/users/import"],
  ])("%s %s denies guests, teachers, and students without explicit permission", async (method, path) => {
    expect((await request({ method, path })).status).toBe(401);
    expect(mocks.findUnique).not.toHaveBeenCalled();
    mocks.findUnique.mockResolvedValue({ isAdmin: null, status: "active" });
    for (const token of [teacherToken, studentToken]) {
      expect((await request({ method, path, token })).status).toBe(403);
    }
    for (const operation of [
      mocks.listUsers, mocks.updateUser, mocks.listInvites, mocks.findByEmail,
      mocks.createInvite, mocks.createUser, mocks.sendTemplate, mocks.revokeOtherRefreshTokens,
    ]) {
      expect(operation).not.toHaveBeenCalled();
    }
  });

  test("an administrator retains their classroom role and can list users and invitations", async () => {
    expect(verifyAccessToken(studentToken).role).toBe("student");
    expect(await request({ path: "/admin/users", token: studentToken })).toEqual({
      status: 200, body: { users: [] },
    });
    expect(await request({ path: "/admin/invites", token: studentToken })).toEqual({
      status: 200, body: { invites: [] },
    });
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { id: userId }, select: { isAdmin: true, status: true },
    });
  });

  test("suspension or revocation denies the same access token immediately", async () => {
    const input = { path: "/admin/users", token: teacherToken };
    expect((await request(input)).status).toBe(200);
    mocks.findUnique.mockResolvedValueOnce({ isAdmin: true, status: "suspended" });
    expect((await request(input)).status).toBe(403);
    mocks.findUnique.mockResolvedValueOnce({ isAdmin: false, status: "active" });
    expect((await request(input)).status).toBe(403);
    mocks.findUnique.mockResolvedValueOnce(null);
    expect((await request(input)).status).toBe(403);
    expect(mocks.listUsers).toHaveBeenCalledTimes(1);
  });

  test("a failed permission lookup cannot reach an admin operation", async () => {
    const error = new Error("database unavailable");
    mocks.findUnique.mockRejectedValueOnce(error);
    await expect(request({ path: "/admin/users", token: teacherToken })).rejects.toBe(error);
    expect(mocks.listUsers).not.toHaveBeenCalled();
  });

  test("an administrator can change classroom role and suspend or reactivate another account", async () => {
    mocks.updateUser.mockImplementation(async (id, patch) => ({ id, ...patch }));
    for (const [field, value] of [
      ["role", "teacher"], ["status", "suspended"], ["status", "active"],
    ]) {
      expect((await request({
        method: "PATCH", path: `/admin/users/${memberId}/${field}`,
        token: studentToken, body: { [field]: value, isAdmin: true },
      })).status).toBe(200);
      expect(mocks.updateUser).toHaveBeenLastCalledWith(memberId, { [field]: value });
    }
    expect(mocks.revokeOtherRefreshTokens).toHaveBeenCalledExactlyOnceWith(memberId);
  });

  test("an administrator can invite a teacher and invite validation stays public", async () => {
    const invite = { email: "teacher@example.test", role: "teacher", expiresAt: Date.now() + 60_000 };
    mocks.createInvite.mockResolvedValue(invite);
    mocks.findInviteByTokenHash.mockResolvedValue(invite);
    expect(await request({
      method: "POST", path: "/admin/invites", token: studentToken, body: { ...invite, isAdmin: true },
    })).toEqual({ status: 201, body: { invite } });
    expect(mocks.createInvite.mock.calls[0][0]).not.toHaveProperty("isAdmin");
    expect((await request({ path: "/invites/example/validate" })).body).toEqual({
      valid: true, email: invite.email, role: "teacher",
    });
    expect(mocks.findUnique).toHaveBeenCalledTimes(1);
  });

  test("an administrator can import classroom accounts without granting admin access", async () => {
    mocks.createUser.mockImplementation(async (input) => ({ ...input, id: memberId }));
    expect(await request({
      method: "POST", path: "/admin/users/import", token: studentToken,
      csv: "name,email,role,isAdmin\nTeacher,teacher@example.test,teacher,true",
    })).toEqual({ status: 201, body: { created: ["teacher@example.test"], skipped: [], errors: [] } });
    expect(mocks.createUser.mock.calls[0][0]).not.toHaveProperty("isAdmin");
  });
});

test("operator grants only apply to an active account and revocation can clear a suspended account", async () => {
  mocks.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
  expect(await setAdminAccessForEmail(" ANA@example.test ", true)).toBe(false);
  expect(mocks.updateMany).toHaveBeenNthCalledWith(1, {
    where: { email: "ana@example.test", status: "active" }, data: { isAdmin: true },
  });
  expect(await setAdminAccessForEmail("ana@example.test", false)).toBe(true);
  expect(mocks.updateMany).toHaveBeenNthCalledWith(2, {
    where: { email: "ana@example.test" }, data: { isAdmin: false },
  });
});
