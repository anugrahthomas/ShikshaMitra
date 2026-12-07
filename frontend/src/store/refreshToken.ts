import { fetchBaseQuery, type BaseQueryApi } from "@reduxjs/toolkit/query/react";

// The gateway base URL, read here instead of from authApi: authApi imports
// this module, so importing API_URL back from it would be a cycle that
// crashes on the uninitialized binding.
const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined) ?? "https://localhost:3000";

/**
 * One shared in-flight refresh for every API slice.
 *
 * Without this, two queries 401ing at the same moment each fire their own
 * /refresh: the first rotates the refresh token, the second presents the
 * revoked token and logs the user out mid-session. With the mutex, every
 * concurrent 401 waits on the same refresh and retries with the new token.
 * Plain action objects avoid an import cycle with authSlice.
 */

const authBaseQuery = fetchBaseQuery({
  baseUrl: `${API_URL}/api/auth`,
  credentials: "include",
  timeout: 15_000,
});

type RefreshSession = { accessToken: string | null; user: unknown };
const readSession = (api: BaseQueryApi) => (api.getState() as { auth: RefreshSession }).auth;
export const currentAccessToken = (api: BaseQueryApi) => readSession(api).accessToken;

let inflight: { session: RefreshSession; task: Promise<string | null> } | undefined;
let sessionChanges = 0;

/** Let a pending rotation finish before a password flow writes its new cookie. */
export async function changeSession<T>(send: () => Promise<T>): Promise<T> {
  sessionChanges += 1;
  try {
    await inflight?.task;
    return await send();
  } finally {
    sessionChanges -= 1;
  }
}

export function refreshAccessToken(api: BaseQueryApi): Promise<string | null> {
  if (sessionChanges > 0) return Promise.resolve(null);
  const session = readSession(api);
  if (inflight?.session === session) return inflight.task;
  const task = (async () => {
    const result = await authBaseQuery({ url: "/refresh", method: "POST" }, api, {});
    // A refresh issued before login or logout must not restore stale
    // credentials or clear the newer session when its response arrives.
    if (readSession(api) !== session) return null;

    const token = (result.data as { accessToken?: string } | undefined)?.accessToken ?? null;
    if (token) {
      api.dispatch({ type: "auth/setAccessToken", payload: token });
    } else if (result.error?.status === 401 || result.error?.status === 403) {
      api.dispatch({ type: "auth/loggedOut" });
    }
    return token;
  })().finally(() => {
    if (inflight?.task === task) inflight = undefined;
  });
  inflight = { session, task };
  return task;
}
