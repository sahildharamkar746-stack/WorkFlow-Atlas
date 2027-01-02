"use client";

import Link from "next/link";
import { LoginPanel } from "@/components/auth/login-panel";
import { Icon } from "@/components/dashboard/icons";

export default function LoginPage() {
  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <div className="eyebrow">WORKFLOW-ATLAS / AUTH</div>
          <h1>Sign In</h1>
          <p className="page-intro">
            Sign in with your Supabase Auth credentials to access the workspace.
          </p>
        </div>
      </section>
      <div className="auth-login-shell">
        <LoginPanel />
      </div>
      <div className="auth-login-shell">
        <section className="panel" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap" }}>
          <div>
            <span className="micro-label">DEMO DATA</span>
            <p className="muted-small" style={{ margin: "0.25rem 0 0" }}>
              Try the isolated Candidate, Employer, and Reviewer demo with genuine Ed25519 signing.
            </p>
          </div>
          <Link href="/demo" className="btn">
            <Icon name="shield" size={15} /> Open Interactive Demo
          </Link>
        </section>
      </div>
      <div className="page-footnote" style={{ justifyContent: "flex-start" }}>
        <Icon name="lock" size={14} /> Sessions are authenticated against Supabase Auth and scoped by server-assigned roles.
      </div>
    </div>
  );
}
