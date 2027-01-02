"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/dashboard/icons";
import type {
  DemoActor,
  DemoAuditEvent,
  DemoCandidate,
  DemoDisclosure,
  DemoEmployer,
  DemoEvidence,
  DemoProofRecord,
  DemoRole,
  DemoVerificationReport,
} from "@/demo/demo-types";

type PublicKeyInfo = {
  keyId: string;
  algorithm: "Ed25519";
  format: "spki-pem";
  publicKeySpkiPem: string;
};

type EmployerCandidateSummary = {
  candidateId: string;
  name: string | null;
  title: string;
  organization: string | null;
  disclosureIds: string[];
  disclosedEvidenceCount: number;
  activeProofCount: number;
};

type SessionPayload = {
  authenticated: boolean;
  actor: DemoActor | null;
  publicKey: PublicKeyInfo;
  availableRoles: {
    candidates: Array<{ id: string; email: string; name: string; title: string; organization: string }>;
    employers: Array<{ id: string; email: string; name: string; organization: string }>;
  };
};

type CandidateSnapshot = {
  actor: DemoActor;
  profile: DemoCandidate;
  evidence: DemoEvidence[];
  proofs: DemoProofRecord[];
  disclosures: DemoDisclosure[];
  employers: DemoEmployer[];
  publicKey: PublicKeyInfo;
};

type EmployerSnapshot = {
  actor: DemoActor;
  profile: DemoEmployer;
  candidates: EmployerCandidateSummary[];
  disclosures: DemoDisclosure[];
  evidence: DemoEvidence[];
  proofs: DemoProofRecord[];
  publicKey: PublicKeyInfo;
};

type ReviewerSnapshot = {
  actor: DemoActor;
  evidence: DemoEvidence[];
  proofs: DemoProofRecord[];
  candidates: DemoCandidate[];
  audit: DemoAuditEvent[];
  publicKey: PublicKeyInfo;
};

function statusBadgeClass(status: string): string {
  if (status === "validated" || status === "active" || status === "verified") {
    return "badge badge-ok";
  }
  if (status === "needs_review" || status === "superseded") {
    return "badge badge-warn";
  }
  return "badge badge-err";
}

function shortId(id: string): string {
  return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}

