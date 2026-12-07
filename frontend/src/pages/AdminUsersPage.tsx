import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, Navigate } from "react-router";
import { useSelector } from "react-redux";
import { motion } from "motion/react";
import { ArrowLeft, Download, MailPlus, Upload } from "lucide-react";
import {
  apiErrorMessage,
  useCreateInviteMutation,
  useGetAdminUsersQuery,
  useGetInvitesQuery,
  useGetMeQuery,
  useImportUsersMutation,
  useSetUserRoleMutation,
  useSetUserStatusMutation,
} from "../store/authApi.ts";
import type { RootState } from "../store/index.ts";
import { Field, FormError } from "../components/Auth/auth-ui.tsx";

function timeAgo(ms: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

const ADMIN_PAGE_SIZE = 20;

export default function AdminUsersPage() {
  const user = useSelector((s: RootState) => s.auth.user);
  const { isLoading: meLoading } = useGetMeQuery();
  const isTeacher = !!user && user.role === "teacher";
  const [page, setPage] = useState(1);
  const { data: usersData, isLoading: usersLoading } = useGetAdminUsersQuery(
    { limit: ADMIN_PAGE_SIZE, skip: (page - 1) * ADMIN_PAGE_SIZE },
    { skip: !isTeacher },
  );
  const { data: invitesData } = useGetInvitesQuery(undefined, { skip: !isTeacher });
  const [setUserStatus, { isLoading: settingStatus, error: statusError }] =
    useSetUserStatusMutation();
  const [setUserRole, { isLoading: settingRole, error: roleError }] = useSetUserRoleMutation();
  const [createInvite, { isLoading: inviting, error: inviteError }] = useCreateInviteMutation();
  const [importUsers, { isLoading: importing, error: importError, data: importResult }] =
    useImportUsersMutation();

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"teacher" | "student">("student");
  const [inviteSent, setInviteSent] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!meLoading && !user) return <Navigate to="/login" replace />;
  if (user && user.role !== "teacher") return <Navigate to="/dashboard" replace />;
  if (!user) return null;

  const submitInvite = async (e: FormEvent) => {
    e.preventDefault();
    setInviteSent(null);
    try {
      const result = await createInvite({ email: inviteEmail.trim(), role: inviteRole }).unwrap();
      setInviteSent(`Invitation sent to ${result.invite.email} as ${result.invite.role}.`);
      setInviteEmail("");
    } catch {
      /* surfaced via inviteError */
    }
  };

  const onImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    try {
      await importUsers(form).unwrap();
    } catch {
      /* surfaced via importError */
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob(["name,email,role\nAna,ana@example.com,teacher\nBen,ben@example.com,student\n"], {
      type: "text/csv",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "users-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-zinc-950 px-4 py-8">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="mx-auto max-w-4xl space-y-6"
      >
        <div className="flex items-center gap-3">
          <Link
            to="/dashboard"
            title="Back"
            aria-label="Back"
            className="rounded-full border border-white/10 bg-white/10 p-2.5 text-zinc-300 backdrop-blur-xl transition hover:bg-white/20 hover:text-white"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Manage users</h1>
            <p className="text-sm text-zinc-400">Invite, import, suspend and reactivate accounts.</p>
          </div>
        </div>

        {/* Users */}
        <section className="rounded-3xl border border-white/10 bg-white/10 p-6 shadow-2xl backdrop-blur-xl">
          <h2 className="mb-4 font-display text-lg font-bold text-white">Users</h2>
          <FormError message={statusError ? apiErrorMessage(statusError) : null} />
          <FormError message={roleError ? apiErrorMessage(roleError) : null} />
          {usersLoading ? (
            <p className="text-sm text-zinc-400">Loading…</p>
          ) : (
            <>
            <div className="space-y-2">
              {(usersData?.users ?? []).map((u) => (
                <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-black/30 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">
                      {u.name} <span className="font-normal text-zinc-400">· {u.email}</span>
                    </p>
                    <p className="text-xs text-zinc-500">
                      {u.role} · {u.status === "suspended" ? "suspended" : "active"}
                      {u.emailVerified ? " · email verified" : " · email unverified"}
                      {u.twoFactorEnabled ? " · 2FA on" : ""} · joined {timeAgo(u.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <select
                      value={u.role}
                      disabled={u.id === user.id || settingRole}
                      title={u.id === user.id ? "You cannot change your own role" : "Change role"}
                      onChange={(e) =>
                        void setUserRole({
                          id: u.id,
                          role: e.target.value as "teacher" | "student",
                        }).unwrap().catch(() => {})
                      }
                      className="cursor-pointer rounded-full border border-white/10 bg-zinc-800 px-2 py-1.5 text-xs font-semibold text-white outline-none disabled:opacity-50"
                    >
                      <option value="student" className="text-zinc-900">Student</option>
                      <option value="teacher" className="text-zinc-900">Teacher</option>
                    </select>
                    {u.id !== user.id && (
                      <button
                        type="button"
                        disabled={settingStatus}
                        onClick={() =>
                          void setUserStatus({
                            id: u.id,
                            status: u.status === "suspended" ? "active" : "suspended",
                          })
                        }
                        className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                          u.status === "suspended"
                            ? "bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30"
                            : "bg-red-500/20 text-red-300 hover:bg-red-500/30"
                        }`}
                      >
                        {u.status === "suspended" ? "Reactivate" : "Suspend"}
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {(usersData?.users ?? []).length === 0 && (
                <p className="text-sm text-zinc-500">No users yet.</p>
              )}
            </div>
            <div className="mt-4 flex items-center justify-between">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
                className="rounded-full border border-white/10 px-4 py-1.5 text-xs font-semibold text-zinc-300 transition hover:bg-white/5 disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-xs text-zinc-500">Page {page}</span>
              <button
                type="button"
                disabled={(usersData?.users ?? []).length < ADMIN_PAGE_SIZE}
                onClick={() => setPage(page + 1)}
                className="rounded-full border border-white/10 px-4 py-1.5 text-xs font-semibold text-zinc-300 transition hover:bg-white/5 disabled:opacity-40"
              >
                Next
              </button>
            </div>
            </>
          )}
        </section>

        {/* Invitations */}
        <section className="rounded-3xl border border-white/10 bg-white/10 p-6 shadow-2xl backdrop-blur-xl">
          <h2 className="mb-4 font-display text-lg font-bold text-white">Invite someone</h2>
          <form onSubmit={submitInvite} className="space-y-4">
            <FormError message={inviteError ? apiErrorMessage(inviteError) : null} />
            {inviteSent && <p className="text-sm font-semibold text-emerald-300">{inviteSent}</p>}
            <div className="grid gap-4 sm:grid-cols-[1fr_180px]">
              <Field
                label="Email"
                type="email"
                required
                placeholder="colleague@example.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-zinc-300">Role</span>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as "teacher" | "student")}
                  className="w-full cursor-pointer rounded-xl border border-white/10 bg-zinc-800 px-4 py-3 text-sm font-semibold text-white outline-none focus:border-emerald-500"
                >
                  <option value="student" className="text-zinc-900">Student</option>
                  <option value="teacher" className="text-zinc-900">Teacher</option>
                </select>
              </div>
            </div>
            <button
              type="submit"
              disabled={inviting}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              <MailPlus className="h-4 w-4" /> {inviting ? "Sending…" : "Send invitation"}
            </button>
          </form>
          <div className="mt-5 space-y-2 border-t border-white/10 pt-4">
            {(invitesData?.invites ?? []).map((inv) => {
              const state = inv.usedAt
                ? "used"
                : inv.expiresAt < Date.now()
                  ? "expired"
                  : "pending";
              return (
                <div key={`${inv.email}-${inv.createdAt}`} className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-zinc-300">
                    {inv.email} · {inv.role} · invited by {inv.invitedByName}
                  </span>
                  <span className="text-xs text-zinc-500">
                    {state} · {timeAgo(inv.createdAt)}
                  </span>
                </div>
              );
            })}
            {(invitesData?.invites ?? []).length === 0 && (
              <p className="text-sm text-zinc-500">No invitations yet.</p>
            )}
          </div>
        </section>

        {/* Bulk import */}
        <section className="rounded-3xl border border-white/10 bg-white/10 p-6 shadow-2xl backdrop-blur-xl">
          <h2 className="mb-4 font-display text-lg font-bold text-white">Bulk import (CSV)</h2>
          <p className="mb-4 text-sm text-zinc-400">
            Upload a CSV with columns <span className="font-mono text-zinc-300">name, email, role</span> (header
            optional, role defaults to student, max 100 rows). Each new user gets a verification email and sets
            their password with Forgot password.
          </p>
          <FormError message={importError ? apiErrorMessage(importError) : null} />
          <div className="flex flex-wrap gap-3">
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => void onImportFile(e)}
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" /> {importing ? "Importing…" : "Choose CSV file"}
            </button>
            <button
              type="button"
              onClick={downloadTemplate}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-zinc-300 transition hover:bg-white/20 hover:text-white"
            >
              <Download className="h-4 w-4" /> Template
            </button>
          </div>
          {importResult && (
            <div className="mt-4 space-y-1 text-sm">
              <p className="font-semibold text-emerald-300">
                Created {importResult.created.length} account(s).
              </p>
              {importResult.skipped.map((s) => (
                <p key={s} className="text-zinc-400">Skipped: {s}</p>
              ))}
              {importResult.errors.map((e) => (
                <p key={e} className="text-red-400">{e}</p>
              ))}
            </div>
          )}
        </section>
      </motion.div>
    </div>
  );
}
