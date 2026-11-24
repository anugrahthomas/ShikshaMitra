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
          {verifying && <Loader2 className="h-10 w-10 animate-spin text-zinc-400" />}
          {!verifying && data?.ok && (
            <>
              <CheckCircle2 className="h-12 w-12 text-emerald-400" />
              <p className="font-semibold text-white">Email verified</p>
              <p className="text-sm text-zinc-400">Your account is ready to go.</p>
              <Link
                to="/login"
                className="rounded-full bg-white px-6 py-2.5 text-sm font-bold text-zinc-950 transition hover:bg-zinc-200"
              >
                Continue to login
              </Link>
            </>
          )}
          {!verifying && verifyError && (
            <>
              <XCircle className="h-12 w-12 text-red-400" />
              <p className="font-semibold text-white">Link invalid or expired</p>
              <p className="text-sm text-zinc-400">
                Enter your email below and we'll send a fresh link.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-zinc-300">
            We sent a verification link to{" "}
            <span className="font-semibold text-white">{emailParam || "your inbox"}</span>.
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
              className="w-full rounded-full border border-white/10 bg-black/40 px-5 py-3 text-sm text-white placeholder:text-zinc-500 transition focus:border-white/30 focus:outline-none"
            />
            <SubmitButton loading={resending}>Resend link</SubmitButton>
          </form>
          <p className="text-center text-sm text-zinc-400">
            <Link to="/login" className="font-semibold text-white hover:underline">
              Back to login
            </Link>
          </p>
        </div>
      )}
    </AuthShell>
  );
}
