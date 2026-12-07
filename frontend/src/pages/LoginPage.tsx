import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router";
import { useSelector } from "react-redux";
import { apiErrorMessage, useLogin2faMutation, useLoginMutation } from "../store/authApi.ts";
import { oauthSignInError } from "../lib/oauth.ts";
import { classReturnPath, type RoomEntryState } from "../call/joinRoom.ts";
import type { RootState } from "../store/index.ts";
import {
  AuthShell,
  Divider,
  Field,
  FormError,
  OAuthButtons,
  SubmitButton,
} from "../components/Auth/auth-ui.tsx";

export default function LoginPage() {
  const [params] = useSearchParams();
  const classCode = params.get("class");
  const destination = classReturnPath(classCode) ?? "/";
  const location = useLocation();
  const lobbyEntry = destination === "/" ? undefined : location.state as RoomEntryState | null;
  const user = useSelector((s: RootState) => s.auth.user);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [login, { isLoading, error }] = useLoginMutation();
  const [login2fa, { isLoading: verifying2fa, error: error2fa }] = useLogin2faMutation();
  // Set when the password step passed but the account has 2FA on.
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(null);
  const [code, setCode] = useState("");

  if (user) return <Navigate to={destination} state={lobbyEntry} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const result = await login({ email: email.trim(), password }).unwrap();
      if ("twoFactorRequired" in result) {
        setTwoFactorToken(result.twoFactorToken);
      }
    } catch {
      /* surfaced via `error` */
    }
  };

  const submit2fa = async (e: FormEvent) => {
    e.preventDefault();
    if (!twoFactorToken) return;
    try {
      await login2fa({ twoFactorToken, code: code.trim() }).unwrap();
    } catch {
      /* surfaced via `error2fa` */
    }
  };

  if (twoFactorToken) {
    return (
      <AuthShell title="Two-factor code" subtitle="Enter the 6-digit code from your authenticator app (or a backup code).">
        <form onSubmit={submit2fa} className="space-y-4">
          <FormError message={error2fa ? apiErrorMessage(error2fa) : null} />
          <Field
            label="Authentication code"
            type="text"
            required
            autoComplete="one-time-code"
            placeholder="123456"
            maxLength={20}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <SubmitButton loading={verifying2fa}>Verify and log in</SubmitButton>
          <button
            type="button"
            onClick={() => {
              setTwoFactorToken(null);
              setCode("");
            }}
            className="w-full text-center text-sm text-muted hover:text-ink"
          >
            Back to log in
          </button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to your classroom.">
      <form onSubmit={submit} className="space-y-4">
        <FormError message={error ? apiErrorMessage(error) : oauthSignInError(params.get("error"))} />
        <Field
          label="Email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Field
          label="Password"
          type="password"
          required
          autoComplete="current-password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-xs font-semibold text-muted hover:text-ink">
            Forgot password?
          </Link>
        </div>
        <SubmitButton loading={isLoading}>Log in</SubmitButton>
      </form>
      <div className="mt-6 space-y-4">
        <Divider />
        <OAuthButtons label="Continue" onStart={() => {
          try {
            if (classCode && destination !== "/") sessionStorage.setItem("shikshamitra-return-class", classCode);
            else sessionStorage.removeItem("shikshamitra-return-class");
          } catch {
            // Sign-in still works if browser storage is disabled.
          }
        }} />
        <p className="text-center text-sm text-muted">
          No account?{" "}
          <Link to="/signup" className="font-semibold text-ink hover:underline">
            Sign up
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
