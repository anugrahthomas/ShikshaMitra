import { afterEach, expect, test, vi } from "vitest";
import { authApi, type User } from "../src/store/authApi.ts";
import { loggedOut, setCredentials } from "../src/store/authSlice.ts";
import { store } from "../src/store/index.ts";

const user: User = {
  id: "student-1", name: "Student", email: "student@example.test", emailVerified: true,
  avatarUrl: null, phone: null, phoneVerified: false, role: "student", isAdmin: false, status: "active",
  twoFactorEnabled: false, providers: { google: true, github: false }, createdAt: 0,
};
const credentials = { user, accessToken: "new-session" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json" },
});

afterEach(() => {
  store.dispatch(authApi.util.resetApiState());
  store.dispatch(loggedOut());
  vi.unstubAllGlobals();
});

test("OAuth completes with its own token even while the startup profile request is pending", async () => {
  let resolveStartup: (response: Response) => void = () => {};
  const startup = new Promise<Response>((resolve) => { resolveStartup = resolve; });
  const fetch = vi.fn((request: Request) => {
    if (request.headers.get("Authorization") === "Bearer new-session") return Promise.resolve(json({ user }));
    return startup;
  });
  vi.stubGlobal("fetch", fetch);

  const restoring = store.dispatch(authApi.endpoints.getMe.initiate());
  const oauth = await store.dispatch(authApi.endpoints.completeOAuth.initiate("new-session")).unwrap();
  expect(oauth).toEqual(credentials);
  expect(store.getState().auth).toEqual(credentials);

  resolveStartup(json({ error: "missing access token" }, 401));
  await restoring.unwrap();
  expect(store.getState().auth).toEqual(credentials);
  expect(fetch.mock.calls.every(([request]) => new URL(request.url).pathname.endsWith("/me"))).toBe(true);
});

test("a rejected refresh cannot clear newer credentials", async () => {
  let rejectRefresh: (response: Response) => void = () => {};
  const pending = new Promise<Response>((resolve) => { rejectRefresh = resolve; });
  const fetch = vi.fn((request: Request) => new URL(request.url).pathname.endsWith("/refresh")
    ? pending
    : Promise.resolve(json({ error: "unauthorized" }, 401)));
  vi.stubGlobal("fetch", fetch);

  const restoring = store.dispatch(authApi.endpoints.getMe.initiate());
  await vi.waitFor(() => expect(fetch.mock.calls.some(([request]) => request.url.endsWith("/refresh"))).toBe(true));
  store.dispatch(setCredentials(credentials));
  rejectRefresh(json({ error: "expired refresh" }, 401));
  await restoring;
  expect(store.getState().auth).toEqual(credentials);
});

test("password sign-in lets startup rotation finish and does not refresh invalid credentials", async () => {
  let finishRefresh: (response: Response) => void = () => {};
  const refresh = new Promise<Response>((resolve) => { finishRefresh = resolve; });
  const fetch = vi.fn((request: Request) => {
    const path = new URL(request.url).pathname;
    if (path.endsWith("/refresh")) return refresh;
    if (path.endsWith("/login")) return Promise.resolve(json({ error: "invalid email or password" }, 401));
    return Promise.resolve(json({ error: "unauthorized" }, 401));
  });
  vi.stubGlobal("fetch", fetch);

  const restoring = store.dispatch(authApi.endpoints.getMe.initiate());
  await vi.waitFor(() => expect(fetch.mock.calls.some(([request]) => request.url.endsWith("/refresh"))).toBe(true));
  const signIn = store.dispatch(authApi.endpoints.login.initiate({ email: user.email, password: "wrong" }));
  expect(fetch.mock.calls.some(([request]) => request.url.endsWith("/login"))).toBe(false);
  finishRefresh(json({ error: "expired refresh" }, 401));
  await restoring;
  await expect(signIn.unwrap()).rejects.toMatchObject({ status: 401, data: { error: "invalid email or password" } });
  expect(fetch.mock.calls.filter(([request]) => request.url.endsWith("/refresh"))).toHaveLength(1);
  expect(fetch.mock.calls.filter(([request]) => request.url.endsWith("/login"))).toHaveLength(1);
});

test("a delayed profile from the previous session cannot replace a newly signed-in user", async () => {
  let resolvePrevious: (response: Response) => void = () => {};
  const previous = new Promise<Response>((resolve) => { resolvePrevious = resolve; });
  const previousUser = { ...user, id: "previous-user" };
  const fetch = vi.fn((request: Request) => request.headers.get("Authorization") === "Bearer old-session"
    ? previous
    : Promise.resolve(json({ user })));
  vi.stubGlobal("fetch", fetch);

  store.dispatch(setCredentials({ user: previousUser, accessToken: "old-session" }));
  const restoring = store.dispatch(authApi.endpoints.getMe.initiate());
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  store.dispatch(setCredentials(credentials));
  resolvePrevious(json({ user: previousUser }));
  await restoring.unwrap();
  expect(store.getState().auth).toEqual(credentials);
});
