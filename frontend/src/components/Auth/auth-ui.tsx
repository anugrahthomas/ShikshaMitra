import { motion } from "motion/react";
import { FaGithub } from "react-icons/fa";
import type { InputHTMLAttributes, ReactNode } from "react";
import { API_URL } from "../../store/authApi.ts";

/** Glassy page shell + card, matching the Controls bar aesthetic. */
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
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 py-12">
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3 }}
        className="w-full max-w-md rounded-3xl border border-white/10 bg-white/10 p-8 shadow-2xl backdrop-blur-xl"
      >
        <h1 className="font-display text-3xl font-bold text-white">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-zinc-400">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </motion.div>
    </div>
  );
}

export function Field({
  label,
  ...props
}: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-zinc-300">{label}</span>
      <input
        {...props}
        className="w-full rounded-full border border-white/10 bg-black/40 px-5 py-3 text-sm text-white placeholder:text-zinc-500 transition focus:border-white/30 focus:outline-none"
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
      className="w-full rounded-full bg-white py-3 text-sm font-bold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
    >
      {loading ? "Please wait…" : children}
    </button>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
      {message}
    </div>
  );
}

export function FormNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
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

export function OAuthButtons({ label }: { label: string }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <a
        href={`${API_URL}/api/auth/oauth/google`}
        className="flex items-center justify-center gap-2 rounded-full border border-white/10 bg-white/10 py-3 text-sm font-semibold text-white transition hover:bg-white/20"
      >
        <GoogleIcon /> {label} with Google
      </a>
      <a
        href={`${API_URL}/api/auth/oauth/github`}
        className="flex items-center justify-center gap-2 rounded-full border border-white/10 bg-white/10 py-3 text-sm font-semibold text-white transition hover:bg-white/20"
      >
        <FaGithub className="h-4 w-4" /> {label} with GitHub
      </a>
    </div>
  );
}

export function Divider() {
  return (
    <div className="flex items-center gap-3 text-xs text-zinc-500">
      <span className="h-px flex-1 bg-white/10" />
      or
      <span className="h-px flex-1 bg-white/10" />
    </div>
  );
}
