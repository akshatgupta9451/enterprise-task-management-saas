import { Navigate, Outlet, useLocation } from "react-router";

import { PageSpinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/Display";
import { Button } from "@/components/ui/Button";
import { logout } from "@/store/authSlice";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { Building2 } from "lucide-react";

export interface RedirectState {
  from?: string;
}

function FullScreenSpinner() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <PageSpinner />
    </div>
  );
}

/** Authenticated area: waits for session restore, then requires a user and an organization. */
export function RequireAuth() {
  const dispatch = useAppDispatch();
  const status = useAppSelector((s) => s.auth.status);
  const orgId = useAppSelector((s) => s.org.currentOrgId);
  const location = useLocation();

  if (status === "idle" || status === "loading") return <FullScreenSpinner />;
  if (status === "unauthenticated") {
    const state: RedirectState = { from: location.pathname + location.search };
    return <Navigate to="/login" replace state={state} />;
  }
  if (!orgId) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <EmptyState
          icon={<Building2 className="size-6" />}
          title="You're not in any organization"
          description="Ask an organization owner to invite you, then sign in again."
          action={<Button onClick={() => dispatch(logout())}>Sign out</Button>}
        />
      </div>
    );
  }
  return <Outlet />;
}

/** Login/register: redirect signed-in users to where they were heading. */
export function GuestOnly() {
  const status = useAppSelector((s) => s.auth.status);
  const location = useLocation();

  if (status === "idle" || status === "loading") return <FullScreenSpinner />;
  if (status === "authenticated") {
    const from = (location.state as RedirectState | null)?.from;
    return <Navigate to={from && from !== "/login" ? from : "/"} replace />;
  }
  return <Outlet />;
}
