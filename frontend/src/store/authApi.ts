import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";
import type { RootState } from "./index.ts";
import { changeSession, currentAccessToken, refreshAccessToken } from "./refreshToken.ts";

export const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined) ?? "https://localhost:3000";

export interface User {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  avatarUrl: string | null;
  phone: string | null;
  phoneVerified: boolean;
  /** classroom identity: what the user joins meetings as */
  role: "teacher" | "student";
  isAdmin: boolean;
  status: "active" | "suspended";
  twoFactorEnabled: boolean;
  providers: { google: boolean; github: boolean };
  /** epoch-ms, as the backend sends it (like AdminUser.createdAt) */
  createdAt: number;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
}

/** Login either completes, or stops at the 2FA step with a short-lived token. */
export type LoginResponse =
  | AuthResponse
  | { twoFactorRequired: true; twoFactorToken: string };

export interface SessionInfo {
  id: string;
  deviceName: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: "teacher" | "student";
  isAdmin: boolean;
  status: "active" | "suspended";
  emailVerified: boolean;
  phoneVerified: boolean;
  twoFactorEnabled: boolean;
  createdAt: number;
}

export interface InviteInfo {
  email: string;
  role: "teacher" | "student";
  invitedByName: string;
  usedAt: number | null;
  expiresAt: number;
  createdAt: number;
}

const baseQuery = fetchBaseQuery({
  baseUrl: `${API_URL}/api/auth`,
  credentials: "include", // refresh-token cookie
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as RootState).auth.accessToken;
    if (token && !headers.has("authorization")) headers.set("authorization", `Bearer ${token}`);
    return headers;
  },
});

const sessionChangePaths = new Set(["/signup", "/login", "/login/2fa", "/logout"]);
const standaloneAuthPaths = new Set([...sessionChangePaths, "/refresh", "/reset-password", "/forgot-password", "/resend-verification"]);

/** Retry an expired session once, without replaying a sign-in or using a different session. */
const baseQueryWithReauth: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> =
  async (args, api, extraOptions) => {
    const path = typeof args === "string" ? args : args.url;
    if (sessionChangePaths.has(path)) {
      return changeSession(async () => baseQuery(args, api, extraOptions));
    }
    const initialToken = currentAccessToken(api);
    let result = await baseQuery(args, api, extraOptions);
    const readProfile = path === "/me" && api.type === "query";

    if (readProfile && initialToken !== currentAccessToken(api)) {
      // A startup profile request can outlive sign-in or logout. Only a
      // fresh profile response for the current session may update Redux.
      const newToken = currentAccessToken(api);
      if (newToken) {
        const profile = await baseQuery(args, api, extraOptions);
        if (newToken === currentAccessToken(api)) return profile;
      }
      return { error: { status: 401, data: { error: "Session changed" } } };
    }

    if (result.error?.status === 401 && !standaloneAuthPaths.has(path) && initialToken === currentAccessToken(api)) {
      const token = await refreshAccessToken(api);
      if (token && token === currentAccessToken(api)) {
        result = await baseQuery(args, api, extraOptions);
        if (readProfile && token !== currentAccessToken(api)) {
          return { error: { status: 401, data: { error: "Session changed" } } };
        }
      }
    }
    return result;
  };

const SIGN_IN_TIMEOUT = 15_000;

