import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useDispatch } from "react-redux";
import { Loader2 } from "lucide-react";
import { authApi } from "../store/authApi.ts";
import { setAccessToken } from "../store/authSlice.ts";
import type { AppDispatch } from "../store/index.ts";

/**
 * Landing page for the OAuth flow: the auth-service redirects here with a
 * short-lived access token (the refresh cookie is already set httpOnly).
 */
export default function OAuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();

  useEffect(() => {
    const token = params.get("accessToken");
    if (!token) {
      navigate("/login", { replace: true });
      return;
    }
    dispatch(setAccessToken(token));
    // Pull the user profile, then land home (history replaced — the token
    // never lingers in the address bar).
    dispatch(authApi.endpoints.getMe.initiate());
    navigate("/", { replace: true });
  }, [params, navigate, dispatch]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950">
      <Loader2 className="h-8 w-8 animate-spin text-zinc-400" />
    </div>
  );
}
