"use client";

import { useEffect, useState, ReactNode } from "react";
import { useAuth } from "@/lib/auth/client-auth";
import type { ActorRole } from "@/types/auth";
import Link from "next/link";
import { Icon } from "@/components/dashboard/icons";

type RoleGuardProps = {
  requiredRole: ActorRole;
  children: ReactNode;
  fallback?: ReactNode;
};

export function RoleGuard({
  requiredRole,
  children,
  fallback,
}: RoleGuardProps) {
  const { isAuthenticated, actor, loading, error, logout } = useAuth();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Don't render anything while authentication is still loading on the client.
  // During SSR (mounted === false), render children so the page renders on the server;
  // role enforcement takes effect once the client hydrates.
  if (loading && mounted) {
    return null;
  }
  if (!mounted) {
    return <>{children}</>;
  }

  if (!isAuthenticated || !actor) {
    return (
      fallback ?? (
        <div className="page-stack">
          <section className="card banner banner-err" role="alert">
            <h2>Authentication Required</h2>
            <p>
              You must be authenticated with a <strong>{requiredRole}</strong> role to access this page.
            </p>
            {error && <p className="muted">{error}</p>}
            <div className="btn-row" style={{ marginTop: "0.75rem" }}>
              <Link href="/login" className="btn btn-primary">
                <Icon name="login" size={15} /> Sign In
              </Link>
              <Link href="/" className="btn">
                Return to Home
              </Link>
            </div>
          </section>
        </div>
      )
    );
  }

  if (actor.role !== requiredRole) {
    return (
      fallback ?? (
        <div className="page-stack">
          <section className="card banner banner-err" role="alert">
            <h2>Access Denied</h2>
            <p>
              Your account role is <strong>{actor.role}</strong>, but this page requires{" "}
              <strong>{requiredRole}</strong>.
            </p>
            <div className="btn-row" style={{ marginTop: "0.75rem" }}>
              <Link href="/" className="btn">
                Return to Home
              </Link>
              <button type="button" className="btn btn-danger" onClick={() => void logout()}>
                <Icon name="logout" size={15} /> Sign Out &amp; Switch Account
              </button>
            </div>
          </section>
        </div>
      )
    );
  }

  return <>{children}</>;
}
