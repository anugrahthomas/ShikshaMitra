import { MotionConfig } from "motion/react";
import { lazy, Suspense } from "react";
import { Route, Routes, matchPath, useLocation } from "react-router";
import Workspace from "./components/UI/Workspace.tsx";
import JoinRoomPage from "./pages/JoinRoomPage.tsx";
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
import { useGetMeQuery } from "./store/authApi.ts";

const DeveloperMenu = import.meta.env.DEV ? lazy(() => import("./dev/DeveloperMenu.tsx")) : null;

/** Multi-party call app: auth pages, join screen, call room. */
const App = () => {
  const { pathname } = useLocation();
  const completingOAuth = Boolean(matchPath("/auth/callback", pathname));
  useGetMeQuery(undefined, { skip: completingOAuth });

  return (
    <MotionConfig reducedMotion="user">
      <Routes>
        <Route element={<Workspace />}>
          <Route index element={<JoinPage />} />
          <Route path="join" element={<JoinRoomPage />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="admin/users" element={<AdminUsersPage />} />
          <Route path="meetings" element={<MeetingsPage />} />
          <Route path="*" element={<JoinPage />} />
        </Route>
        <Route path="login" element={<LoginPage />} />
        <Route path="signup" element={<SignupPage />} />
        <Route path="verify-email" element={<VerifyEmailPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="reset-password" element={<ResetPasswordPage />} />
        <Route path="auth/callback" element={<OAuthCallbackPage />} />
        <Route path="m/:meetingId" element={<MeetingLinkPage />} />
        <Route path="room/:roomId" element={<div className="studio"><CallPage /></div>} />
      </Routes>
      {DeveloperMenu && <Suspense fallback={null}><DeveloperMenu /></Suspense>}
    </MotionConfig>
  );
};

export default App;
