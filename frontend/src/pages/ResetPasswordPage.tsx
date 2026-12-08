import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { CheckCircle2 } from "lucide-react";
import { apiErrorMessage, useResetPasswordMutation } from "../store/authApi.ts";
import {
  AuthShell,
  Field,
  FormError,
  SubmitButton,
} from "../components/Auth/auth-ui.tsx";

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [mismatch, setMismatch] = useState(false);
  const [reset, { isLoading, error, isSuccess }] = useResetPasswordMutation();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) {
      setMismatch(true);
      return;
    }
    setMismatch(false);
    try {
      await reset({ token, password }).unwrap();
    } catch {
      /* surfaced via `error` */
    }
  };

  return (
    <AuthShell title="Choose a new password" subtitle="Make it at least 8 characters.">
      {!token ? (
        <p className="text-sm text-secondary">
          This reset link is missing its token. Request a fresh one from the{" "}
          <Link to="/forgot-password" className="font-semibold text-ink hover:underline">
            forgot-password page
          </Link>.
        </p>
      ) : isSuccess ? (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <CheckCircle2 className="h-12 w-12 text-accent-text" />
          <p className="font-semibold text-ink">Password updated</p>
          <Link
            to="/login"
            className="rounded-full bg-accent px-6 py-2.5 text-sm font-bold text-on-accent transition hover:bg-accent-hover"
          >
            Log in with your new password
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <FormError
            message={mismatch ? "Passwords don't match." : error ? apiErrorMessage(error) : null}
          />
          <Field
            label="New password"
            type="password"
            required
            autoComplete="new-password"
            minLength={8}
            placeholder="At least 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Field
            label="Confirm password"
            type="password"
            required
            autoComplete="new-password"
            placeholder="Repeat it"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <SubmitButton loading={isLoading}>Update password</SubmitButton>
        </form>
      )}
    </AuthShell>
  );
}
