import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";
import type { RootState } from "./index.ts";

export const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:3000";

export interface User {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  avatarUrl: string | null;
  phone: string | null;
  providers: { google: boolean; github: boolean };
  createdAt: string;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
}

const baseQuery = fetchBaseQuery({
  baseUrl: `${API_URL}/api/auth`,
  credentials: "include", // refresh-token cookie
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as RootState).auth.accessToken;
    if (token) headers.set("authorization", `Bearer ${token}`);
    return headers;
  },
});

/**
 * On 401, silently refresh the access token (httpOnly cookie) and retry once.
 * Plain action objects avoid an import cycle with authSlice.
 */
const baseQueryWithReauth: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> =
  async (args, api, extraOptions) => {
    let result = await baseQuery(args, api, extraOptions);
    if (result.error && result.error.status === 401) {
      const url = typeof args === "string" ? args : args.url;
      if (url !== "/refresh" && url !== "/logout") {
        const refresh = await baseQuery({ url: "/refresh", method: "POST" }, api, extraOptions);
        const data = refresh.data as { accessToken?: string } | undefined;
        if (data?.accessToken) {
          api.dispatch({ type: "auth/setAccessToken", payload: data.accessToken });
          result = await baseQuery(args, api, extraOptions);
        } else {
          api.dispatch({ type: "auth/loggedOut" });
        }
      }
    }
    return result;
  };

export const authApi = createApi({
  reducerPath: "authApi",
  baseQuery: baseQueryWithReauth,
  tagTypes: ["Me"],
  endpoints: (b) => ({
    signup: b.mutation<AuthResponse, { name: string; email: string; password: string }>({
      query: (body) => ({ url: "/signup", method: "POST", body }),
      invalidatesTags: ["Me"],
    }),
    login: b.mutation<AuthResponse, { email: string; password: string }>({
      query: (body) => ({ url: "/login", method: "POST", body }),
      invalidatesTags: ["Me"],
    }),
    logout: b.mutation<{ ok: boolean }, void>({
      query: () => ({ url: "/logout", method: "POST" }),
    }),
    refresh: b.mutation<{ accessToken: string }, void>({
      query: () => ({ url: "/refresh", method: "POST" }),
    }),
    getMe: b.query<{ user: User }, void>({
      query: () => "/me",
      providesTags: ["Me"],
    }),
    verifyEmail: b.query<{ ok: boolean }, string>({
      query: (token) => `/verify-email?token=${encodeURIComponent(token)}`,
    }),
    resendVerification: b.mutation<{ ok: boolean }, { email: string }>({
      query: (body) => ({ url: "/resend-verification", method: "POST", body }),
    }),
    forgotPassword: b.mutation<{ ok: boolean }, { email: string }>({
      query: (body) => ({ url: "/forgot-password", method: "POST", body }),
    }),
    resetPassword: b.mutation<{ ok: boolean }, { token: string; password: string }>({
      query: (body) => ({ url: "/reset-password", method: "POST", body }),
    }),
    updateMe: b.mutation<{ user: User }, { name?: string; phone?: string | null }>({
      query: (body) => ({ url: "/me", method: "PATCH", body }),
      invalidatesTags: ["Me"],
    }),
    uploadAvatar: b.mutation<{ user: User }, FormData>({
      query: (body) => ({ url: "/me/avatar", method: "POST", body }),
      invalidatesTags: ["Me"],
    }),
    removeAvatar: b.mutation<{ user: User }, void>({
      query: () => ({ url: "/me/avatar", method: "DELETE" }),
      invalidatesTags: ["Me"],
    }),
    changePassword: b.mutation<{ ok: boolean }, { currentPassword: string; newPassword: string }>({
      query: (body) => ({ url: "/change-password", method: "POST", body }),
    }),
  }),
});

export const {
  useSignupMutation,
  useLoginMutation,
  useLogoutMutation,
  useRefreshMutation,
  useGetMeQuery,
  useVerifyEmailQuery,
  useResendVerificationMutation,
  useForgotPasswordMutation,
  useResetPasswordMutation,
  useUpdateMeMutation,
  useUploadAvatarMutation,
  useRemoveAvatarMutation,
  useChangePasswordMutation,
} = authApi;

/** Pull the backend `{ error }` message out of an RTK Query error. */
export function apiErrorMessage(err: unknown, fallback = "Something went wrong"): string {
  if (typeof err === "object" && err !== null && "data" in err) {
    const data = (err as { data?: unknown }).data;
    if (typeof data === "object" && data !== null && "error" in data) {
      const msg = (data as { error?: unknown }).error;
      if (typeof msg === "string" && msg) return msg;
    }
  }
  return fallback;
}
