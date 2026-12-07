import { useEffect } from "react";
import { Route, Routes } from "react-router";
import { useDispatch } from "react-redux";
import JoinPage from "./pages/JoinPage.tsx";
import CallPage from "./pages/CallPage.tsx";
import DashboardPage from "./pages/DashboardPage.tsx";
import AdminUsersPage from "./pages/AdminUsersPage.tsx";
import MeetingsPage from "./pages/MeetingsPage.tsx";
import MeetingLinkPage from "./pages/MeetingLinkPage.tsx";
import LoginPage from "./pages/LoginPage.tsx";
import SignupPage from "./pages/SignupPage.tsx";
import VerifyEmailPage from "./pages/VerifyEmailPage.tsx";
import ForgotPasswordPage from "./pages/ForgotPasswordPage.tsx";
import ResetPasswordPage from "./pages/ResetPasswordPage.tsx";
import OAuthCallbackPage from "./pages/OAuthCallbackPage.tsx";
import { authApi } from "./store/authApi.ts";
import type { AppDispatch } from "./store/index.ts";

/** Multi-party call app: auth pages, join screen, call room. */
const App = () => {
  const dispatch = useDispatch<AppDispatch>();

  // Restore the session on load: if the refresh cookie exists, the reauth
  // flow silently mints a fresh access token and getMe fills in the user.
  useEffect(() => {
    dispatch(authApi.endpoints.getMe.initiate());
  }, [dispatch]);

  return (
    <Routes>
      <Route index element={<JoinPage />} />
      <Route path="login" element={<LoginPage />} />
      <Route path="signup" element={<SignupPage />} />
      <Route path="verify-email" element={<VerifyEmailPage />} />
      <Route path="forgot-password" element={<ForgotPasswordPage />} />
      <Route path="reset-password" element={<ResetPasswordPage />} />
      <Route path="auth/callback" element={<OAuthCallbackPage />} />
      <Route path="dashboard" element={<DashboardPage />} />
      <Route path="admin/users" element={<AdminUsersPage />} />
      <Route path="meetings" element={<MeetingsPage />} />
      <Route path="m/:meetingId" element={<MeetingLinkPage />} />
      <Route path="room/:roomId" element={<CallPage />} />
      <Route path="*" element={<JoinPage />} />
    </Routes>
  );
};

export default App;