export const authApi = createApi({
  reducerPath: "authApi",
  baseQuery: baseQueryWithReauth,
  tagTypes: ["Me", "Sessions", "AdminUsers", "Invites"],
  endpoints: (b) => ({
    signup: b.mutation<AuthResponse, { name: string; email: string; password: string; invite?: string }>({
      query: (body) => ({ url: "/signup", method: "POST", body }),
      invalidatesTags: ["Me"],
    }),
    login: b.mutation<LoginResponse, { email: string; password: string }>({
      query: (body) => ({ url: "/login", method: "POST", body, timeout: SIGN_IN_TIMEOUT }),
      invalidatesTags: ["Me"],
    }),
    login2fa: b.mutation<AuthResponse, { twoFactorToken: string; code: string }>({
      query: (body) => ({ url: "/login/2fa", method: "POST", body, timeout: SIGN_IN_TIMEOUT }),
      invalidatesTags: ["Me"],
    }),
    logout: b.mutation<{ ok: boolean }, void>({
      query: () => ({ url: "/logout", method: "POST" }),
    }),
    refresh: b.mutation<{ accessToken: string }, void>({
      query: () => ({ url: "/refresh", method: "POST" }),
    }),
    completeOAuth: b.mutation<AuthResponse, string>({
      async queryFn(accessToken, api, options) {
        // Use the provider's new token on a separate request. A cached /me
        // response or the old refresh cookie must never complete this login.
        const result = await baseQuery({
          url: "/me", headers: { Authorization: `Bearer ${accessToken}` }, timeout: SIGN_IN_TIMEOUT,
        }, api, options);
        if (result.error) return { error: result.error };
        const user = (result.data as { user?: User } | undefined)?.user;
        if (!user?.id) return { error: { status: "CUSTOM_ERROR", error: "Missing sign-in profile" } };
        return { data: { user, accessToken } };
      },
    }),
    getMe: b.query<{ user: User }, void>({
      query: () => ({ url: "/me", timeout: SIGN_IN_TIMEOUT }),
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
      // The backend revokes every other session on a password change.
      invalidatesTags: ["Sessions"],
    }),
    // Two-factor auth
    setup2fa: b.mutation<{ secret: string; otpauthUrl: string; qrDataUrl: string }, void>({
      query: () => ({ url: "/2fa/setup", method: "POST" }),
    }),
    verify2fa: b.mutation<{ ok: boolean; backupCodes: string[] }, { code: string }>({
      query: (body) => ({ url: "/2fa/verify", method: "POST", body }),
      invalidatesTags: ["Me"],
    }),
    disable2fa: b.mutation<{ ok: boolean }, { password?: string; code?: string }>({
      query: (body) => ({ url: "/2fa/disable", method: "POST", body }),
      invalidatesTags: ["Me"],
    }),
    // Sessions & devices
    getSessions: b.query<{ sessions: SessionInfo[] }, void>({
      query: () => "/me/sessions",
      providesTags: ["Sessions"],
    }),
    revokeSession: b.mutation<{ ok: boolean }, string>({
      query: (id) => ({ url: `/me/sessions/${encodeURIComponent(id)}`, method: "DELETE" }),
      invalidatesTags: ["Sessions"],
    }),
    revokeOtherSessions: b.mutation<{ ok: boolean }, void>({
      query: () => ({ url: "/me/sessions/revoke-others", method: "POST" }),
      invalidatesTags: ["Sessions"],
    }),
    // Phone verification
    sendPhoneCode: b.mutation<{ ok: boolean }, { phone: string }>({
      query: (body) => ({ url: "/me/phone/send-code", method: "POST", body }),
    }),
    verifyPhoneCode: b.mutation<{ ok: boolean }, { code: string }>({
      query: (body) => ({ url: "/me/phone/verify", method: "POST", body }),
      invalidatesTags: ["Me"],
    }),
    // Include the signed-in account in admin query cache keys.
    getAdminUsers: b.query<{ users: AdminUser[] }, { adminId: string; limit: number; skip: number }>({
      query: ({ limit, skip }) => ({ url: "/admin/users", params: { limit, skip } }),
      keepUnusedDataFor: 0,
      providesTags: ["AdminUsers"],
    }),
    setUserStatus: b.mutation<{ user: AdminUser }, { id: string; status: "active" | "suspended" }>({
      query: ({ id, status }) => ({
        url: `/admin/users/${encodeURIComponent(id)}/status`,
        method: "PATCH",
        body: { status },
      }),
      invalidatesTags: ["AdminUsers"],
    }),
    setUserRole: b.mutation<{ user: AdminUser }, { id: string; role: "teacher" | "student" }>({
      query: ({ id, role }) => ({
        url: "/admin/users/" + encodeURIComponent(id) + "/role",
        method: "PATCH",
        body: { role },
      }),
      invalidatesTags: ["AdminUsers"],
    }),
    createInvite: b.mutation<{ invite: { email: string; role: string; expiresAt: number } }, { email: string; role: "teacher" | "student" }>({
      query: (body) => ({ url: "/admin/invites", method: "POST", body }),
      invalidatesTags: ["Invites"],
    }),
    getInvites: b.query<{ invites: InviteInfo[] }, string>({
      query: () => "/admin/invites",
      keepUnusedDataFor: 0,
      providesTags: ["Invites"],
    }),
    validateInvite: b.query<{ valid: boolean; email?: string; role?: "teacher" | "student" }, string>({
      query: (token) => `/invites/${encodeURIComponent(token)}/validate`,
    }),
    importUsers: b.mutation<{ created: string[]; skipped: string[]; errors: string[] }, FormData>({
      query: (body) => ({ url: "/admin/users/import", method: "POST", body }),
      invalidatesTags: ["AdminUsers"],
    }),
  }),
});

export const {
  useSignupMutation,
  useLoginMutation,
  useLogin2faMutation,
  useLogoutMutation,
  useGetMeQuery,
  useVerifyEmailQuery,
  useResendVerificationMutation,
  useForgotPasswordMutation,
  useResetPasswordMutation,
  useUpdateMeMutation,
  useUploadAvatarMutation,
  useRemoveAvatarMutation,
  useChangePasswordMutation,
  useSetup2faMutation,
  useVerify2faMutation,
  useDisable2faMutation,
  useGetSessionsQuery,
  useRevokeSessionMutation,
  useRevokeOtherSessionsMutation,
  useSendPhoneCodeMutation,
  useVerifyPhoneCodeMutation,
  useGetAdminUsersQuery,
  useSetUserStatusMutation,
  useSetUserRoleMutation,
  useCreateInviteMutation,
  useGetInvitesQuery,
  useValidateInviteQuery,
  useImportUsersMutation,
} = authApi;

/** Pull the backend `{ error }` message out of an RTK Query error. */
export function apiErrorMessage(err: unknown, fallback = "Something went wrong"): string {
  if (typeof err === "object" && err !== null && "status" in err) {
    if (err.status === "FETCH_ERROR") return "Couldn’t reach the server. Check your connection and try again.";
    if (err.status === "TIMEOUT_ERROR") return "The server took too long to respond. Try again.";
  }
  if (typeof err === "object" && err !== null && "data" in err) {
    const data = (err as { data?: unknown }).data;
    if (typeof data === "object" && data !== null && "error" in data) {
      const msg = (data as { error?: unknown }).error;
      if (typeof msg === "string" && msg) return msg;
    }
  }
  return fallback;
}
