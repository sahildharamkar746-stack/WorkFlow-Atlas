"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { Icon } from "@/components/dashboard/icons";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { useAuth } from "@/lib/auth/client-auth";
import { callApi, UUID_REGEX } from "@/components/client-api";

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

export function EmployerOverview() {
  const { token, actor } = useAuth();
  const [proofs, setProofs] = useState<ProofRecord[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disclosureId, setDisclosureId] = useState("");

  useEffect(() => {
    if (!token || !actor || actor.role !== "employer") return;
    const trimmed = disclosureId.trim();
    if (!trimmed) {
      setProofs([]);
      setError(null);
      return;
    }
    if (!UUID_REGEX.test(trimmed)) {
      setProofs([]);
      setError("Enter a valid disclosure UUID.");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    const qs = `?disclosureId=${encodeURIComponent(trimmed)}`;
    callApi(`/api/proofs${qs}`, { method: "GET", token })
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
  }, [token, actor, disclosureId]);

  const activeProofs = proofs?.filter((p) => p.status === "active").length ?? 0;
  const totalProofs = proofs?.length ?? 0;

  return (
    <div className="page-stack employer-dashboard">
      {error && <div className="banner banner-err">{error}</div>}

      <div className="demo-banner">
        <span className="demo-banner-icon">
          <Icon name="lock" size={16} />
        </span>
        <span>
          <strong>Disclosure-gated employer workspace</strong> — proof retrieval requires an active,
          unexpired disclosure granted to your employer account.
        </span>
        <span className="banner-spacer" />
      </div>

      <section className="welcome-row">
        <div>
          <div className="eyebrow">EMPLOYER / SHARED PASSPORT</div>
          <h1>Employer workspace</h1>
          <p className="page-intro">
            Retrieve disclosed proofs and verify Ed25519 signatures against the authoritative key
            registry.
          </p>
        </div>
        <Link href="/employer/verify" className="button button-primary">
          <Icon name="shield" size={16} /> Open proof verification
        </Link>
      </section>

      <section className="employer-profile panel">
        <div className="passport-person">
          <div className="avatar avatar-large">
            {actor ? actor.role.slice(0, 1).toUpperCase() : "E"}
          </div>
          <div>
            <div className="profile-name-row">
              <h2>{actor ? `Employer ${actor.userId.slice(0, 8)}…` : "Employer Session"}</h2>
              <span className="synthetic-tag">SERVER-VERIFIED ROLE</span>
            </div>
            <p>{actor ? `Role: ${actor.role}` : "Employer-scoped proof reviewer"}</p>
            <div className="profile-meta">
              <span>
                <Icon name="share" size={14} /> Active disclosure UUID required for proof queries
              </span>
              <span>
                <Icon name="lock" size={14} /> Grantee-scoped access enforced by backend
              </span>
            </div>
          </div>
        </div>
        <span className="employer-disclosure-state">
          <span /> Disclosure-gated
        </span>
      </section>

      <section className="metric-grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }} aria-label="Employer summary">
        <article className="metric-card">
          <div className="metric-top">
            <span className="metric-label">Accessible proofs</span>
            <span className="metric-icon metric-icon-blue">
              <Icon name="shield" size={18} />
            </span>
          </div>
          <div className="metric-value">{loading ? "—" : activeProofs}</div>
          <div className="metric-foot">
            <span className="metric-foot-neutral">{loading ? "Loading…" : `${totalProofs} total`}</span>
          </div>
        </article>
        <article className="metric-card">
          <div className="metric-top">
            <span className="metric-label">Disclosure filter</span>
            <span className="metric-icon metric-icon-green">
              <Icon name="share" size={18} />
            </span>
          </div>
          <div className="metric-value">
            {disclosureId ? disclosureId.slice(0, 8) : "—"}
          </div>
          <div className="metric-foot">
            <span className="metric-foot-neutral">Optional disclosure UUID</span>
          </div>
        </article>
        <article className="metric-card">
          <div className="metric-top">
            <span className="metric-label">Access model</span>
            <span className="metric-icon metric-icon-violet">
              <Icon name="lock" size={18} />
            </span>
          </div>
          <div className="metric-value metric-value-status">Disclosure-gated</div>
          <div className="metric-foot">
            <span className="metric-foot-neutral">Employer-scoped access only</span>
          </div>
        </article>
      </section>

      <section className="content-grid employer-content-grid">
        <article className="panel employer-activity-panel">
          <div className="panel-header">
            <div>
              <h2>Accessible proofs</h2>
              <p>Proofs disclosed to you through active, unexpired disclosures.</p>
            </div>
            <span className="record-count">{proofs ? proofs.length : 0} PROOFS</span>
          </div>
          <div className="table-scroll" role="region" aria-label="Accessible proofs table" tabIndex={0}>
            <table className="evidence-table employer-evidence-table">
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
                      <Icon name="clock" size={15} /> Loading proofs…
                    </td>
                  </tr>
                )}
                {!loading && proofs && proofs.length === 0 && (
                  <tr>
                    <td className="api-table-state api-table-empty" colSpan={5}>
                      <Icon name="file" size={15} /> No accessible proofs found.
                    </td>
                  </tr>
                )}
                {!loading &&
                  proofs &&
                  proofs.map((proof) => (
                    <tr key={proof.id}>
                      <td>
                        <div className="table-title">{proof.id}</div>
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
          <div className="employer-panel-footer">
            <span>
              <Icon name="lock" size={14} /> Access follows active, unexpired, employer-scoped
              disclosures.
            </span>
            <Link href="/employer/verify">
              View proof details <Icon name="arrow" size={13} />
            </Link>
          </div>
        </article>

        <div className="right-stack">
          <article className="panel employer-proof-card">
            <div className="employer-proof-icon">
              <Icon name="shield" size={19} />
            </div>
            <div className="employer-proof-copy">
              <span className="micro-label">CRYPTOGRAPHIC VERIFICATION</span>
              <h2>Verify disclosed proof</h2>
              <p>
                Verify stored proofs or standalone Ed25519 payloads and look up public signing keys.
              </p>
            </div>
            <Link className="button button-outline" href="/employer/verify">
              Verify <Icon name="arrow" size={14} />
            </Link>
          </article>

          <article className="sentinel-card employer-sentinel-card">
            <div className="sentinel-heading">
              <span className="sentinel-symbol">
                <Icon name="lock" size={17} />
              </span>
              <div>
                <span className="sentinel-overline">DISCLOSURE FILTER</span>
                <h2>Supply a disclosure UUID</h2>
              </div>
            </div>
            <p>
              Enter an active disclosure UUID below or in Workspace API tools to retrieve proofs
              shared with your employer account.
            </p>
            <div className="field">
              <label htmlFor="employer-quick-disc">Disclosure UUID filter</label>
              <input
                id="employer-quick-disc"
                placeholder="Paste authorized disclosure UUID"
                value={disclosureId}
                onChange={(e) => setDisclosureId(e.target.value)}
              />
            </div>
          </article>
        </div>
      </section>

      <div className="page-footnote">
        <Icon name="lock" size={14} /> Proof data loaded from backend APIs. Access is gated by
        active, unexpired disclosures where you are the grantee.
      </div>
    </div>
  );
}