export function DemoWorkspace() {
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [candidateData, setCandidateData] = useState<CandidateSnapshot | null>(null);
  const [employerData, setEmployerData] = useState<EmployerSnapshot | null>(null);
  const [reviewerData, setReviewerData] = useState<ReviewerSnapshot | null>(null);
  const [verificationReport, setVerificationReport] = useState<DemoVerificationReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Candidate submission form
  const [evTitle, setEvTitle] = useState("Verified API Latency Optimization");
  const [evType, setEvType] = useState<"task_completed" | "workflow_built" | "bug_resolved" | "artifact_produced">("workflow_built");
  const [evPersona, setEvPersona] = useState<"genuine" | "padded" | "scripted">("genuine");
  const [evDuration, setEvDuration] = useState("75");
  const [evRef, setEvRef] = useState("https://example.invalid/demo/latency-opt-pr-204");
  const [evDesc, setEvDesc] = useState("Reduced p95 proof verification latency with deterministic canonicalization caching.");
  const [selectedProofEvIds, setSelectedProofEvIds] = useState<string[]>([]);

  // Candidate disclosure form
  const [discEmployerId, setDiscEmployerId] = useState("22222222-2222-4222-8222-222222222201");
  const [discIncludeName, setDiscIncludeName] = useState(true);
  const [discIncludeOrg, setDiscIncludeOrg] = useState(true);

  const loadRoleSnapshot = useCallback(async (role: DemoRole) => {
    const res = await fetch(`/api/demo/${role}`, { cache: "no-store" });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(body?.error?.message || `Failed to load ${role} demo workspace.`);
    }
    if (role === "candidate") {
      setCandidateData(body as CandidateSnapshot);
      setEmployerData(null);
      setReviewerData(null);
      const firstEv = (body as CandidateSnapshot).evidence[0]?.id;
      setSelectedProofEvIds((prev) => (prev.length > 0 ? prev : firstEv ? [firstEv] : []));
    } else if (role === "employer") {
      setEmployerData(body as EmployerSnapshot);
      setCandidateData(null);
      setReviewerData(null);
    } else {
      setReviewerData(body as ReviewerSnapshot);
      setCandidateData(null);
      setEmployerData(null);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/demo/session", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message || "Demo environment unavailable.");
      }
      setSession(data as SessionPayload);
      if (data.actor?.role) {
        await loadRoleSnapshot(data.actor.role as DemoRole);
      } else {
        setCandidateData(null);
        setEmployerData(null);
        setReviewerData(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to initialize demo session.");
    } finally {
      setLoading(false);
    }
  }, [loadRoleSnapshot]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  async function handleSignIn(role: DemoRole, email?: string) {
    setBusy(`signin-${role}-${email ?? "default"}`);
    setError(null);
    setNotice(null);
    setVerificationReport(null);
    try {
      const res = await fetch("/api/demo/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, email }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message || "Demo sign-in failed.");
      await refreshSession();
      setNotice(`Signed in to isolated DEMO DATA as ${body.actor.displayName} (${role}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Demo sign-in failed.");
    } finally {
      setBusy(null);
    }
  }

  async function handleSignOut() {
    setBusy("signout");
    setError(null);
    setNotice(null);
    setVerificationReport(null);
    try {
      await fetch("/api/demo/session", { method: "DELETE" });
      await refreshSession();
    } finally {
      setBusy(null);
    }
  }

  async function handleSubmitEvidence(e: React.FormEvent) {
    e.preventDefault();
    setBusy("submit-evidence");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/demo/candidate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "submit_evidence",
          title: evTitle,
          eventType: evType,
          persona: evPersona,
          durationMinutes: Number(evDuration),
          source: "synthetic",
          evidenceReference: evRef,
          description: evDesc,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message || "Evidence submission failed.");
      await loadRoleSnapshot("candidate");
      setSelectedProofEvIds([body.evidence.id]);
      setNotice(`Submitted synthetic evidence "${body.evidence.title}" (${body.evidence.validationStatus}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Evidence submission failed.");
    } finally {
      setBusy(null);
    }
  }

  async function handleCreateProof() {
    if (selectedProofEvIds.length === 0) {
      setError("Select at least one evidence record to sign.");
      return;
    }
    setBusy("create-proof");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/demo/candidate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_proof", evidenceIds: selectedProofEvIds }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message || "Proof generation failed.");
      await loadRoleSnapshot("candidate");
      setNotice(`Generated genuine Ed25519 proof ${shortId(body.proof.id)} with key ${body.proof.keyId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Proof generation failed.");
    } finally {
      setBusy(null);
    }
  }

  async function handleCreateDisclosure() {
    if (selectedProofEvIds.length === 0) {
      setError("Select at least one evidence record to disclose.");
      return;
    }
    setBusy("create-disclosure");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/demo/candidate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_disclosure",
          granteeId: discEmployerId,
          evidenceIds: selectedProofEvIds,
          includeCandidateName: discIncludeName,
          includeOrganization: discIncludeOrg,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message || "Disclosure creation failed.");
      await loadRoleSnapshot("candidate");
      setNotice(`Created active disclosure ${shortId(body.disclosure.id)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Disclosure creation failed.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRevokeDisclosure(disclosureId: string) {
    setBusy(`revoke-${disclosureId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/demo/candidate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke_disclosure", disclosureId }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message || "Revocation failed.");
      await loadRoleSnapshot("candidate");
      setNotice(`Revoked disclosure ${shortId(disclosureId)}. Employers can no longer access those records.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Revocation failed.");
    } finally {
      setBusy(null);
    }
  }

  async function handleVerify(
    role: DemoRole,
    proofId: string,
    simulateTamper?: "payload" | "signature",
  ) {
    setBusy(`verify-${proofId}-${simulateTamper ?? "clean"}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/demo/${role}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          role === "candidate"
            ? { action: "verify_proof", proofId, simulateTamper }
            : { proofId, simulateTamper },
        ),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message || "Verification failed.");
      setVerificationReport(body.verification as DemoVerificationReport);
      if (role === "reviewer" && body.audit) {
        setReviewerData((prev) => (prev ? { ...prev, audit: body.audit } : prev));
      }
      setNotice(
        body.verification.verified
          ? `Ed25519 signature verified for proof ${shortId(proofId)}.`
          : `Verification rejected (${body.verification.errorCode ?? body.verification.cryptographicValidity}) as expected.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setBusy(null);
    }
  }

  function toggleEvidenceSelection(id: string) {
    setSelectedProofEvIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  const activeActor = session?.actor ?? null;

  return (
    <div className="page-stack">
      <div className="demo-banner" role="status">
        <span className="demo-banner-icon">
          <Icon name="shield" size={16} />
        </span>
        <span>
          <strong>DEMO DATA — Isolated In-Memory Environment</strong> · All profiles, evidence, and
          disclosures are fictional. Proof signing uses a genuine server-side Ed25519 runtime key
          ({session?.publicKey?.keyId ?? "initializing…"}). Private key is never sent to the
          browser. Production &amp; staging are untouched; <code>/api/evidence</code> remains HTTP 503.
        </span>
        <span className="banner-spacer" />
        <span className="badge badge-warn">DEMO DATA</span>
      </div>

      {error && (
        <div className="banner banner-err" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="banner banner-ok" role="status">
          {notice}
        </div>
      )}

      <section className="welcome-row">
        <div>
          <div className="eyebrow">WORKFLOW-ATLAS / ISOLATED ED25519 DEMO</div>
          <h1>
            {activeActor
              ? `${activeActor.displayName} — ${activeActor.role.charAt(0).toUpperCase() + activeActor.role.slice(1)} Demo`
              : "Interactive WorkFlow-Atlas Demo"}
          </h1>
          <p className="page-intro">
            Explore the Candidate, Employer, and Reviewer journeys with genuine RFC 8785 +
            Ed25519 proof signing and independent verification.
          </p>
        </div>
        <div className="btn-row">
          {activeActor ? (
            <button type="button" className="btn btn-danger" onClick={() => void handleSignOut()} disabled={busy !== null}>
              <Icon name="logout" size={15} /> Switch / Sign Out
            </button>
          ) : (
            <Link href="/login" className="button button-outline">
              <Icon name="login" size={15} /> Standard Auth Login
            </Link>
          )}
        </div>
      </section>

      {loading && (
        <section className="panel">
          <p className="muted-small">Loading isolated demo environment and runtime Ed25519 key…</p>
        </section>
      )}

      {!loading && !activeActor && session && (
        <section className="grid-3" aria-label="Demo role selector">
          <article className="panel stack-sm">
            <span className="micro-label">CANDIDATE</span>
            <h2>Candidate Journey</h2>
            <p className="table-description">
              Submit synthetic evidence, generate genuine Ed25519 proofs, verify signatures, and
              manage employer disclosures.
            </p>
            <div className="stack-sm">
              {session.availableRoles.candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={c.email.includes(".a@") ? "btn btn-primary" : "btn"}
                  disabled={busy !== null}
                  onClick={() => void handleSignIn("candidate", c.email)}
                >
                  <Icon name="user" size={15} /> Sign in as {c.name}
                </button>
              ))}
            </div>
          </article>

          <article className="panel stack-sm">
            <span className="micro-label">EMPLOYER</span>
            <h2>Employer Journey</h2>
            <p className="table-description">
              Discover candidates with active disclosures, view explicitly shared evidence only,
              and verify Ed25519 signatures.
            </p>
            <div className="stack-sm">
              {session.availableRoles.employers.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  className={e.email.includes(".a@") ? "btn btn-primary" : "btn"}
                  disabled={busy !== null}
                  onClick={() => void handleSignIn("employer", e.email)}
                >
                  <Icon name="briefcase" size={15} /> Sign in as {e.name}
                </button>
              ))}
            </div>
          </article>

          <article className="panel stack-sm">
            <span className="micro-label">REVIEWER</span>
            <h2>Reviewer Journey</h2>
            <p className="table-description">
              Inspect all synthetic evidence, view validation flags, verify proofs independently,
              test tamper rejection, and audit events.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy !== null}
              onClick={() => void handleSignIn("reviewer")}
            >
              <Icon name="users" size={15} /> Sign in as Jordan Patel
            </button>
          </article>
        </section>
      )}

      {!loading && activeActor && candidateData && (
        <div className="page-stack candidate-dashboard">
          <section className="passport-profile panel">
            <div className="passport-person">
              <div className="avatar avatar-large">
                {candidateData.profile.name.slice(0, 1)}
              </div>
              <div>
                <div className="profile-name-row">
                  <h2>{candidateData.profile.name}</h2>
                  <span className="synthetic-tag">DEMO DATA</span>
                </div>
                <p>{candidateData.profile.title} · {candidateData.profile.organization}</p>
                <div className="profile-meta">
                  <span>{candidateData.profile.bio}</span>
                </div>
              </div>
            </div>
            <div className="passport-profile-side">
              <span className="micro-label">DEMO ED25519 KEY</span>
              <strong>{candidateData.publicKey.keyId}</strong>
              <span className="muted-small">Server-side signing only</span>
            </div>
          </section>

          <section className="metric-grid" aria-label="Candidate demo summary">
            <article className="metric-card">
              <div className="metric-top"><span className="metric-label">My evidence</span><span className="metric-icon metric-icon-blue"><Icon name="file" size={18} /></span></div>
              <div className="metric-value">{candidateData.evidence.length}</div>
              <div className="metric-foot"><span className="metric-foot-neutral">DEMO DATA records</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span className="metric-label">Ed25519 proofs</span><span className="metric-icon metric-icon-green"><Icon name="shield" size={18} /></span></div>
              <div className="metric-value">{candidateData.proofs.length}</div>
              <div className="metric-foot"><span className="metric-foot-neutral">Genuine runtime signatures</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span className="metric-label">Active disclosures</span><span className="metric-icon metric-icon-violet"><Icon name="share" size={18} /></span></div>
              <div className="metric-value">{candidateData.disclosures.filter((d) => d.status === "active").length}</div>
              <div className="metric-foot"><span className="metric-foot-neutral">{candidateData.disclosures.length} total</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span className="metric-label">Selected to sign/share</span><span className="metric-icon metric-icon-amber"><Icon name="check" size={18} /></span></div>
              <div className="metric-value">{selectedProofEvIds.length}</div>
              <div className="metric-foot"><span className="metric-foot-neutral">Toggle rows below</span></div>
            </article>
          </section>

          <div className="content-grid">
            <article className="panel">
              <div className="panel-header">
                <div>
                  <h2>Evidence records &amp; proof generation</h2>
                  <p>Select evidence rows to sign a genuine Ed25519 proof or share via disclosure.</p>
                </div>
                <span className="record-count">{candidateData.evidence.length} RECORDS</span>
              </div>
              <div className="table-scroll">
                <table className="evidence-table">
                  <thead>
                    <tr>
                      <th>SELECT</th>
                      <th>EVIDENCE</th>
                      <th>VALIDATION</th>
                      <th>DURATION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {candidateData.evidence.map((ev) => (
                      <tr key={ev.id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Select ${ev.title}`}
                            checked={selectedProofEvIds.includes(ev.id)}
                            onChange={() => toggleEvidenceSelection(ev.id)}
                          />
                        </td>
                        <td>
                          <div className="table-title">{ev.title}</div>
                          <div className="table-description">{ev.description}</div>
                          <span className="table-muted">{ev.eventType} · {ev.evidenceReference}</span>
                        </td>
                        <td><span className={statusBadgeClass(ev.validationStatus)}>{ev.validationStatus}</span></td>
                        <td>{ev.durationMinutes} min</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="btn-row" style={{ marginTop: "1rem" }}>
                <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void handleCreateProof()}>
                  <Icon name="shield" size={15} /> {busy === "create-proof" ? "Signing…" : "Generate Ed25519 Proof"}
                </button>
              </div>
            </article>

            <article className="panel">
              <div className="panel-header panel-header-compact">
                <div>
                  <h2>Submit demo evidence</h2>
                  <p>Adds a synthetic record to the isolated in-memory store.</p>
                </div>
              </div>
              <form className="form-grid" onSubmit={handleSubmitEvidence}>
                <div className="field">
                  <label htmlFor="demo-ev-title">Title</label>
                  <input id="demo-ev-title" value={evTitle} onChange={(e) => setEvTitle(e.target.value)} required />
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="demo-ev-type">Type</label>
                    <select id="demo-ev-type" value={evType} onChange={(e) => setEvType(e.target.value as typeof evType)}>
                      <option value="task_completed">task_completed</option>
                      <option value="workflow_built">workflow_built</option>
                      <option value="bug_resolved">bug_resolved</option>
                      <option value="artifact_produced">artifact_produced</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="demo-ev-persona">Signal profile</label>
                    <select id="demo-ev-persona" value={evPersona} onChange={(e) => setEvPersona(e.target.value as typeof evPersona)}>
                      <option value="genuine">genuine</option>
                      <option value="padded">padded (flags review)</option>
                      <option value="scripted">scripted (flags suspicious)</option>
                    </select>
                  </div>
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="demo-ev-dur">Duration (min)</label>
                    <input id="demo-ev-dur" type="number" min={1} value={evDuration} onChange={(e) => setEvDuration(e.target.value)} required />
                  </div>
                  <div className="field">
                    <label htmlFor="demo-ev-ref">Reference</label>
                    <input id="demo-ev-ref" value={evRef} onChange={(e) => setEvRef(e.target.value)} required />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="demo-ev-desc">Description</label>
                  <textarea id="demo-ev-desc" rows={2} value={evDesc} onChange={(e) => setEvDesc(e.target.value)} required />
                </div>
                <button type="submit" className="btn btn-primary" disabled={busy !== null}>
                  {busy === "submit-evidence" ? "Submitting…" : "Submit Evidence (DEMO DATA)"}
                </button>
              </form>
            </article>
          </div>

          <div className="grid-2">
            <article className="panel">
              <div className="panel-header">
                <div>
                  <h2>Signed Ed25519 proofs</h2>
                  <p>Verify signatures independently against the demo public key.</p>
                </div>
                <span className="record-count">{candidateData.proofs.length} PROOFS</span>
              </div>
              <div className="stack-sm">
                {candidateData.proofs.length === 0 && <p className="muted-small">No proofs created yet.</p>}
                {candidateData.proofs.map((proof) => (
                  <div key={proof.id} className="list-item">
                    <div className="panel-header" style={{ marginBottom: 0 }}>
                      <strong>Proof {shortId(proof.id)}</strong>
                      <span className={statusBadgeClass(proof.status)}>{proof.status}</span>
                    </div>
                    <span className="table-muted">Key: {proof.keyId} · {proof.evidenceIds.length} record(s) · Ed25519</span>
                    <code className="evidence-reference">digest: {proof.evidenceDigest}</code>
                    <div className="btn-row">
                      <button type="button" className="btn" disabled={busy !== null} onClick={() => void handleVerify("candidate", proof.id)}>
                        Verify Signature
                      </button>
                      <button type="button" className="btn btn-danger" disabled={busy !== null} onClick={() => void handleVerify("candidate", proof.id, "payload")}>
                        Test Tamper Rejection
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </article>

            <article className="panel">
              <div className="panel-header">
                <div>
                  <h2>Selective disclosures</h2>
                  <p>Control which employers can view selected evidence.</p>
                </div>
              </div>
              <div className="form-grid" style={{ marginBottom: "1rem" }}>
                <div className="field">
                  <label htmlFor="demo-disc-emp">Grant to employer</label>
                  <select id="demo-disc-emp" value={discEmployerId} onChange={(e) => setDiscEmployerId(e.target.value)}>
                    {candidateData.employers.map((emp) => (
                      <option key={emp.id} value={emp.id}>{emp.name}</option>
                    ))}
                  </select>
                </div>
                <div className="btn-row">
                  <label><input type="checkbox" checked={discIncludeName} onChange={(e) => setDiscIncludeName(e.target.checked)} /> Include name</label>
                  <label><input type="checkbox" checked={discIncludeOrg} onChange={(e) => setDiscIncludeOrg(e.target.checked)} /> Include organization</label>
                </div>
                <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void handleCreateDisclosure()}>
                  <Icon name="share" size={15} /> Disclose Selected Evidence
                </button>
              </div>
              <div className="stack-sm">
                {candidateData.disclosures.map((d) => {
                  const emp = candidateData.employers.find((e) => e.id === d.granteeId);
                  return (
                    <div key={d.id} className="list-item">
                      <div className="panel-header" style={{ marginBottom: 0 }}>
                        <strong>{emp?.name ?? d.granteeId}</strong>
                        <span className={statusBadgeClass(d.status)}>{d.status}</span>
                      </div>
                      <span className="table-muted">{d.evidenceIds.length} evidence record(s) · Name: {d.includeCandidateName ? "shown" : "withheld"} · Org: {d.includeOrganization ? "shown" : "withheld"}</span>
                      {d.status === "active" && (
                        <div>
                          <button type="button" className="btn btn-danger" disabled={busy !== null} onClick={() => void handleRevokeDisclosure(d.id)}>
                            Revoke Disclosure
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </article>
          </div>
        </div>
      )}

      {!loading && activeActor && employerData && (
        <div className="page-stack employer-dashboard">
          <section className="employer-profile panel">
            <div className="passport-person">
              <div className="avatar avatar-large">E</div>
              <div>
                <div className="profile-name-row">
                  <h2>{employerData.profile.name}</h2>
                  <span className="synthetic-tag">DEMO DATA</span>
                </div>
                <p>Principal ID: {employerData.profile.principalId}</p>
                <div className="profile-meta">
                  <span>Only explicitly disclosed evidence is visible to this employer.</span>
                </div>
              </div>
            </div>
            <span className="employer-disclosure-state"><span /> Disclosure-gated</span>
          </section>

          <section className="metric-grid" aria-label="Employer demo summary">
            <article className="metric-card">
              <div className="metric-top"><span className="metric-label">Discovered candidates</span><span className="metric-icon metric-icon-blue"><Icon name="users" size={18} /></span></div>
              <div className="metric-value">{employerData.candidates.length}</div>
              <div className="metric-foot"><span className="metric-foot-neutral">Active disclosures only</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span className="metric-label">Disclosed evidence</span><span className="metric-icon metric-icon-green"><Icon name="file" size={18} /></span></div>
              <div className="metric-value">{employerData.evidence.length}</div>
              <div className="metric-foot"><span className="metric-foot-neutral">Undisclosed records hidden</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span className="metric-label">Verifiable proofs</span><span className="metric-icon metric-icon-violet"><Icon name="shield" size={18} /></span></div>
              <div className="metric-value">{employerData.proofs.length}</div>
              <div className="metric-foot"><span className="metric-foot-neutral">Ed25519 signed</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span className="metric-label">Disclosure records</span><span className="metric-icon metric-icon-amber"><Icon name="lock" size={18} /></span></div>
              <div className="metric-value">{employerData.disclosures.length}</div>
              <div className="metric-foot"><span className="metric-foot-neutral">{employerData.disclosures.filter((d) => d.status === "active").length} active</span></div>
            </article>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Candidate discovery</h2>
                <p>Candidates who have active disclosures granted to {employerData.profile.name}.</p>
              </div>
            </div>
            {employerData.candidates.length === 0 ? (
              <p className="muted-small">No active candidate disclosures exist for this employer.</p>
            ) : (
              <div className="grid-2">
                {employerData.candidates.map((c) => (
                  <div key={c.candidateId} className="list-item">
                    <strong>{c.name ?? `Candidate ${shortId(c.candidateId)} (name withheld)`}</strong>
                    <span className="table-muted">{c.title} · {c.organization ?? "Organization withheld"}</span>
                    <span className="table-muted">{c.disclosedEvidenceCount} disclosed record(s) · {c.activeProofCount} active proof(s)</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="grid-2">
            <article className="panel">
              <div className="panel-header">
                <div>
                  <h2>Disclosed evidence only</h2>
                  <p>Evidence outside active disclosures is excluded server-side.</p>
                </div>
                <span className="record-count">{employerData.evidence.length} VISIBLE</span>
              </div>
              <div className="stack-sm">
                {employerData.evidence.length === 0 && <p className="muted-small">No disclosed evidence available.</p>}
                {employerData.evidence.map((ev) => (
                  <div key={ev.id} className="list-item">
                    <div className="panel-header" style={{ marginBottom: 0 }}>
                      <strong>{ev.title}</strong>
                      <span className={statusBadgeClass(ev.validationStatus)}>{ev.validationStatus}</span>
                    </div>
                    <span className="table-description">{ev.description}</span>
                    <code className="evidence-reference">{ev.evidenceReference}</code>
                  </div>
                ))}
              </div>
            </article>

            <article className="panel">
              <div className="panel-header">
                <div>
                  <h2>Verify disclosed proofs</h2>
                  <p>Independently verify Ed25519 signatures using the demo public key.</p>
                </div>
              </div>
              <div className="stack-sm">
                {employerData.proofs.length === 0 && <p className="muted-small">No disclosed proofs available.</p>}
                {employerData.proofs.map((proof) => (
                  <div key={proof.id} className="list-item">
                    <div className="panel-header" style={{ marginBottom: 0 }}>
                      <strong>Proof {shortId(proof.id)}</strong>
                      <span className={statusBadgeClass(proof.status)}>{proof.status}</span>
                    </div>
                    <span className="table-muted">Key: {proof.keyId} · {proof.evidenceIds.length} record(s)</span>
                    <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void handleVerify("employer", proof.id)}>
                      <Icon name="shield" size={15} /> Verify Ed25519 Proof
                    </button>
                  </div>
                ))}
              </div>
            </article>
          </div>
        </div>
      )}

      {!loading && activeActor && reviewerData && (
        <div className="page-stack reviewer-dashboard">
          <section className="reviewer-intro-panel">
            <div className="reviewer-intro-icon">
              <Icon name="users" size={18} />
            </div>
            <div>
              <h2>Human judgment stays in the loop</h2>
              <p>
                Review all synthetic evidence, validation flags, cryptographic Ed25519 proof
                integrity, and audit history. No fake approve/reject persistence is fabricated.
              </p>
            </div>
          </section>

          <section className="metric-grid" aria-label="Reviewer demo summary">
            <article className="metric-card">
              <div className="metric-top"><span className="metric-label">Total evidence</span><span className="metric-icon metric-icon-blue"><Icon name="file" size={18} /></span></div>
              <div className="metric-value">{reviewerData.evidence.length}</div>
              <div className="metric-foot"><span className="metric-foot-neutral">All synthetic records</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span className="metric-label">Flagged for context</span><span className="metric-icon metric-icon-amber"><Icon name="alert" size={18} /></span></div>
              <div className="metric-value">{reviewerData.evidence.filter((e) => e.validationStatus !== "validated").length}</div>
              <div className="metric-foot"><span className="metric-foot-neutral">Validation signals</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span className="metric-label">Signed proofs</span><span className="metric-icon metric-icon-green"><Icon name="shield" size={18} /></span></div>
              <div className="metric-value">{reviewerData.proofs.length}</div>
              <div className="metric-foot"><span className="metric-foot-neutral">Ed25519 verified</span></div>
            </article>
            <article className="metric-card">
              <div className="metric-top"><span className="metric-label">Audit events</span><span className="metric-icon metric-icon-violet"><Icon name="clock" size={18} /></span></div>
              <div className="metric-value">{reviewerData.audit.length}</div>
              <div className="metric-foot"><span className="metric-foot-neutral">In-memory trace</span></div>
            </article>
          </section>

          <article className="panel">
            <div className="panel-header">
              <div>
                <h2>Evidence review &amp; validation results</h2>
                <p>Complete synthetic review queue across all demo candidates.</p>
              </div>
              <span className="record-count">{reviewerData.evidence.length} RECORDS</span>
            </div>
            <div className="table-scroll">
              <table className="evidence-table">
                <thead>
                  <tr>
                    <th>EVIDENCE</th>
                    <th>CANDIDATE</th>
                    <th>VALIDATION</th>
                    <th>ISSUES</th>
                  </tr>
                </thead>
                <tbody>
                  {reviewerData.evidence.map((ev) => {
                    const cand = reviewerData.candidates.find((c) => c.id === ev.candidateId);
                    return (
                      <tr key={ev.id}>
                        <td>
                          <div className="table-title">{ev.title}</div>
                          <div className="table-description">{ev.description}</div>
                          <span className="table-muted">{ev.eventType} · {ev.durationMinutes} min</span>
                        </td>
                        <td>{cand?.name ?? shortId(ev.candidateId)}</td>
                        <td><span className={statusBadgeClass(ev.validationStatus)}>{ev.validationStatus}</span></td>
                        <td>
                          {ev.validationIssues.length === 0
                            ? "None"
                            : ev.validationIssues.map((i) => i.message).join("; ")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </article>

          <div className="grid-2">
            <article className="panel">
              <div className="panel-header">
                <div>
                  <h2>Independent proof verification</h2>
                  <p>Run genuine Ed25519 verification or simulate payload/signature tampering.</p>
                </div>
              </div>
              <div className="stack-sm">
                {reviewerData.proofs.map((proof) => (
                  <div key={proof.id} className="list-item">
                    <div className="panel-header" style={{ marginBottom: 0 }}>
                      <strong>Proof {shortId(proof.id)}</strong>
                      <span className={statusBadgeClass(proof.status)}>{proof.status}</span>
                    </div>
                    <span className="table-muted">Key: {proof.keyId} · {proof.evidenceIds.length} record(s)</span>
                    <div className="btn-row">
                      <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void handleVerify("reviewer", proof.id)}>
                        Verify Valid
                      </button>
                      <button type="button" className="btn btn-danger" disabled={busy !== null} onClick={() => void handleVerify("reviewer", proof.id, "payload")}>
                        Tamper Payload
                      </button>
                      <button type="button" className="btn btn-danger" disabled={busy !== null} onClick={() => void handleVerify("reviewer", proof.id, "signature")}>
                        Corrupt Signature
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </article>

            <article className="panel">
              <div className="panel-header">
                <div>
                  <h2>Demo audit trail</h2>
                  <p>Chronological record of session, signing, disclosure, and verification events.</p>
                </div>
              </div>
              <div className="stack-sm">
                {reviewerData.audit.slice(0, 12).map((item) => (
                  <div key={item.id} className="list-item">
                    <div className="panel-header" style={{ marginBottom: 0 }}>
                      <strong>{item.eventType}</strong>
                      <span className="badge">{item.actorRole}</span>
                    </div>
                    <span className="table-description">{item.summary}</span>
                    <span className="table-muted">{new Date(item.timestamp).toLocaleTimeString()}</span>
                  </div>
                ))}
              </div>
            </article>
          </div>
        </div>
      )}

      {verificationReport && (
        <section className="panel" aria-live="polite">
          <div className="panel-header">
            <div>
              <h2>Verification report — Proof {shortId(verificationReport.proofId)}</h2>
              <p>
                {verificationReport.tamperedCheck
                  ? "Simulated tamper check executed against genuine Ed25519 verifier."
                  : "Executed independently via lib/crypto/verify.ts verifyEvidenceProof."}
              </p>
            </div>
            <span className={statusBadgeClass(verificationReport.cryptographicValidity)}>
              {verificationReport.verified ? "VERIFIED" : verificationReport.cryptographicValidity.toUpperCase()}
            </span>
          </div>
          <pre className="pre-box">
            {JSON.stringify(
              {
                verified: verificationReport.verified,
                cryptographicValidity: verificationReport.cryptographicValidity,
                proofLifecycleStatus: verificationReport.proofLifecycleStatus,
                keyId: verificationReport.keyId,
                signatureAlgorithm: verificationReport.signatureAlgorithm,
                errorCode: verificationReport.errorCode,
                errorMessage: verificationReport.errorMessage,
                assessments: verificationReport.assessments,
                evidenceDigest: verificationReport.evidenceDigest,
                signedMessageDigest: verificationReport.signedMessageDigest,
              },
              null,
              2,
            )}
          </pre>
        </section>
      )}
    </div>
  );
}
