import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import {
  apiErrorMessage,
  useResendVerificationMutation,
  useVerifyEmailQuery,
} from "../store/authApi.ts";
import { AuthShell, FormError, FormNote, SubmitButton } from "../components/Auth/auth-ui.tsx";

export default function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const emailParam = params.get("email") ?? "";
  const [email, setEmail] = useState(emailParam);
  const [resend, { isLoading: resending, error: resendError, isSuccess: resent }] =
    useResendVerificationMutation();

  const {
    data,
    error: verifyError,
    isLoading: verifying,
  } = useVerifyEmailQuery(token ?? "", { skip: !token });

  const resendSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    try {
      await resend({ email: email.trim() }).unwrap();
    } catch {
      /* surfaced via resendError */
    }
  };

  return (
    <AuthShell title="Verify your email" subtitle="One more step before you're in.">
      {token ? (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          {verifying && <Loader2 className="h-10 w-10 animate-spin text-muted" />}
          {!verifying && data?.ok && (
            <>
              <CheckCircle2 className="h-12 w-12 text-accent-text" />
              <p className="font-semibold text-ink">Email verified</p>
              <p className="text-sm text-muted">Your account is ready to go.</p>
              <Link
                to="/login"
                className="rounded-full bg-accent px-6 py-2.5 text-sm font-bold text-on-accent transition hover:bg-accent-hover"
              >
                Continue to login
              </Link>
            </>
          )}
          {!verifying && verifyError && (
            <>
              <XCircle className="h-12 w-12 text-danger" />
              <p className="font-semibold text-ink">Link invalid or expired</p>
              <p className="text-sm text-muted">
                Enter your email below and we'll send a fresh link.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-secondary">
            We sent a verification link to{" "}
            <span className="font-semibold text-ink">{emailParam || "your inbox"}</span>.
            Click it to verify your account.
          </p>
          <form onSubmit={resendSubmit} className="space-y-4">
            <FormError message={resendError ? apiErrorMessage(resendError) : null} />
            <FormNote message={resent ? "Fresh link sent — check your inbox." : null} />
            <input
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-full border border-line bg-soft px-5 py-3 text-sm text-ink placeholder:text-muted transition focus:border-field-line focus-visible:outline-2"
            />
            <SubmitButton loading={resending}>Resend link</SubmitButton>
          </form>
          <p className="text-center text-sm text-muted">
            <Link to="/login" className="font-semibold text-ink hover:underline">
              Back to login
            </Link>
          </p>
        </div>
      )}
    </AuthShell>
  );
}
