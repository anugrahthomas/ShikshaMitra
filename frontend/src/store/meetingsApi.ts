import type { ClassroomFormat } from "../call/classroomFormats.ts";
import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";
import type { RootState } from "./index.ts";
import { API_URL, apiErrorMessage } from "./authApi.ts";
import type { StoredAttendanceReport } from "../call/protocol.ts";
import { currentAccessToken, refreshAccessToken } from "./refreshToken.ts";

export { apiErrorMessage };

export interface RecurrenceRule {
  freq: "daily" | "weekly" | "monthly";
  interval: number;
  count?: number;
  until?: string;
}

export interface MeetingOccurrence {
  index: number;
  startAt: string;
  endAt: string | null;
}

export interface Meeting {
  code: string;
  title: string;
  format?: ClassroomFormat;
  description: string | null;
  ownerId: string;
  ownerName: string;
  type: "instant" | "scheduled";
  status: "scheduled" | "cancelled";
  startAt: string;
  endAt: string | null;
  timezone: string;
  hasPassword: boolean;
  /** joiners wait until the host joins; optional — meetings created
   *  before the flag existed carry no value and read as true */
  requireHostFirst?: boolean;
  /** one session per signed-in account; optional — meetings created
   *  before the flag existed carry no value and read as true */
  preventDuplicates?: boolean;
  recurrence: RecurrenceRule | null;
  createdAt: string;
  updatedAt: string;
  /** expanded occurrences inside the requested window (list only) */
  occurrences?: MeetingOccurrence[];
}

export interface CreateMeetingInput {
  title: string;
  format?: ClassroomFormat;
  description?: string;
  type?: "instant" | "scheduled";
  startAt?: string;
  endAt?: string;
  timezone?: string;
  password?: string;
  recurrence?: RecurrenceRule;
  requireHostFirst?: boolean;
  preventDuplicates?: boolean;
}

export interface UpdateMeetingInput {
  title?: string;
  format?: ClassroomFormat;
  description?: string | null;
  startAt?: string;
  endAt?: string | null;
  timezone?: string;
  password?: string;
  recurrence?: RecurrenceRule | null;
  requireHostFirst?: boolean;
  preventDuplicates?: boolean;
}

const baseQuery = fetchBaseQuery({
  baseUrl: `${API_URL}/api/meetings`,
  credentials: "include",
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
    const initialToken = currentAccessToken(api);
    let result = await baseQuery(args, api, extraOptions);
    if (result.error?.status === 401 && initialToken === currentAccessToken(api)) {
      const token = await refreshAccessToken(api);
      if (token && token === currentAccessToken(api)) result = await baseQuery(args, api, extraOptions);
    }
    return result;
  };

export const meetingsApi = createApi({
  reducerPath: "meetingsApi",
  baseQuery: baseQueryWithReauth,
  tagTypes: ["Meetings"],
  endpoints: (b) => ({
    getMeetings: b.query<
      { meetings: Meeting[] },
      { from?: string; to?: string; mine?: boolean }
    >({
      query: (params) => ({ url: "/", params }),
      providesTags: ["Meetings"],
    }),
    getMeeting: b.query<{ meeting: Meeting; link: string }, string>({
      query: (code) => "/" + encodeURIComponent(code),
      providesTags: ["Meetings"],
    }),
    createMeeting: b.mutation<{ meeting: Meeting; link: string }, CreateMeetingInput>({
      query: (body) => ({ url: "/", method: "POST", body }),
      invalidatesTags: ["Meetings"],
    }),
    updateMeeting: b.mutation<
      { meeting: Meeting; link: string },
      { code: string; body: UpdateMeetingInput }
    >({
      query: ({ code, body }) => ({ url: `/${encodeURIComponent(code)}`, method: "PATCH", body }),
      invalidatesTags: ["Meetings"],
    }),
    cancelMeeting: b.mutation<{ meeting: Meeting }, string>({
      query: (code) => ({ url: `/${encodeURIComponent(code)}`, method: "DELETE" }),
      invalidatesTags: ["Meetings"],
    }),
    duplicateMeeting: b.mutation<{ meeting: Meeting; link: string }, string>({
      query: (code) => ({ url: `/${encodeURIComponent(code)}/duplicate`, method: "POST" }),
      invalidatesTags: ["Meetings"],
    }),
    verifyPassword: b.mutation<
      { ok: boolean; joinToken?: string },
      { code: string; password: string }
    >({
      query: ({ code, password }) => ({
        url: `/${encodeURIComponent(code)}/verify-password`,
        method: "POST",
        body: { password },
      }),
    }),
    /**
     * Attendance report for a meeting (Module 6). Teacher-only on the
     * server; 404 when no report was stored yet. Fetched lazily from
     * the Meetings page when a teacher opens a meeting's attendance.
     */
    getAttendance: b.query<{ report: StoredAttendanceReport; reports?: StoredAttendanceReport[] }, string>({
      query: (code) => `/${encodeURIComponent(code)}/attendance`,
      providesTags: ["Meetings"],
    }),
  }),
});

export const {
  useGetMeetingsQuery,
  useGetMeetingQuery,
  useLazyGetMeetingQuery,
  useCreateMeetingMutation,
  useUpdateMeetingMutation,
  useCancelMeetingMutation,
  useDuplicateMeetingMutation,
  useVerifyPasswordMutation,
  useGetAttendanceQuery,
  useLazyGetAttendanceQuery,
} = meetingsApi;
