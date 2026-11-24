import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { apiErrorMessage, useForgotPasswordMutation } from "../store/authApi.ts";
import {
  AuthShell,
  Field,
  FormError,
  FormNote,
  SubmitButton,
} from "../components/Auth/auth-ui.tsx";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [forgot, { isLoading, error, isSuccess }] = useForgotPasswordMutation();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await forgot({ email: email.trim() }).unwrap();
    } catch {
      /* surfaced via `error` */
    }
  };

  return (
    <AuthShell title="Reset password" subtitle="We'll email you a reset link.">
      <form onSubmit={submit} className="space-y-4">
        <FormError message={error ? apiErrorMessage(error) : null} />
        <FormNote
          message={isSuccess ? "If an account exists for that email, a reset link is on its way." : null}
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
        <SubmitButton loading={isLoading}>Send reset link</SubmitButton>
      </form>
      <p className="mt-6 text-center text-sm text-zinc-400">
        <Link to="/login" className="font-semibold text-white hover:underline">
          Back to login
        </Link>
      </p>
    </AuthShell>
  );
}
