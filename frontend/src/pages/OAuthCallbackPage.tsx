import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useDispatch } from "react-redux";
import { Loader2 } from "lucide-react";
import { authApi } from "../store/authApi.ts";
import { setAccessToken } from "../store/authSlice.ts";
import type { AppDispatch } from "../store/index.ts";
import { accessTokenFromHash } from "../lib/oauth.ts";

/**
 * Landing page for the OAuth flow: the auth-service redirects here with a
 * short-lived access token in the URL fragment
 * (/auth/callback#accessToken=<token>) — a fragment, not a query string, so
 * the token never reaches the server in a request line. The refresh cookie
 * is already set httpOnly. The profile is fetched before navigating home,
 * so a failed callback shows an error instead of landing on a blank home.
 */
export default function OAuthCallbackPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const finish = async () => {
      const token = accessTokenFromHash(window.location.hash);
      if (!token) {
        setFailed(true);
        return;
      }
      dispatch(setAccessToken(token));
      try {
        // Await the profile: navigating first used to land home with no
        // user and no error when /me failed.
        await dispatch(authApi.endpoints.getMe.initiate()).unwrap();
        if (!cancelled) navigate("/", { replace: true });
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    void finish();
    return () => {
      cancelled = true;
    };
  }, [navigate, dispatch]);

  if (failed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4">
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-zinc-900 p-6 text-center">
          <h1 className="font-display text-2xl font-bold text-white">Sign-in failed</h1>
          <p className="mt-2 text-sm text-zinc-400">
            We could not finish signing you in. Please try again.
          </p>
          <Link
            to="/login"
            className="mt-6 inline-block rounded-2xl bg-emerald-600 px-6 py-3 font-display font-bold text-white transition hover:bg-emerald-500"
          >
            Back to log in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950">
      <Loader2 className="h-8 w-8 animate-spin text-zinc-400" />
    </div>
  );
}
