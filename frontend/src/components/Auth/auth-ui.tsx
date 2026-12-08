import { motion } from "motion/react";
import { FaGithub } from "react-icons/fa";
import type { InputHTMLAttributes, ReactNode } from "react";
import EntryLayout from "../UI/EntryLayout.tsx";
import { API_URL } from "../../store/authApi.ts";

/** Shared layout for sign-in and account recovery. */
export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <EntryLayout>
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3 }}
        className="ui-card w-full max-w-md p-5 sm:p-8"
      >
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </motion.div>
    </EntryLayout>
  );
}

export function Field({
  label,
  className,
  ...props
}: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-secondary">{label}</span>
      <input
        {...props}
        className={className ? `ui-field ${className}` : "ui-field"}
      />
    </label>
  );
}

export function SubmitButton({
  children,
  loading,
}: {
  children: ReactNode;
  loading?: boolean;
}) {
  return (
    <button
      type="submit"
      disabled={loading}
      className="ui-button ui-button-primary w-full"
    >
      {loading ? "Please wait…" : children}
    </button>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-danger">
      {message}
    </div>
  );
}

export function FormNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-accent-text">
      {message}
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
      <path
        fill="#EA4335"
        d="M12 5.04c1.62 0 3.06.56 4.2 1.64l3.12-3.12C17.46 1.8 14.96.75 12 .75 7.62.75 3.84 3.27 2.1 6.96l3.66 2.84c.87-2.62 3.3-4.76 6.24-4.76z"
      />
      <path
        fill="#4285F4"
        d="M23.25 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.31c-.27 1.47-1.11 2.72-2.36 3.55v2.95h3.82c2.24-2.06 3.48-5.1 3.48-8.69z"
      />
      <path
        fill="#FBBC05"
        d="M5.77 14.11c-.24-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.68H2.1A11.25 11.25 0 0 0 .75 11.82c0 1.8.43 3.51 1.35 5.14l3.67-2.85z"
      />
      <path
        fill="#34A853"
        d="M12 23.25c3.04 0 5.6-1 7.46-2.72l-3.82-2.95c-1.06.71-2.42 1.13-3.64 1.13-2.94 0-5.37-2.14-6.24-4.76l-3.66 2.84c1.74 3.69 5.52 6.46 9.9 6.46z"
      />
    </svg>
  );
}

export function OAuthButtons({ label, onStart }: { label: string; onStart?: () => void }) {
  return (
    <div className="grid gap-2 min-[380px]:grid-cols-2">
      <a
        href={`${API_URL}/api/auth/oauth/google`}
        onClick={onStart}
        className="ui-button ui-button-secondary px-2"
      >
        <GoogleIcon /> {label} with Google
      </a>
      <a
        href={`${API_URL}/api/auth/oauth/github`}
        onClick={onStart}
        className="ui-button ui-button-secondary px-2"
      >
        <FaGithub className="h-4 w-4" /> {label} with GitHub
      </a>
    </div>
  );
}

export function Divider() {
  return (
    <div className="flex items-center gap-3 text-xs text-muted">
      <span className="h-px flex-1 bg-soft" />
      or
      <span className="h-px flex-1 bg-soft" />
    </div>
  );
}
