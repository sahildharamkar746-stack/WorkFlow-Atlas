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
  proofArtifactDigest: string;
};

type DisclosureRecord = {
  id: string;
  candidateId: string;
  granteeId: string;
  evidenceIds: string[];
  status: "active" | "revoked";
  createdAt: string;
  expiresAt?: string;
  revokedAt?: string;
};

export function CandidateOverview() {
  const { token, actor } = useAuth();
  const [proofs, setProofs] = useState<ProofRecord[] | null>(null);
  const [disclosures, setDisclosures] = useState<DisclosureRecord[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !actor || actor.role !== "candidate") return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      callApi("/api/proofs", { method: "GET", token }).then((res) => {
        if (cancelled) return;
        if (res.ok && res.body && typeof res.body === "object" && "data" in res.body) {
          setProofs((res.body as { data: ProofRecord[] }).data);
        } else {
          setProofs([]);
        }
      }),
      callApi("/api/disclosures", { method: "GET", token }).then((res) => {
        if (cancelled) return;
        if (res.ok && res.body && typeof res.body === "object" && "data" in res.body) {
          setDisclosures((res.body as { data: DisclosureRecord[] }).data);
        } else {
          setDisclosures([]);
        }
      }),
    ]).finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [token, actor]);

  const activeProofs = proofs?.filter((p) => p.status === "active").length ?? 0;
  const totalProofs = proofs?.length ?? 0;
  const activeDisclosures = disclosures?.filter((d) => d.status === "active").length ?? 0;
  const totalDisclosures = disclosures?.length ?? 0;

  return (
    <div className="candidate-dashboard">
      {error && <div className="banner banner-err">{error}</div>}

      <div className="demo-banner">
        <span className="demo-banner-icon">
          <Icon name="shield" size={16} />
        </span>
        <span>
          <strong>Authenticated candidate session</strong> — proofs and disclosures load from
          backend APIs. Direct evidence reads remain contained (HTTP 503).
        </span>
        <span className="banner-spacer" />
      </div>

      <header className="candidate-dashboard__header">
        <div>
          <div className="candidate-dashboard__eyebrow">CANDIDATE WORKSPACE</div>
          <h1>Welcome back, {actor ? actor.userId.slice(0, 8) : "Candidate"}</h1>
          <p>Validate evidence metadata, create Ed25519 proofs, and control employer disclosures.</p>
        </div>
        <div className="candidate-dashboard__actions">
          <Link className="button button-primary" href="/candidate/passport">
            <Icon name="file" size={17} /> Open evidence passport
          </Link>
          <Link className="candidate-dashboard__secondary-action" href="/candidate/disclosure">
            <Icon name="share" size={16} /> Manage sharing
          </Link>
        </div>
      </header>

      <section className="candidate-dashboard__profile" aria-labelledby="candidate-profile-heading">
        <div className="candidate-dashboard__identity">
          <div className="candidate-dashboard__avatar" aria-hidden="true">
            {actor ? actor.role.slice(0, 1).toUpperCase() : "C"}
          </div>
          <div className="candidate-dashboard__identity-copy">
            <div className="candidate-dashboard__name-line">
              <h2 id="candidate-profile-heading">
                {actor ? `Candidate ${actor.userId.slice(0, 8)}…` : "Candidate Session"}
              </h2>
              <span className="candidate-dashboard__synthetic-tag">Server-verified role</span>
            </div>
            <p>{actor ? `Role: ${actor.role}` : "Authenticated session"}</p>
            <span className="candidate-dashboard__organization">
              {actor ? `User ID: ${actor.userId}` : "Sign in to load session details"}
            </span>
          </div>
        </div>
        <div className="candidate-dashboard__profile-meta">
          <div>
            <span>Evidence API</span>
            <strong>HTTP 503 Contained</strong>
          </div>
          <div className="candidate-dashboard__verification-state">
            <span>Signed proof records</span>
            <strong>
              <i /> {loading ? "Loading…" : `${activeProofs} active`}
            </strong>
          </div>
        </div>
      </section>

      <section className="candidate-dashboard__summary" aria-labelledby="candidate-summary-heading">
        <div className="candidate-dashboard__section-heading">
          <div>
            <h2 id="candidate-summary-heading">Evidence &amp; proof overview</h2>
            <p>Counts reflect live backend proof and disclosure records for your account.</p>
          </div>
          <Link href="/candidate/passport" className="candidate-dashboard__quiet-link">
            View passport <Icon name="arrow" size={14} />
          </Link>
        </div>

        <div className="candidate-dashboard__metrics">
          <article className="candidate-dashboard__metric">
            <div className="candidate-dashboard__metric-top">
              <span>Active proofs</span>
              <span className="candidate-dashboard__metric-icon candidate-dashboard__metric-icon--blue">
                <Icon name="shield" size={17} />
              </span>
            </div>
            <strong className="candidate-dashboard__metric-value">{loading ? "—" : activeProofs}</strong>
            <span className="candidate-dashboard__metric-caption">
              {loading ? "Loading proofs…" : `${totalProofs} total proof records`}
            </span>
          </article>

          <article className="candidate-dashboard__metric">
            <div className="candidate-dashboard__metric-top">
              <span>Active disclosures</span>
              <span className="candidate-dashboard__metric-icon candidate-dashboard__metric-icon--green">
                <Icon name="share" size={17} />
              </span>
            </div>
            <strong className="candidate-dashboard__metric-value">{loading ? "—" : activeDisclosures}</strong>
            <span className="candidate-dashboard__metric-caption">
              {loading ? "Loading disclosures…" : `${totalDisclosures} total disclosures`}
            </span>
          </article>

          <article className="candidate-dashboard__metric">
            <div className="candidate-dashboard__metric-top">
              <span>Evidence reads</span>
              <span className="candidate-dashboard__metric-icon candidate-dashboard__metric-icon--violet">
                <Icon name="file" size={17} />
              </span>
            </div>
            <strong className="candidate-dashboard__metric-value">—</strong>
            <span className="candidate-dashboard__metric-caption">Contained (HTTP 503)</span>
          </article>

          <article className="candidate-dashboard__metric">
            <div className="candidate-dashboard__metric-top">
              <span>Validation</span>
              <span className="candidate-dashboard__metric-icon candidate-dashboard__metric-icon--amber">
                <Icon name="alert" size={17} />
              </span>
            </div>
            <strong className="candidate-dashboard__metric-value">—</strong>
            <span className="candidate-dashboard__metric-caption">Via /api/v1/evidence/validate</span>
          </article>
        </div>
      </section>

      <div className="candidate-dashboard__content">
        <section className="candidate-dashboard__panel" aria-labelledby="candidate-activity-heading">
          <div className="candidate-dashboard__section-heading candidate-dashboard__activity-heading">
            <div>
              <h2 id="candidate-activity-heading">Proof records</h2>
              <p>Cryptographically signed proofs created from your validated evidence.</p>
            </div>
            {proofs && proofs.length > 0 && (
              <span className="candidate-dashboard__count-label">
                {proofs.length} record{proofs.length === 1 ? "" : "s"}
              </span>
            )}
          </div>

          <div className="candidate-dashboard__activity-list" aria-live="polite">
            {loading && (
              <div className="candidate-dashboard__state">
                <Icon name="clock" size={17} /> Loading proof records…
              </div>
            )}
            {!loading && proofs && proofs.length === 0 && (
              <div className="candidate-dashboard__state candidate-dashboard__state--empty">
                <Icon name="file" size={17} />
                <span>
                  <strong>No proof records yet</strong>
                  <small>Create one using Workspace API tools below.</small>
                </span>
              </div>
            )}
            {!loading &&
              proofs &&
              proofs.map((proof) => (
                <article className="candidate-dashboard__activity-item" key={proof.id}>
                  <span
                    className={`candidate-dashboard__activity-icon candidate-dashboard__activity-icon--${proof.status}`}
                    aria-hidden="true"
                  >
                    <Icon name={proof.status === "active" ? "check" : "file"} size={16} />
                  </span>
                  <div className="candidate-dashboard__activity-copy">
                    <div className="candidate-dashboard__activity-title">
                      <h3>Proof {proof.id}</h3>
                      <StatusBadge status={proof.status} />
                    </div>
                    <p>Signing key: {proof.keyId}</p>
                    <div className="candidate-dashboard__activity-meta">
                      <span>{new Date(proof.createdAt).toLocaleDateString()}</span>
                      <span>{proof.evidenceIds.length} evidence record(s)</span>
                    </div>
                  </div>
                </article>
              ))}
          </div>

          <Link href="/candidate/passport" className="candidate-dashboard__list-link">
            Open evidence passport <Icon name="arrow" size={14} />
          </Link>
        </section>

        <aside className="candidate-dashboard__sidebar" aria-label="Disclosures and workspace posture">
          <section className="candidate-dashboard__panel" aria-labelledby="candidate-disclosures-heading">
            <div className="candidate-dashboard__section-heading">
              <div>
                <h2 id="candidate-disclosures-heading">Active disclosures</h2>
                <p>Employer-scoped evidence sharing.</p>
              </div>
              <span className="panel-icon">
                <Icon name="briefcase" size={17} />
              </span>
            </div>

            <div className="candidate-dashboard__activity-list">
              {loading && (
                <div className="candidate-dashboard__state">
                  <Icon name="clock" size={15} /> Loading disclosures…
                </div>
              )}
              {!loading && disclosures && disclosures.length === 0 && (
                <div className="candidate-dashboard__state candidate-dashboard__state--empty">
                  <Icon name="share" size={15} />
                  <span>
                    <strong>No disclosures yet</strong>
                    <small>Create an employer disclosure from the sharing tab.</small>
                  </span>
                </div>
              )}
              {!loading &&
                disclosures &&
                disclosures.map((d) => (
                  <div className="candidate-dashboard__skill" key={d.id}>
                    <div className="candidate-dashboard__skill-line">
                      <strong>Disclosure {d.id.slice(0, 8)}…</strong>
                      <StatusBadge status={d.status} />
                    </div>
                    <div className="candidate-dashboard__skill-meta">
                      <span>Grantee {d.granteeId.slice(0, 8)}…</span>
                      <span>{d.evidenceIds.length} evidence(s)</span>
                    </div>
                  </div>
                ))}
            </div>
            <Link href="/candidate/disclosure" className="candidate-dashboard__list-link">
              Manage disclosures <Icon name="arrow" size={14} />
            </Link>
          </section>

          <section className="candidate-dashboard__panel candidate-dashboard__skills" aria-labelledby="candidate-skills-heading">
            <div className="candidate-dashboard__section-heading">
              <div>
                <h2 id="candidate-skills-heading">Skills preview</h2>
                <p>Synthetic demo indicators (not from evidence API).</p>
              </div>
            </div>
            <div className="candidate-dashboard__skill-list">
              {demoSkills.slice(0, 3).map((skill) => (
                <div className="candidate-dashboard__skill" key={skill.name}>
                  <div className="candidate-dashboard__skill-line">
                    <strong>{skill.name}</strong>
                    <span>
                      {skill.strength}
                      <small>/100</small>
                    </span>
                  </div>
                  <div className="candidate-dashboard__skill-track" role="img" aria-label={`${skill.strength} out of 100 synthetic demo signal`}>
                    <span style={{ width: `${skill.strength}%` }} />
                  </div>
                  <div className="candidate-dashboard__skill-meta">
                    <span>{skill.category}</span>
                    <span>Synthetic demo</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="candidate-dashboard__signal" aria-labelledby="candidate-signal-heading">
            <div className="candidate-dashboard__signal-heading">
              <span className="candidate-dashboard__signal-icon">
                <Icon name="lock" size={17} />
              </span>
              <div>
                <span>Security Containment</span>
                <h2 id="candidate-signal-heading">Evidence API disabled</h2>
              </div>
            </div>
            <p>
              Direct evidence record reads and writes via <code>/api/evidence</code> return HTTP 503
              pending security containment.
            </p>
            <div className="candidate-dashboard__signal-footer">
              <span>Phase 10 containment active</span>
              <Link href="/candidate/passport">
                Check status <Icon name="arrow" size={13} />
              </Link>
            </div>
          </section>
        </aside>
      </div>

      <p className="candidate-dashboard__privacy-note">
        <Icon name="lock" size={15} /> Proof and disclosure data loaded from backend APIs. Evidence
        record reads remain contained (HTTP 503) during security enforcement.
      </p>
    </div>
  );
}
