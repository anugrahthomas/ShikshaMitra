import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, Navigate } from "react-router";
import { useSelector } from "react-redux";
import { motion } from "motion/react";
import { ArrowLeft, BadgeCheck, Camera, Loader2, Trash2, Users } from "lucide-react";
import {
  API_URL,
  apiErrorMessage,
  useChangePasswordMutation,
  useGetMeQuery,
  useRemoveAvatarMutation,
  useResendVerificationMutation,
  useUpdateMeMutation,
  useUploadAvatarMutation,
} from "../store/authApi.ts";
import type { RootState } from "../store/index.ts";
import { Field, FormError, SubmitButton } from "../components/Auth/auth-ui.tsx";
import SecuritySettings from "../components/Auth/SecuritySettings.tsx";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-3xl border border-white/10 bg-white/10 p-6 shadow-2xl backdrop-blur-xl">
      <h2 className="mb-5 font-display text-lg font-bold text-white">{title}</h2>
      {children}
    </section>
  );
}

export default function DashboardPage() {
  const { isLoading: meLoading } = useGetMeQuery();
  const user = useSelector((s: RootState) => s.auth.user);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [updateMe, { isLoading: saving, error: profileError }] = useUpdateMeMutation();

  const [preview, setPreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadAvatar, { isLoading: uploading, error: avatarError }] =
    useUploadAvatarMutation();
  const [removeAvatar, { isLoading: removing, error: removeAvatarError }] =
    useRemoveAvatarMutation();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [securityMsg, setSecurityMsg] = useState<string | null>(null);
  const [securityLocalError, setSecurityLocalError] = useState<string | null>(null);
  const [changePassword, { isLoading: changingPw, error: pwError }] =
    useChangePasswordMutation();

  const [resendVerification, { isLoading: resending, data: resent }] =
    useResendVerificationMutation();

  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (user && loadedFor.current !== user.id) {
      loadedFor.current = user.id;
      setName(user.name);
      setPhone(user.phone ?? "");
      setSavedMsg(null);
    }
  }, [user]);

  if (!meLoading && !user) return <Navigate to="/login" replace />;
  if (!user) return null;

  const avatarSrc =
    preview ?? (user.avatarUrl ? `${API_URL}${user.avatarUrl}` : null);

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    try {
      await updateMe({
        name: name.trim(),
        phone: phone.trim() === "" ? null : phone.trim(),
      }).unwrap();
      setSavedMsg("Profile saved.");
    } catch {
      /* surfaced via `profileError` */
    }
  };

  const onAvatarFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setPreview(objectUrl);
    const form = new FormData();
    form.append("avatar", file);
    try {
      await uploadAvatar(form).unwrap();
    } catch {
      /* surfaced via `avatarError` */
    } finally {
      URL.revokeObjectURL(objectUrl);
      setPreview(null);
    }
  };

  const handleRemoveAvatar = async () => {
    try {
      await removeAvatar().unwrap();
    } catch {
      /* surfaced via removeAvatarError in the avatar FormError below */
    }
  };

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault();
    setSecurityMsg(null);
    setSecurityLocalError(null);
    if (newPassword !== confirmPassword) {
      setSecurityLocalError("New passwords do not match.");
      return;
    }
    if (newPassword.length < 8) {
      setSecurityLocalError("New password must be at least 8 characters.");
      return;
    }
    try {
      await changePassword({ currentPassword, newPassword }).unwrap();
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSecurityMsg("Password changed. Your other devices were signed out.");
    } catch {
      /* surfaced via `pwError` */
    }
  };

  return (
    <div className="relative min-h-screen bg-zinc-950 px-4 py-8">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="mx-auto w-full max-w-2xl space-y-5"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              title="Back"
              aria-label="Back"
              className="rounded-full border border-white/10 bg-white/10 p-2.5 text-zinc-300 backdrop-blur-xl transition hover:bg-white/20 hover:text-white"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div>
              <h1 className="font-display text-2xl font-bold text-white">
                Account settings
              </h1>
              <p className="text-sm text-zinc-400">{user.email}</p>
            </div>
          </div>
          {user.role === "teacher" && (
            <Link
              to="/admin/users"
              className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/10 px-4 py-2 text-sm font-semibold text-white backdrop-blur-xl transition hover:bg-white/20"
            >
              <Users className="h-4 w-4" /> Manage users
            </Link>
          )}
        </div>

        <Section title="Profile">
          <div className="mb-6 flex items-center gap-4">
            <div className="relative">
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt="Avatar"
                  className="h-20 w-20 rounded-full object-cover ring-2 ring-white/20"
                />
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-600 text-2xl font-bold text-white ring-2 ring-white/20">
                  {initials(user.name)}
                </div>
              )}
              {(uploading || removing) && (
                <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/60">
                  <Loader2 className="h-6 w-6 animate-spin text-white" />
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void onAvatarFile(e)}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/10 px-4 py-2 text-sm font-semibold text-white backdrop-blur-xl transition hover:bg-white/20 disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                {user.avatarUrl ? "Change" : "Add avatar"}
              </button>
              {user.avatarUrl && (
                <button
                  type="button"
                  disabled={removing}
                  onClick={() => void handleRemoveAvatar()}
                  className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/10 px-4 py-2 text-sm font-semibold text-zinc-300 transition hover:bg-white/20 hover:text-white disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" /> Remove
                </button>
              )}
            </div>
          </div>
          <FormError
            message={
              avatarError
                ? apiErrorMessage(avatarError)
                : removeAvatarError
                  ? apiErrorMessage(removeAvatarError)
                  : null
            }
          />

          <form onSubmit={(e) => void saveProfile(e)} className="space-y-4">
            <FormError message={profileError ? apiErrorMessage(profileError) : null} />
            {savedMsg && (
              <p className="text-sm font-semibold text-emerald-300">{savedMsg}</p>
            )}
            <Field
              label="Name"
              type="text"
              required
              maxLength={40}
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Field
              label="Phone number"
              type="tel"
              autoComplete="tel"
              placeholder="+91 98765 43210"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-zinc-300">
                Your role
              </span>
              <p className="text-sm text-zinc-200">
                {user.role === "teacher" ? "Teacher" : "Student"}
              </p>
              <p className="mt-1.5 text-xs text-zinc-500">
                Teachers can mute everyone, remove people and lock the meeting. Only a teacher
                admin can change your role.
              </p>
            </div>
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-zinc-300">
                Email
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-zinc-200">{user.email}</span>
                {user.emailVerified ? (
                  <span className="flex items-center gap-1 rounded-full bg-emerald-600/20 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                    <BadgeCheck className="h-3.5 w-3.5" /> Verified
                  </span>
                ) : (
                  <>
                    <span className="rounded-full bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-300">
                      Not verified
                    </span>
                    <button
                      type="button"
                      disabled={resending}
                      onClick={() =>
                        void resendVerification({ email: user.email }).catch(() => {})
                      }
                      className="text-xs font-semibold text-white hover:underline disabled:opacity-50"
                    >
                      {resent ? "Email sent" : resending ? "Sending…" : "Resend verification"}
                    </button>
                  </>
                )}
              </div>
            </div>
            <SubmitButton loading={saving}>Save changes</SubmitButton>
          </form>
        </Section>

        <Section title="Security">
          <form onSubmit={(e) => void submitPassword(e)} className="space-y-4">
            <FormError
              message={
                securityLocalError ?? (pwError ? apiErrorMessage(pwError) : null)
              }
            />
            {securityMsg && (
              <p className="text-sm font-semibold text-emerald-300">{securityMsg}</p>
            )}
            <Field
              label="Current password"
              type="password"
              required
              autoComplete="current-password"
              placeholder="••••••••"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="New password"
                type="password"
                required
                autoComplete="new-password"
                placeholder="Min. 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <Field
                label="Confirm new password"
                type="password"
                required
                autoComplete="new-password"
                placeholder="••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
            <SubmitButton loading={changingPw}>Change password</SubmitButton>
          </form>

          <div className="mt-6 border-t border-white/10 pt-5">
            <SecuritySettings />
          </div>
        </Section>
      </motion.div>
    </div>
  );
}
