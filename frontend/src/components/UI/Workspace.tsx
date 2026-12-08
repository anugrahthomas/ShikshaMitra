import { useId, useRef } from "react";
import { BookOpen, CalendarDays, House, LogOut, Settings, Users } from "lucide-react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useDispatch, useSelector } from "react-redux";
import { API_URL, useLogoutMutation } from "../../store/authApi.ts";
import { loggedOut, selectCanManageUsers } from "../../store/authSlice.ts";
import type { AppDispatch, RootState } from "../../store/index.ts";
import MeetingReminders from "../Meetings/MeetingReminders.tsx";
import ThemeToggle from "./ThemeToggle.tsx";

export function Brand() {
  return (
    <Link to="/" className="inline-flex shrink-0 items-center gap-1.5 rounded-xl sm:gap-2.5" aria-label="ShikshaMitra home">
      <span className="grid size-8 place-items-center rounded-xl bg-accent text-on-accent sm:size-9">
        <BookOpen size={18} aria-hidden="true" />
      </span>
      <span className="font-display text-base font-extrabold tracking-tight sm:text-xl">ShikshaMitra</span>
    </Link>
  );
}

export default function Workspace() {
  const user = useSelector((state: RootState) => state.auth.user);
  const canManageUsers = useSelector(selectCanManageUsers);
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [logout] = useLogoutMutation();
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const menuId = useId();

  const closeAccount = () => {
    if (accountMenu.current) accountMenu.current.open = false;
  };

  const signOut = async () => {
    try {
      await logout().unwrap();
    } catch {
      // Clear the local session even when the server cannot be reached.
    }
    dispatch(loggedOut());
    closeAccount();
    navigate("/");
  };

  return (
    <div className="min-h-dvh">
      <a href="#workspace-main" className="sr-only z-50 focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:rounded-xl focus:bg-surface focus:p-3">
        Skip to content
      </a>
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex min-h-17 max-w-7xl flex-wrap items-center justify-between gap-x-1 px-4 py-2 sm:gap-x-4 sm:px-8">
          <Brand />
          {user && (
            <nav aria-label="Classroom" className="order-last flex w-full gap-1 pt-1 sm:order-0 sm:w-auto sm:pt-0">
              <NavLink to="/" end className="workspace-nav"><House size={17} aria-hidden="true" /> Home</NavLink>
              <NavLink to="/meetings" className="workspace-nav"><CalendarDays size={17} aria-hidden="true" /> Schedule</NavLink>
              <NavLink to="/join" className="workspace-nav">Join a room</NavLink>
            </nav>
          )}
          {!user && pathname === "/" && (
            <nav aria-label="Explore ShikshaMitra" className="hidden items-center gap-1 md:flex">
              <a href="#classroom" className="workspace-nav">Classroom features</a>
              <a href="#get-started" className="workspace-nav">Getting started</a>
              <Link to="/join" className="workspace-nav">Join a room</Link>
            </nav>
          )}
          <div className="flex items-center gap-1 sm:gap-2">
            <ThemeToggle />
            {user ? (
              <details ref={accountMenu} key={pathname} className="relative" onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) closeAccount();
              }} onKeyDown={(event) => {
                if (event.key === "Escape") {
                  closeAccount();
                  accountMenu.current?.querySelector("summary")?.focus();
                }
              }}>
                <summary aria-controls={menuId} className="workspace-nav list-none [&::-webkit-details-marker]:hidden">
                  {user.avatarUrl ? (
                    <img className="size-8 rounded-full object-cover" src={API_URL + user.avatarUrl} alt="" />
                  ) : (
                    <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-soft text-xs font-bold text-accent-text">
                      {user.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}
                    </span>
                  )}
                  <span className="max-w-20 truncate sm:max-w-32">{user.name}</span>
                </summary>
                <div id={menuId} className="ui-card absolute right-0 top-full z-30 mt-2 grid w-48 gap-1 p-1.5">
                  <Link to="/dashboard" onClick={closeAccount} className="workspace-nav"><Settings size={17} aria-hidden="true" /> Account settings</Link>
                  {canManageUsers && (
                    <Link to="/admin/users" onClick={closeAccount} className="workspace-nav"><Users size={17} aria-hidden="true" /> Manage users</Link>
                  )}
                  <button type="button" onClick={() => void signOut()} className="workspace-nav"><LogOut size={17} aria-hidden="true" /> Sign out</button>
                </div>
              </details>
            ) : (
              <div className="flex items-center gap-1 sm:gap-2">
                <Link to="/login" className="workspace-nav max-sm:px-1.5">Sign in</Link>
                <Link to="/signup" className="ui-button ui-button-primary max-sm:px-2">Sign up</Link>
              </div>
            )}
          </div>
        </div>
      </header>
      {user && <MeetingReminders userId={user.id} />}
      <main id="workspace-main" tabIndex={-1} className="workspace-content">
        <Outlet />
      </main>
    </div>
  );
}
