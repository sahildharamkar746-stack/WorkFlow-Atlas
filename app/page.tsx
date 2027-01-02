"use client";

import Link from "next/link";
import { Icon } from "@/components/dashboard/icons";
import { useAuth } from "@/lib/auth/client-auth";

const workspaces = [
  {
    title: "Candidate Workspace",
    description:
      "Validate evidence metadata, create Ed25519 proofs, and manage employer disclosures.",
    href: "/candidate",
    icon: "file" as const,
    role: "candidate" as const,
  },
  {
    title: "Employer Workspace",
    description: "Retrieve disclosed proofs and verify Ed25519 signatures.",
    href: "/employer",
    icon: "briefcase" as const,
    role: "employer" as const,
  },
  {
    title: "Reviewer Workspace",
    description: "Inspect the review queue and verify proof integrity.",
    href: "/reviewer",
    icon: "users" as const,
    role: "reviewer" as const,
  },
] as const;

export default function OverviewPage() {
  const { isAuthenticated, actor, logout, loading } = useAuth();

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <div className="eyebrow">WORKFLOW-ATLAS / WORKSPACE</div>
          <h1>Workspace overview</h1>
          <p className="page-intro">
            Choose a workspace to explore the evidence workflow. Each workspace requires the
            corresponding authenticated role.
          </p>
        </div>
        {isAuthenticated && actor ? (
          <div>
            <button
              type="button"
              className="button button-outline"
              onClick={() => void logout()}
              disabled={loading}
            >
              <Icon name="logout" size={16} /> Sign Out
            </button>
          </div>
        ) : null}
      </section>

      {!isAuthenticated ? (
        <div className="session-notice">
          <p className="muted">
            No authenticated session. Sign in with your Candidate, Employer, or Reviewer account to
            access role-restricted features.
          </p>
          <Link href="/login" className="btn btn-primary">
            <Icon name="login" size={15} /> Go to Sign In
          </Link>
        </div>
      ) : (
        actor && (
          <div className="session-active">
            <span className="badge badge-ok">Authenticated as {actor.role}</span>
            <span className="muted">· {actor.userId}</span>
          </div>
        )
      )}

      <section className="metric-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }} aria-label="Workspaces">
        {workspaces.map(({ title, description, href, icon, role }) => {
          const allowed = isAuthenticated ? actor?.role === role : false;
          return (
            <article
              className={`metric-card${!allowed ? " metric-card-restricted" : ""}`}
              key={href}
            >
              <div className="metric-top">
                <span className="metric-label">{role.toUpperCase()}</span>
                <span className="metric-icon metric-icon-blue">
                  <Icon name={icon} size={18} />
                </span>
              </div>
              <div style={{ marginTop: "0.75rem" }}>
                <h2 style={{ margin: "0 0 0.35rem", fontSize: "1.05rem" }}>{title}</h2>
                <p className="page-intro" style={{ fontSize: "0.85rem" }}>{description}</p>
                {!isAuthenticated || !allowed ? (
                  <div className="access-note">
                    <span className="muted">Requires {role} authentication</span>
                  </div>
                ) : null}
              </div>
              <div style={{ marginTop: "0.85rem" }}>
                <Link className="text-link" href={href}>
                  Open workspace <Icon name="arrow" size={14} />
                </Link>
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
