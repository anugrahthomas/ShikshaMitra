import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { useSelector } from "react-redux";
import { apiErrorMessage, useLoginMutation } from "../store/authApi.ts";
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
  const navigate = useNavigate();
  const user = useSelector((s: RootState) => s.auth.user);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [login, { isLoading, error }] = useLoginMutation();

  if (user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await login({ email: email.trim(), password }).unwrap();
      navigate("/");
    } catch {
      /* surfaced via `error` */
    }
  };

  return (
    <AuthShell title="Welcome back" subtitle="Log in to join the call.">
      <form onSubmit={submit} className="space-y-4">
        <FormError message={error ? apiErrorMessage(error) : null} />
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
          <Link to="/forgot-password" className="text-xs font-semibold text-zinc-400 hover:text-white">
            Forgot password?
          </Link>
        </div>
        <SubmitButton loading={isLoading}>Log in</SubmitButton>
      </form>
      <div className="mt-6 space-y-4">
        <Divider />
        <OAuthButtons label="Continue" />
        <p className="text-center text-sm text-zinc-400">
          No account?{" "}
          <Link to="/signup" className="font-semibold text-white hover:underline">
            Sign up
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
