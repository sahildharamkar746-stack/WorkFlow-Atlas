"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth/client-auth";
import { Icon } from "@/components/dashboard/icons";

import type { ActorRole } from "@/types/auth";

const roleWorkspaceHref: Record<ActorRole, string> = {
  candidate: "/candidate",
  employer: "/employer",
  reviewer: "/reviewer",
  service: "/",
};

export function LoginPanel() {
  const { login, logout, loading, error, isAuthenticated, actor, clearAuth } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [clientError, setClientError] = useState<string | null>(null);

  // Clear credentials only once authentication actually succeeds so failed attempts keep the entered email.
  useEffect(() => {
    if (isAuthenticated && actor) {
      setEmail("");
      setPassword("");
      setShowPassword(false);
    }
  }, [isAuthenticated, actor]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setClientError(null);
    if (!email.trim() || !password) {
      setClientError("Email and password are required.");
      return;
    }
    await login(email.trim(), password);
  }

  async function handleLogout() {
    setClientError(null);
    await logout();
    clearAuth();
  }

  if (isAuthenticated && actor) {
    return (
      <section className="card stack-sm" aria-label="Authenticated session">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
            <span className="metric-icon metric-icon-green">
              <Icon name="shield" size={18} />
            </span>
            <div>
              <span className="micro-label">AUTHENTICATED SESSION</span>
              <h2 style={{ margin: "0.15rem 0 0" }}>Signed In</h2>
            </div>
          </div>
          <span className="badge badge-ok">{actor.role}</span>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          User ID: <code>{actor.userId}</code>
        </p>
        <div className="btn-row">
          <Link href={roleWorkspaceHref[actor.role]} className="btn btn-primary">
            <Icon name="arrow" size={15} />
            Open {actor.role} workspace
          </Link>
          <button type="button" className="btn btn-danger" onClick={handleLogout} disabled={loading}>
            <Icon name="logout" size={15} />
            {loading ? "Signing out..." : "Sign Out"}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="card stack-sm" aria-label="Sign In">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
          <span className="metric-icon metric-icon-blue">
            <Icon name="login" size={18} />
          </span>
          <div>
            <span className="micro-label">SUPABASE AUTH</span>
            <h2 style={{ margin: "0.15rem 0 0" }}>Sign In</h2>
          </div>
        </div>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Sign in with your Supabase Auth credentials. Your role is derived from server-controlled
        app_metadata and cannot be overridden from the client.
      </p>
      <form onSubmit={handleLogin} className="form-grid">
        <div className="field">
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="login-password">Password</label>
          <div className="auth-password-wrap">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="auth-password-toggle"
              aria-label={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>
        {clientError ? <div className="banner banner-err">{clientError}</div> : null}
        {error ? <div className="banner banner-err">{error}</div> : null}
        <div className="btn-row">
          <button type="submit" className="btn btn-primary" disabled={loading || !email || !password}>
            <Icon name="login" size={15} />
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </div>
      </form>
    </section>
  );
}
