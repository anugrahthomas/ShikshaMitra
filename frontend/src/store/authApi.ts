import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";
import type { RootState } from "./index.ts";
import { refreshAccessToken } from "./refreshToken.ts";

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
    if (token) headers.set("authorization", `Bearer ${token}`);
    return headers;
  },
});

/**
 * On 401, silently refresh the access token (httpOnly cookie) and retry once.
 * The refresh itself is shared across slices (see refreshToken.ts) so two
 * queries 401ing together do not race each other into a logout.
 */
const baseQueryWithReauth: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> =
  async (args, api, extraOptions) => {
    let result = await baseQuery(args, api, extraOptions);
    if (result.error && result.error.status === 401) {
      const url = typeof args === "string" ? args : args.url;
      if (url !== "/refresh" && url !== "/logout") {
        const token = await refreshAccessToken(api);
        if (token) result = await baseQuery(args, api, extraOptions);
      }
    }
    return result;
  };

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
      query: (body) => ({ url: "/login", method: "POST", body }),
      invalidatesTags: ["Me"],
    }),
    login2fa: b.mutation<AuthResponse, { twoFactorToken: string; code: string }>({
      query: (body) => ({ url: "/login/2fa", method: "POST", body }),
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
    // Teacher admin: users, invites, import
    getAdminUsers: b.query<{ users: AdminUser[] }, { limit?: number; skip?: number }>({
      query: (params) =>
        "/admin/users?limit=" + String(params?.limit ?? 100) + "&skip=" + String(params?.skip ?? 0),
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
    getInvites: b.query<{ invites: InviteInfo[] }, void>({
      query: () => "/admin/invites",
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
  if (typeof err === "object" && err !== null && "data" in err) {
    const data = (err as { data?: unknown }).data;
    if (typeof data === "object" && data !== null && "error" in data) {
      const msg = (data as { error?: unknown }).error;
      if (typeof msg === "string" && msg) return msg;
    }
  }
  return fallback;
}
