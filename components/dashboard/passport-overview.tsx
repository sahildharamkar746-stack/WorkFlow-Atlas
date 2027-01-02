"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { Icon } from "@/components/dashboard/icons";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { demoSkills } from "@/components/dashboard/demo-data";
import { useAuth } from "@/lib/auth/client-auth";
import { callApi } from "@/components/client-api";

type ProofRecord = {
  id: string;
  candidateId: string;
  actorId: string;
  keyId: string;
  status: "active" | "superseded" | "revoked";
  createdAt: string;
  evidenceIds: string[];
  evidenceDigest: string;
  proofArtifactDigest: string;
  signature: string;
  verifiedAt: string;
};

export function PassportOverview() {
  const { token, actor } = useAuth();
  const [proofs, setProofs] = useState<ProofRecord[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !actor || actor.role !== "candidate") return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    callApi("/api/proofs", { method: "GET", token })
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.body && typeof res.body === "object" && "data" in res.body) {
          setProofs((res.body as { data: ProofRecord[] }).data);
        } else {
          setProofs([]);
          setError(
            res.body && typeof res.body === "object" && "error" in res.body
              ? (res.body as { error: { message?: string } }).error?.message || `HTTP ${res.status}`
              : `HTTP ${res.status}`,
          );
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load proofs");
        setProofs([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, actor]);

  const activeCount = proofs?.filter((p) => p.status === "active").length ?? 0;
  const totalCount = proofs?.length ?? 0;

  return (
    <div className="page-stack passport-page">
      {error && <div className="banner banner-err">{error}</div>}

      <div className="demo-banner">
        <span className="demo-banner-icon">
          <Icon name="shield" size={16} />
        </span>
        <span>
          <strong>Evidence passport</strong> — signed Ed25519 proof records load from{" "}
          <code>GET /api/proofs</code>; raw evidence reads remain HTTP 503 contained.
        </span>
        <span className="banner-spacer" />
      </div>

      <section className="welcome-row passport-welcome">
        <div>
          <div className="eyebrow">CANDIDATE / EVIDENCE PASSPORT</div>
          <h1>Evidence passport</h1>
          <p className="page-intro">
            A clear view of your signed Ed25519 proof records and their cryptographic status.
          </p>
        </div>
        <Link href="/candidate/disclosure" className="button button-outline">
          <Icon name="share" size={16} /> Choose What to Share
        </Link>
      </section>

      <section className="passport-profile panel">
        <div className="passport-person">
          <div className="avatar avatar-large">
            {actor ? actor.role.slice(0, 1).toUpperCase() : "C"}
          </div>
          <div>
            <div className="profile-name-row">
              <h2>{actor ? `Candidate ${actor.userId.slice(0, 8)}…` : "Candidate Passport"}</h2>
              <span className="synthetic-tag">AUTHENTICATED SESSION</span>
            </div>
            <p>{actor ? `Role: ${actor.role}` : "Server-assigned candidate identity"}</p>
            <div className="profile-meta">
              <span>
                <Icon name="shield" size={15} /> {actor ? actor.userId : "Sign in required"}
              </span>
              <span>
                <Icon name="lock" size={14} /> Evidence reads contained (HTTP 503)
              </span>
            </div>
          </div>
        </div>
        <div className="passport-profile-side">
          <span className="micro-label">PROOF RECORDS</span>
          <strong>{loading ? "Loading…" : `${activeCount} active`}</strong>
          <span className="muted-small">{totalCount} total on file</span>
        </div>
      </section>

      <section className="verification-panel panel">
        <div className="verification-icon">
          <Icon name="shield" size={21} />
        </div>
        <div className="verification-copy">
          <span className="micro-label">CRYPTOGRAPHIC PROOF LIFECYCLE</span>
          <h2>
            {activeCount > 0
              ? `${activeCount} active signed proof record${activeCount === 1 ? "" : "s"}`
              : "No active proof records loaded"}
          </h2>
          <p>
            Proof records are signed with Ed25519 keys registered in the authoritative backend key
            registry. Use Employer verification to inspect signatures.
          </p>
        </div>
        <div className="verification-checks">
          <div>
            <span className="check-ring check-ring-neutral">{activeCount}</span>
            <span>
              <strong>Active proofs</strong>
              <small>Ed25519 signed</small>
            </span>
          </div>
          <div>
            <span className="check-ring check-ring-neutral">503</span>
            <span>
              <strong>Evidence feed</strong>
              <small>Contained</small>
            </span>
          </div>
        </div>
      </section>

      <section className="panel passport-evidence-panel">
        <div className="panel-header">
          <div>
            <h2>Signed proof records</h2>
            <p>
              Cryptographic proof artifacts created from your evidence, verified against the
              authoritative key registry.
            </p>
          </div>
          <span className="record-count">
            {loading ? "LOADING" : `${proofs ? proofs.length : 0} RECORDS`}
          </span>
        </div>
        <div className="table-scroll" role="region" aria-label="Signed proof records" tabIndex={0}>
          <table className="evidence-table">
            <thead>
              <tr>
                <th>PROOF ID</th>
                <th>STATUS</th>
                <th>SIGNING KEY</th>
                <th>EVIDENCES</th>
                <th>CREATED</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td className="api-table-state" colSpan={5}>
                    <Icon name="clock" size={15} /> Loading proof records…
                  </td>
                </tr>
              )}
              {!loading && proofs && proofs.length === 0 && (
                <tr>
                  <td className="api-table-state api-table-empty" colSpan={5}>
                    <Icon name="file" size={15} /> No proof records yet.
                  </td>
                </tr>
              )}
              {!loading &&
                proofs &&
                proofs.map((proof) => (
                  <tr key={proof.id}>
                    <td>
                      <div className="table-title">{proof.id}</div>
                      <span className="table-muted">{proof.proofArtifactDigest.slice(0, 24)}…</span>
                    </td>
                    <td>
                      <StatusBadge status={proof.status} />
                    </td>
                    <td>
                      <code className="evidence-reference">{proof.keyId}</code>
                    </td>
                    <td>
                      <span>{proof.evidenceIds.length}</span>
                    </td>
                    <td>
                      <span>{new Date(proof.createdAt).toLocaleDateString()}</span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="passport-lower-grid">
        <article className="panel passport-skills-panel">
          <div className="panel-header">
            <div>
              <h2>Evidence-backed skills</h2>
              <p>Synthetic demo indicators; proof API returns signed artifacts only.</p>
            </div>
          </div>
          <div className="passport-skill-grid">
            {demoSkills.map((skill) => (
              <div className="passport-skill" key={skill.name}>
                <div className="passport-skill-icon">
                  <Icon name="check" size={15} />
                </div>
                <div>
                  <strong>{skill.name}</strong>
                  <span>
                    {skill.evidenceCount} linked records · {skill.category}
                  </span>
                </div>
                <span className="skill-strength">
                  {skill.strength}
                  <small>/100</small>
                </span>
              </div>
            ))}
          </div>
        </article>

        <article className="panel validation-results-panel">
          <div className="panel-header">
            <div>
              <h2>Evidence containment</h2>
              <p>Security containment status for raw evidence endpoints</p>
            </div>
            <span className="panel-icon">
              <Icon name="lock" size={18} />
            </span>
          </div>
          <div className="validation-unavailable">
            <span className="api-status-unknown">HTTP 503 SERVICE_UNAVAILABLE</span>
            <p>
              Direct reads on <code>/api/evidence</code> remain intentionally disabled. Validation
              labels and skill signals are not inferred from proof artifacts.
            </p>
          </div>
        </article>
      </section>

      <div className="page-footnote">
        <Icon name="lock" size={14} /> Proof records loaded from the backend API. Validation labels
        and skill signals are not included in the evidence API response and remain unavailable
        during containment.
      </div>
    </div>
  );
}
