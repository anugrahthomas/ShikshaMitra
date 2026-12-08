import { expect, test } from "vitest";
import authReducer, { loggedOut, selectCanManageUsers, setAccessToken, setCredentials } from "../src/store/authSlice.ts";
import type { AuthResponse } from "../src/store/authApi.ts";

function freshState() {
  return authReducer(undefined, { type: "@@INIT" });
}

function credentials(): AuthResponse {
  return {
    accessToken: "token-1",
    user: {
      id: "user-1",
      name: "Ana",
      email: "ana@example.com",
      emailVerified: true,
      avatarUrl: null,
      phone: null,
      phoneVerified: false,
      role: "teacher",
      isAdmin: false,
      status: "active",
      twoFactorEnabled: false,
      providers: { google: false, github: false },
      createdAt: 1762300000000,
    },
  };
}

test("auth starts logged out", () => {
  expect(freshState()).toEqual({ accessToken: null, user: null });
});

test("user management requires active admin permission independently of classroom role", () => {
  const { user, accessToken } = credentials();
  expect(selectCanManageUsers({ auth: freshState() })).toBe(false);
  expect(selectCanManageUsers({ auth: { user, accessToken } })).toBe(false);
  const admin = { ...user, role: "student" as const, isAdmin: true };
  expect(selectCanManageUsers({ auth: { user: admin, accessToken } })).toBe(true);
  expect(selectCanManageUsers({ auth: { user: { ...admin, status: "suspended" }, accessToken } })).toBe(false);
});

test("setCredentials stores token and user", () => {
  const state = authReducer(freshState(), setCredentials(credentials()));
  expect(state.accessToken).toBe("token-1");
  expect(state.user?.email).toBe("ana@example.com");
  expect(state.user?.role).toBe("teacher");
});

test("User.createdAt is epoch-ms, as the backend sends it", () => {
  const state = authReducer(freshState(), setCredentials(credentials()));
  expect(typeof state.user?.createdAt).toBe("number");
  expect(state.user?.createdAt).toBe(1762300000000);
});

test("setAccessToken replaces only the token", () => {
  let state = authReducer(freshState(), setCredentials(credentials()));
  state = authReducer(state, setAccessToken("token-2"));
  expect(state.accessToken).toBe("token-2");
  expect(state.user?.id).toBe("user-1");
});

test("loggedOut clears token and user", () => {
  const state = authReducer(
    authReducer(freshState(), setCredentials(credentials())),
    loggedOut(),
  );
  expect(state).toEqual({ accessToken: null, user: null });
});
