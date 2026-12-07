import { useState, type FormEvent } from "react";
import { useSelector } from "react-redux";
import { KeyRound, LogOut, MonitorSmartphone, ShieldCheck, Smartphone } from "lucide-react";
import {
  apiErrorMessage,
  useDisable2faMutation,
  useGetSessionsQuery,
  useRevokeOtherSessionsMutation,
  useRevokeSessionMutation,
  useSendPhoneCodeMutation,
  useSetup2faMutation,
  useVerify2faMutation,
  useVerifyPhoneCodeMutation,
} from "../../store/authApi.ts";
import type { RootState } from "../../store/index.ts";
import { normalizePhoneNumber } from "../../lib/phone.ts";
import { Field, FormError } from "./auth-ui.tsx";

function timeAgo(iso: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function SecuritySettings() {
  const user = useSelector((s: RootState) => s.auth.user);

  // Two-factor auth
  const [setup2fa, { isLoading: settingUp, error: setupError }] = useSetup2faMutation();
  const [verify2fa, { isLoading: verifying, error: verifyError }] = useVerify2faMutation();
  const [disable2fa, { isLoading: disabling, error: disableError }] = useDisable2faMutation();
  const [setup, setSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");

  // Phone verification
  const [sendPhoneCode, { isLoading: sendingCode, error: sendCodeError }] =
    useSendPhoneCodeMutation();
  const [verifyPhoneCode, { isLoading: verifyingPhone, error: verifyPhoneError }] =
    useVerifyPhoneCodeMutation();
  const [phoneCode, setPhoneCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);

  // Sessions
  const { data: sessionsData } = useGetSessionsQuery();
  const [revokeSession] = useRevokeSessionMutation();
  const [revokeOthers, { isLoading: revokingOthers }] = useRevokeOtherSessionsMutation();

  if (!user) return null;

  const startSetup = async () => {
    try {
      const result = await setup2fa().unwrap();
      setSetup({ secret: result.secret, qrDataUrl: result.qrDataUrl });
      setBackupCodes(null);
    } catch {
      /* surfaced by the mutation error below */
    }
  };

  const submitVerify = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const result = await verify2fa({ code: totpCode.trim() }).unwrap();
      setBackupCodes(result.backupCodes);
      setSetup(null);
      setTotpCode("");
    } catch {
      /* surfaced via verifyError */
    }
  };

  const submitDisable = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await disable2fa({
        password: disablePassword || undefined,
        code: disableCode || undefined,
      }).unwrap();
      setDisablePassword("");
      setDisableCode("");
    } catch {
      /* surfaced via disableError */
    }
  };

  const submitSendCode = async () => {
    if (!user.phone) return;
    try {
      await sendPhoneCode({ phone: normalizePhoneNumber(user.phone) }).unwrap();
      setCodeSent(true);
    } catch {
      /* surfaced via sendCodeError */
    }
  };

  const submitVerifyPhone = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await verifyPhoneCode({ code: phoneCode.trim() }).unwrap();
      setCodeSent(false);
      setPhoneCode("");
    } catch {
      /* surfaced via verifyPhoneError */
    }
  };

  return (
    <div className="space-y-6">
      {/* Two-factor auth */}
      <div>
        <span className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
          <KeyRound className="h-4 w-4" /> Two-factor authentication
        </span>
        {backupCodes ? (
          <div className="space-y-3">
            <p className="text-sm font-semibold text-emerald-300">Two-factor authentication is on.</p>
            <p className="text-sm text-zinc-400">
              Save these backup codes somewhere safe — each works once if you lose your authenticator.
            </p>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-black/40 p-4 font-mono text-sm text-zinc-200">
              {backupCodes.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setBackupCodes(null)}
              className="text-sm font-semibold text-white hover:underline"
            >
              I've saved them
            </button>
          </div>
        ) : user.twoFactorEnabled ? (
          <div className="space-y-3">
            <p className="text-sm text-emerald-300">
              On — your account asks for an authenticator code at log in.
            </p>
            <form onSubmit={submitDisable} className="space-y-3">
              <FormError message={disableError ? apiErrorMessage(disableError) : null} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Your password"
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                />
                <Field
                  label="Or authenticator code"
                  type="text"
                  placeholder="123456"
                  maxLength={20}
                  value={disableCode}
                  onChange={(e) => setDisableCode(e.target.value)}
                />
              </div>
              <button
                type="submit"
                disabled={disabling}
                className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"
              >
                {disabling ? "Turning off…" : "Turn off 2FA"}
              </button>
            </form>
          </div>
        ) : setup ? (
          <div className="space-y-3">
            <p className="text-sm text-zinc-400">
              Scan this QR code in your authenticator app (Google Authenticator, Authy, 1Password…),
              then enter the 6-digit code it shows.
            </p>
            <img src={setup.qrDataUrl} alt="Two-factor setup QR code" className="h-40 w-40 rounded-xl bg-white p-2" />
            <p className="text-xs text-zinc-500">
              Can't scan? Enter this secret manually: <span className="font-mono text-zinc-300">{setup.secret}</span>
            </p>
            <form onSubmit={submitVerify} className="space-y-3">
              <FormError message={verifyError ? apiErrorMessage(verifyError) : null} />
              <Field
                label="Authenticator code"
                type="text"
                required
                autoComplete="one-time-code"
                placeholder="123456"
                maxLength={20}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
              />
              <button
                type="submit"
                disabled={verifying}
                className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
              >
                {verifying ? "Verifying…" : "Verify and enable 2FA"}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-3">
            <FormError message={setupError ? apiErrorMessage(setupError) : null} />
            <p className="text-sm text-zinc-400">
              Add a second step to log in — a code from an authenticator app on your phone.
            </p>
            <button
              type="button"
              onClick={() => void startSetup()}
              disabled={settingUp}
              className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"
            >
              {settingUp ? "Preparing…" : "Set up 2FA"}
            </button>
          </div>
        )}
      </div>

      {/* Phone verification */}
      <div className="border-t border-white/10 pt-5">
        <span className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
          <Smartphone className="h-4 w-4" /> Phone verification
        </span>
        {user.phoneVerified ? (
          <p className="text-sm text-emerald-300">Verified — {user.phone}</p>
        ) : !user.phone ? (
          <p className="text-sm text-zinc-400">
            Add a phone number in your profile first, then you can verify it here.
          </p>
        ) : codeSent ? (
          <form onSubmit={submitVerifyPhone} className="space-y-3">
            <FormError message={verifyPhoneError ? apiErrorMessage(verifyPhoneError) : null} />
            <p className="text-sm text-zinc-400">
              A 6-digit code was sent to {user.phone}.
            </p>
            <Field
              label="Verification code"
              type="text"
              required
              autoComplete="one-time-code"
              placeholder="123456"
              maxLength={6}
              value={phoneCode}
              onChange={(e) => setPhoneCode(e.target.value)}
            />
            <div className="flex gap-3">
              <button
                type="submit"
                disabled={verifyingPhone}
                className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
              >
                {verifyingPhone ? "Verifying…" : "Verify phone"}
              </button>
              <button
                type="button"
                onClick={() => void submitSendCode()}
                disabled={sendingCode}
                className="text-sm font-semibold text-zinc-300 hover:text-white disabled:opacity-50"
              >
                Resend code
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-3">
            <FormError message={sendCodeError ? apiErrorMessage(sendCodeError) : null} />
            <p className="text-sm text-zinc-400">
              {user.phone} is not verified yet.
            </p>
            <button
              type="button"
              onClick={() => void submitSendCode()}
              disabled={sendingCode}
              className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"
            >
              {sendingCode ? "Sending…" : "Send verification code"}
            </button>
          </div>
        )}
      </div>

      {/* Sessions */}
      <div className="border-t border-white/10 pt-5">
        <span className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
          <MonitorSmartphone className="h-4 w-4" /> Sessions & devices
        </span>
        <div className="space-y-2">
          {(sessionsData?.sessions ?? []).map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 rounded-xl bg-black/30 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {s.deviceName ?? "Unknown device"}
                  {s.current && (
                    <span className="ml-2 rounded-full bg-emerald-600/20 px-2 py-0.5 text-xs text-emerald-300">
                      This device
                    </span>
                  )}
                </p>
                <p className="text-xs text-zinc-500">
                  {s.ipAddress ? `${s.ipAddress} · ` : ""}last used {timeAgo(s.lastUsedAt)}
                </p>
              </div>
              {!s.current && (
                <button
                  type="button"
                  onClick={() => void revokeSession(s.id)}
                  className="shrink-0 text-xs font-semibold text-red-400 hover:underline"
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
          {(sessionsData?.sessions ?? []).length === 0 && (
            <p className="text-sm text-zinc-500">No other sessions.</p>
          )}
        </div>
        {(sessionsData?.sessions ?? []).some((s) => !s.current) && (
          <button
            type="button"
            onClick={() => void revokeOthers()}
            disabled={revokingOthers}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" /> Log out everywhere else
          </button>
        )}
      </div>

      {/* Connected accounts (kept here so the Security section stays complete) */}
      <div className="border-t border-white/10 pt-5">
        <span className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
          <ShieldCheck className="h-4 w-4" /> Connected accounts
        </span>
        <div className="flex flex-wrap gap-2">
          {["google", "github"].map((p) => {
            const linked = user.providers[p as "google" | "github"];
            return (
              <span
                key={p}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize ${
                  linked ? "bg-emerald-600/20 text-emerald-300" : "bg-white/5 text-zinc-500"
                }`}
              >
                {p} · {linked ? "linked" : "not linked"}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
