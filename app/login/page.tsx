"use client";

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
      <div className="page-footnote" style={{ justifyContent: "flex-start" }}>
        <Icon name="lock" size={14} /> Sessions are authenticated against Supabase Auth and scoped by server-assigned roles.
      </div>
    </div>
  );
}
