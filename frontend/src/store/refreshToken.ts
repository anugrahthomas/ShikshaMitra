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
});

let inflight: Promise<string | null> | null = null;

export function refreshAccessToken(api: BaseQueryApi): Promise<string | null> {
  if (!inflight) {
    inflight = (async () => {
      const result = await authBaseQuery({ url: "/refresh", method: "POST" }, api, {});
      const token = (result.data as { accessToken?: string } | undefined)?.accessToken ?? null;
      if (token) {
        api.dispatch({ type: "auth/setAccessToken", payload: token });
      } else {
        api.dispatch({ type: "auth/loggedOut" });
      }
      return token;
    })().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}
