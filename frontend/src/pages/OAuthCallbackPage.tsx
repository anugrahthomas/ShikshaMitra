import { useEffect } from "react";
import EntryLayout from "../components/UI/EntryLayout.tsx";
import { useLocation, useNavigate } from "react-router";
import { useDispatch } from "react-redux";
import { Loader2 } from "lucide-react";
import { authApi } from "../store/authApi.ts";
import type { AppDispatch } from "../store/index.ts";
import { classReturnPath } from "../call/joinRoom.ts";
import { accessTokenFromHash } from "../lib/oauth.ts";

export default function OAuthCallbackPage() {
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();
  const { hash } = useLocation();

  useEffect(() => {
    let active = true;
    let classCode: string | null = null;
    try {
      classCode = sessionStorage.getItem("shikshamitra-return-class");
    } catch {
      // The callback can still return to Home when storage is unavailable.
    }
    const destination = classReturnPath(classCode);
    const fail = (code: string) => {
      const params = new URLSearchParams({ error: code });
      if (destination && classCode) params.set("class", classCode);
      navigate(`/login?${params}`, { replace: true });
    };
    const token = accessTokenFromHash(hash);
    if (!token) {
      fail("oauth_expired");
      return;
    }

    const request = dispatch(authApi.endpoints.completeOAuth.initiate(token, { track: false }));
    void request.unwrap().then(() => {
      if (!active) return;
      try {
        sessionStorage.removeItem("shikshamitra-return-class");
      } catch {
        // Optional browser storage.
      }
      navigate(destination ?? "/", { replace: true });
    }, (failure: unknown) => {
      if (!active) return;
      const status = (failure as { status?: unknown } | null)?.status;
      fail(status === "FETCH_ERROR" || status === "TIMEOUT_ERROR" ? "oauth_connection" : "oauth_failed");
    });

    return () => {
      active = false;
      request.abort();
    };
  }, [navigate, dispatch, hash]);

  return (
    <EntryLayout>
      <div role="status" className="flex items-center gap-3 text-sm text-muted">
        <Loader2 className="size-6 animate-spin" aria-hidden="true" /> Finishing sign-in…
      </div>
    </EntryLayout>
  );
}
