import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { useSelector } from "react-redux";
import { apiErrorMessage, useSignupMutation, useValidateInviteQuery } from "../store/authApi.ts";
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
  const [params] = useSearchParams();
  const inviteToken = params.get("invite") ?? "";
  const user = useSelector((s: RootState) => s.auth.user);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signup, { isLoading, error }] = useSignupMutation();
  const { data: invite, isLoading: inviteLoading } = useValidateInviteQuery(inviteToken, {
    skip: !inviteToken,
  });

  // A valid invitation pre-fills (and locks) the email and names the role.
  useEffect(() => {
    if (invite?.valid && invite.email) setEmail(invite.email);
  }, [invite]);

  if (user) return <Navigate to="/" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await signup({
        name: name.trim(),
        email: email.trim(),
        password,
        invite: invite?.valid ? inviteToken : undefined,
      }).unwrap();
      navigate(`/verify-email?email=${encodeURIComponent(email.trim())}`);
    } catch {
      /* surfaced via `error` */
    }
  };

  const inviteNote = inviteToken
    ? inviteLoading
      ? "Checking your invitation…"
      : invite?.valid
        ? `You were invited as a ${invite.role}. Your email is already verified by the invitation.`
        : "This invitation link is invalid or expired — you can still sign up normally."
    : null;

  return (
    <AuthShell title="Create account" subtitle="Join your classroom and see your schedule.">
      <form onSubmit={submit} className="space-y-4">
        <FormError message={error ? apiErrorMessage(error) : null} />
        {inviteNote && (
          <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-accent-text">
            {inviteNote}
          </p>
        )}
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
          disabled={!!invite?.valid}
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
        <p className="text-center text-sm text-muted">
          Already have an account?{" "}
          <Link to="/login" className="font-semibold text-ink hover:underline">
            Log in
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
