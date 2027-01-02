"use client";

import { useState } from "react";
import { CandidateOverview } from "@/components/dashboard/candidate-overview";
import { ApiStatusBanner, type ApiResultState } from "@/components/ApiStatusBanner";
import { LoginPanel } from "@/components/auth/login-panel";
import { RoleGuard } from "@/components/auth/role-guard";
import { callApi, parseUuidList, UUID_REGEX } from "@/components/client-api";
import { useAuth } from "@/lib/auth/client-auth";
import "./candidate-dashboard.css";

function WorkspaceTools() {
  const { token, actor } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);

  // Containment test state
  const [containmentResult, setContainmentResult] = useState<ApiResultState | null>(null);

  // Validation form state
  const [persona, setPersona] = useState<"genuine" | "padded" | "scripted">("genuine");
  const [eventType, setEventType] = useState<"task_completed" | "workflow_built" | "bug_resolved" | "artifact_produced">("workflow_built");
  const [title, setTitle] = useState("Implemented Cycle 004 proof lifecycle check");
  const [description, setDescription] = useState("Verified atomic proof status transition and audit trail recording.");
  const [timestamp, setTimestamp] = useState("2026-12-30T12:00:00Z");
  const [durationMinutes, setDurationMinutes] = useState("45");
  const [source, setSource] = useState<"synthetic" | "rings">("synthetic");
  const [evidenceReference, setEvidenceReference] = useState("https://example.invalid/evidence/demo-1");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [validationResult, setValidationResult] = useState<ApiResultState | null>(null);

  // Proof state
  const [proofEvidenceIds, setProofEvidenceIds] = useState("");
  const [revokeProofId, setRevokeProofId] = useState("");
  const [proofClientError, setProofClientError] = useState<string | null>(null);
  const [proofResult, setProofResult] = useState<ApiResultState | null>(null);

  // Disclosure state
  const [granteeId, setGranteeId] = useState("");
  const [disclosureEvidenceIds, setDisclosureEvidenceIds] = useState("");
  const [revokeDisclosureId, setRevokeDisclosureId] = useState("");
  const [disclosureClientError, setDisclosureClientError] = useState<string | null>(null);
  const [disclosureResult, setDisclosureResult] = useState<ApiResultState | null>(null);

  async function handleContainmentCheck() {
    setBusy("containment");
    const res = await callApi("/api/evidence", { method: "POST", token, body: {} });
    setContainmentResult(res);
    setBusy(null);
  }

  async function handleValidate(e: React.FormEvent) {
    e.preventDefault();
    setValidationError(null);
    const mins = Number(durationMinutes);
    if (!title.trim() || !description.trim() || !evidenceReference.trim()) {
      setValidationError("Title, description, and evidence reference are required.");
      return;
    }
    if (!Number.isInteger(mins) || mins < 1) {
      setValidationError("Duration minutes must be a positive integer.");
      return;
    }
    if (!actor?.userId) {
      setValidationError("Authenticated candidate session is required to validate evidence.");
      return;
    }
    setBusy("validate");
    const res = await callApi("/api/v1/evidence/validate", {
      method: "POST",
      token,
      idempotencyKey: crypto.randomUUID(),
      body: {
        schemaVersion: 1,
        candidateId: actor.userId,
        event: {
          id: crypto.randomUUID(),
          persona,
          eventType,
          title: title.trim(),
          description: description.trim(),
          timestamp: timestamp.trim(),
          durationMinutes: mins,
          source,
          evidenceReference: evidenceReference.trim(),
        },
      },
    });
    setValidationResult(res);
    setBusy(null);
  }

  async function handleListProofs() {
    setProofClientError(null);
    setBusy("list-proofs");
    const res = await callApi("/api/proofs", { method: "GET", token });
    setProofResult(res);
    setBusy(null);
  }

  async function handleCreateProof(e: React.FormEvent) {
    e.preventDefault();
    setProofClientError(null);
    const parsed = parseUuidList(proofEvidenceIds);
    if (!parsed.ok) {
      setProofClientError(parsed.error);
      return;
    }
    setBusy("create-proof");
    const res = await callApi("/api/proofs", {
      method: "POST",
      token,
      idempotencyKey: crypto.randomUUID(),
      body: { evidenceIds: parsed.ids },
    });
    setProofResult(res);
    setBusy(null);
  }

  async function handleRevokeProof() {
    setProofClientError(null);
    const id = revokeProofId.trim();
    if (!UUID_REGEX.test(id)) {
      setProofClientError("Enter a valid Proof UUID to revoke.");
      return;
    }
    setBusy("revoke-proof");
    const res = await callApi(`/api/proofs/${id}`, { method: "DELETE", token });
    setProofResult(res);
    setBusy(null);
  }

  async function handleListDisclosures() {
    setDisclosureClientError(null);
    setBusy("list-disclosures");
    const res = await callApi("/api/disclosures", { method: "GET", token });
    setDisclosureResult(res);
    setBusy(null);
  }

  async function handleCreateDisclosure(e: React.FormEvent) {
    e.preventDefault();
    setDisclosureClientError(null);
    const gId = granteeId.trim();
    if (!UUID_REGEX.test(gId)) {
      setDisclosureClientError("Grantee Employer User ID must be a valid UUID.");
      return;
    }
    const parsed = parseUuidList(disclosureEvidenceIds);
    if (!parsed.ok) {
      setDisclosureClientError(parsed.error);
      return;
    }
    setBusy("create-disclosure");
    const res = await callApi("/api/disclosures", {
      method: "POST",
      token,
      body: { granteeId: gId, evidenceIds: parsed.ids },
    });
    setDisclosureResult(res);
    setBusy(null);
  }

  async function handleRevokeDisclosure() {
    setDisclosureClientError(null);
    const id = revokeDisclosureId.trim();
    if (!UUID_REGEX.test(id)) {
      setDisclosureClientError("Enter a valid Disclosure UUID to revoke.");
      return;
    }
    setBusy("revoke-disclosure");
    const res = await callApi(`/api/disclosures/${id}`, { method: "DELETE", token });
    setDisclosureResult(res);
    setBusy(null);
  }

  return (
    <div className="stack-md">
      <div>
        <h2 style={{ margin: "0 0 0.25rem" }}>Candidate Dashboard</h2>
        <p className="muted" style={{ margin: 0 }}>
          Validate evidence metadata, manage Ed25519 proofs, and control employer disclosures.
        </p>
      </div>

      <LoginPanel />

      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <h2>Evidence Submission (<code>/api/evidence</code>)</h2>
          <span className="badge badge-warn">HTTP 503 Contained</span>
        </div>
        <p className="muted">
          Direct evidence ingestion via <code>POST /api/evidence</code> and reads via{" "}
          <code>GET /api/evidence</code> are intentionally disabled (HTTP 503{" "}
          <code>SERVICE_UNAVAILABLE</code>) during security containment.
        </p>
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            onClick={handleContainmentCheck}
            disabled={busy === "containment"}
          >
            {busy === "containment" ? "Checking..." : "Verify Containment (POST /api/evidence)"}
          </button>
        </div>
        <div style={{ marginTop: "0.75rem" }}>
          <ApiStatusBanner title="Evidence Endpoint Response" result={containmentResult} />
        </div>
      </section>

      <section className="card">
        <h2>Metadata Validation (<code>POST /api/v1/evidence/validate</code>)</h2>
        <form onSubmit={handleValidate} className="form-grid">
          <div className="grid-3">
            <div className="field">
              <label htmlFor="val-persona">Persona</label>
              <select id="val-persona" value={persona} onChange={(e) => setPersona(e.target.value as typeof persona)}>
                <option value="genuine">genuine</option>
                <option value="padded">padded</option>
                <option value="scripted">scripted</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="val-type">Event Type</label>
              <select id="val-type" value={eventType} onChange={(e) => setEventType(e.target.value as typeof eventType)}>
                <option value="task_completed">task_completed</option>
                <option value="workflow_built">workflow_built</option>
                <option value="bug_resolved">bug_resolved</option>
                <option value="artifact_produced">artifact_produced</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="val-source">Source</label>
              <select id="val-source" value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
                <option value="synthetic">synthetic</option>
                <option value="rings">rings</option>
              </select>
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="val-title">Title</label>
              <input id="val-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
            </div>
            <div className="field">
              <label htmlFor="val-duration">Duration (minutes)</label>
              <input id="val-duration" type="number" min={1} value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} />
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="val-ts">Timestamp (ISO-8601 with offset)</label>
              <input id="val-ts" value={timestamp} onChange={(e) => setTimestamp(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="val-ref">Evidence Reference</label>
              <input id="val-ref" value={evidenceReference} onChange={(e) => setEvidenceReference(e.target.value)} maxLength={2048} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="val-desc">Description</label>
            <textarea id="val-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} />
          </div>
          {validationError ? <div className="banner banner-err">{validationError}</div> : null}
          <div className="btn-row">
            <button type="submit" className="btn btn-primary" disabled={busy === "validate"}>
              {busy === "validate" ? "Validating..." : "Run Metadata Validation"}
            </button>
          </div>
        </form>
        <div style={{ marginTop: "0.75rem" }}>
          <ApiStatusBanner title="Validation Response" result={validationResult} />
        </div>
      </section>

      <section className="grid-2">
        <article className="card stack-sm">
          <h2>Proofs (<code>/api/proofs</code>)</h2>
          <div className="btn-row">
            <button type="button" className="btn" onClick={handleListProofs} disabled={busy === "list-proofs"}>
              {busy === "list-proofs" ? "Loading..." : "List My Proofs"}
            </button>
          </div>
          <form onSubmit={handleCreateProof} className="form-grid">
            <div className="field">
              <label htmlFor="proof-eids">Evidence UUIDs (comma or space separated)</label>
              <input
                id="proof-eids"
                placeholder="uuid-1, uuid-2"
                value={proofEvidenceIds}
                onChange={(e) => setProofEvidenceIds(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy === "create-proof"}>
              {busy === "create-proof" ? "Creating Proof..." : "Create Ed25519 Proof"}
            </button>
          </form>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="revoke-proof-id">Revoke Proof UUID (<code>DELETE /api/proofs/[id]</code>)</label>
              <input
                id="revoke-proof-id"
                placeholder="proof-uuid"
                value={revokeProofId}
                onChange={(e) => setRevokeProofId(e.target.value)}
              />
            </div>
            <button type="button" className="btn btn-danger" onClick={handleRevokeProof} disabled={busy === "revoke-proof"}>
              {busy === "revoke-proof" ? "Revoking..." : "Revoke Proof (Terminal)"}
            </button>
          </div>
          {proofClientError ? <div className="banner banner-err">{proofClientError}</div> : null}
          <ApiStatusBanner title="Proof API Response" result={proofResult} />
        </article>

        <article className="card stack-sm">
          <h2>Disclosures (<code>/api/disclosures</code>)</h2>
          <div className="btn-row">
            <button type="button" className="btn" onClick={handleListDisclosures} disabled={busy === "list-disclosures"}>
              {busy === "list-disclosures" ? "Loading..." : "List Disclosures"}
            </button>
          </div>
          <form onSubmit={handleCreateDisclosure} className="form-grid">
            <div className="field">
              <label htmlFor="disc-grantee">Employer Grantee User UUID</label>
              <input
                id="disc-grantee"
                placeholder="employer-user-uuid"
                value={granteeId}
                onChange={(e) => setGranteeId(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="disc-eids">Evidence UUIDs (comma or space separated)</label>
              <input
                id="disc-eids"
                placeholder="uuid-1, uuid-2"
                value={disclosureEvidenceIds}
                onChange={(e) => setDisclosureEvidenceIds(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy === "create-disclosure"}>
              {busy === "create-disclosure" ? "Creating..." : "Create Disclosure"}
            </button>
          </form>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="revoke-disc-id">Revoke Disclosure UUID</label>
              <input
                id="revoke-disc-id"
                placeholder="disclosure-uuid"
                value={revokeDisclosureId}
                onChange={(e) => setRevokeDisclosureId(e.target.value)}
              />
            </div>
            <button type="button" className="btn btn-danger" onClick={handleRevokeDisclosure} disabled={busy === "revoke-disclosure"}>
              {busy === "revoke-disclosure" ? "Revoking..." : "Revoke Disclosure"}
            </button>
          </div>
          {disclosureClientError ? <div className="banner banner-err">{disclosureClientError}</div> : null}
          <ApiStatusBanner title="Disclosure API Response" result={disclosureResult} />
        </article>
      </section>
    </div>
  );
}

export default function CandidateDashboardPage() {
  return (
    <div className="page-stack">
      <RoleGuard requiredRole="candidate">
        <CandidateOverview />
        <details className="workspace-tools">
          <summary>Workspace API tools</summary>
          <WorkspaceTools />
        </details>
      </RoleGuard>
    </div>
  );
}
