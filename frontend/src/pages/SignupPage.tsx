import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { useSelector } from "react-redux";
import { apiErrorMessage, useSignupMutation } from "../store/authApi.ts";
import type { RootState } from "../store/index.ts";
import {
  AuthShell,
  Divider,
  Field,
  FormError,
  OAuthButtons,
  SubmitButton,
} from "../components/Auth/auth-ui.tsx";

export default function SignupPage() {
  const navigate = useNavigate();
  const user = useSelector((s: RootState) => s.auth.user);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signup, { isLoading, error }] = useSignupMutation();

  if (user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await signup({ name: name.trim(), email: email.trim(), password }).unwrap();
      navigate(`/verify-email?email=${encodeURIComponent(email.trim())}`);
    } catch {
      /* surfaced via `error` */
    }
  };

  return (
    <AuthShell title="Create account" subtitle="Sign up to join the call.">
      <form onSubmit={submit} className="space-y-4">
        <FormError message={error ? apiErrorMessage(error) : null} />
        <Field
          label="Name"
          required
          autoComplete="name"
          placeholder="Your name"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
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
          autoComplete="new-password"
          placeholder="At least 8 characters"
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <SubmitButton loading={isLoading}>Sign up</SubmitButton>
      </form>
      <div className="mt-6 space-y-4">
        <Divider />
        <OAuthButtons label="Continue" />
        <p className="text-center text-sm text-zinc-400">
          Already have an account?{" "}
          <Link to="/login" className="font-semibold text-white hover:underline">
            Log in
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
