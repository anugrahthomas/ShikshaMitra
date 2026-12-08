import { createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { authApi, type AuthResponse, type User } from "./authApi.ts";

export interface AuthState {
  accessToken: string | null;
  user: User | null;
}

const initialState: AuthState = { accessToken: null, user: null };

export const selectCanManageUsers = ({ auth }: { auth: AuthState }): boolean =>
  auth.user?.isAdmin === true && auth.user.status === "active";

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    setCredentials: (state, action: PayloadAction<AuthResponse>) => {
      state.accessToken = action.payload.accessToken;
      state.user = action.payload.user;
    },
    setAccessToken: (state, action: PayloadAction<string>) => {
      state.accessToken = action.payload;
    },
    loggedOut: (state) => {
      state.accessToken = null;
      state.user = null;
    },
  },
  extraReducers: (builder) => {
    builder
      // Login either completes (accessToken) or stops at the 2FA step
      // (twoFactorRequired) — only the first one sets credentials.
      .addMatcher(authApi.endpoints.login.matchFulfilled, (state, { payload }) => {
        if ("accessToken" in payload) {
          state.accessToken = payload.accessToken;
          state.user = payload.user;
        }
      })
      .addMatcher(authApi.endpoints.login2fa.matchFulfilled, (state, { payload }) => {
        state.accessToken = payload.accessToken;
        state.user = payload.user;
      })
      .addMatcher(authApi.endpoints.completeOAuth.matchFulfilled, (state, { payload }) => {
        state.accessToken = payload.accessToken;
        state.user = payload.user;
      })
      .addMatcher(authApi.endpoints.signup.matchFulfilled, (state, { payload }) => {
        state.accessToken = payload.accessToken;
        state.user = payload.user;
      })
      .addMatcher(authApi.endpoints.getMe.matchFulfilled, (state, { payload }) => {
        state.user = payload.user;
      })
      .addMatcher(authApi.endpoints.logout.matchFulfilled, (state) => {
        state.accessToken = null;
        state.user = null;
      });
  },
});

export const { setCredentials, setAccessToken, loggedOut } = authSlice.actions;
export default authSlice.reducer;
