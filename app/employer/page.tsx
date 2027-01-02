"use client";

import { useState } from "react";
import { EmployerOverview } from "@/components/employer/employer-overview";
import { ApiStatusBanner, type ApiResultState } from "@/components/ApiStatusBanner";
import { LoginPanel } from "@/components/auth/login-panel";
import { RoleGuard } from "@/components/auth/role-guard";
import { callApi, UUID_REGEX } from "@/components/client-api";
import { useAuth } from "@/lib/auth/client-auth";
import "./employer.css";

function classifyOutcome(result: ApiResultState | null): string | null {
  if (!result) return null;
  if (result.status === 401 || result.status === 403) {
    return "Unauthorized / Forbidden: missing or invalid employer role JWT.";
  }
  if (result.status === 404) {
    return "Not Accessible / Revoked: proof does not exist, is not disclosed, or was revoked/superseded.";
  }
  if (result.status === 503) {
    return "API / Auth / Signing Unavailable (HTTP 503): fail-closed containment or missing server env configuration.";
  }
  if (!result.ok) {
    return `Verification / Request Rejected (HTTP ${result.status}).`;
  }
  return null;
}

function WorkspaceTools() {
  const { token } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [disclosureId, setDisclosureId] = useState("");
  const [proofId, setProofId] = useState("");
  const [standaloneJson, setStandaloneJson] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);
  const [result, setResult] = useState<ApiResultState | null>(null);

  async function handleListDisclosedProofs() {
    setClientError(null);
    const trimmedDisc = disclosureId.trim();
    if (trimmedDisc && !UUID_REGEX.test(trimmedDisc)) {
      setClientError("Optional Disclosure ID must be a valid UUID.");
      return;
    }
    const qs = trimmedDisc ? `?disclosureId=${encodeURIComponent(trimmedDisc)}` : "";
    setBusy("list");
    const res = await callApi(`/api/proofs${qs}`, { method: "GET", token });
    setResult(res);
    setBusy(null);
  }

  async function handleGetProof() {
    setClientError(null);
    const id = proofId.trim();
    if (!UUID_REGEX.test(id)) {
      setClientError("Enter a valid Proof UUID.");
      return;
    }
    const trimmedDisc = disclosureId.trim();
    if (trimmedDisc && !UUID_REGEX.test(trimmedDisc)) {
      setClientError("Optional Disclosure ID must be a valid UUID.");
      return;
    }
    const qs = trimmedDisc ? `?disclosureId=${encodeURIComponent(trimmedDisc)}` : "";
    setBusy("get");
    const res = await callApi(`/api/proofs/${id}${qs}`, { method: "GET", token });
    setResult(res);
    setBusy(null);
  }

  async function handleVerifyStored() {
    setClientError(null);
    const id = proofId.trim();
    if (!UUID_REGEX.test(id)) {
      setClientError("Enter a valid Proof UUID to verify.");
      return;
    }
    const trimmedDisc = disclosureId.trim();
    if (trimmedDisc && !UUID_REGEX.test(trimmedDisc)) {
      setClientError("Optional Disclosure ID must be a valid UUID.");
      return;
    }
    setBusy("verify-stored");
    const res = await callApi(`/api/proofs/${id}/verify`, {
      method: "POST",
      token,
      body: trimmedDisc ? { disclosureId: trimmedDisc } : {},
    });
    setResult(res);
    setBusy(null);
  }

  async function handleVerifyStandalone(e: React.FormEvent) {
    e.preventDefault();
    setClientError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(standaloneJson);
    } catch {
      setClientError("Standalone proof payload must be valid JSON.");
      return;
    }
    setBusy("verify-standalone");
    const res = await callApi("/api/proofs/verify", {
      method: "POST",
      token,
      body: parsed,
    });
    setResult(res);
    setBusy(null);
  }

  const outcomeNote = classifyOutcome(result);

  return (
    <div className="stack-md">
      <div>
        <h2 style={{ margin: "0 0 0.25rem" }}>Employer Dashboard</h2>
        <p className="muted" style={{ margin: 0 }}>
          Retrieve disclosed proofs and verify Ed25519 signatures against the authoritative key registry.
        </p>
      </div>

      <LoginPanel />

      <section className="grid-2">
        <article className="card stack-sm">
          <h2>Disclosed Proof Retrieval &amp; Verification</h2>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="emp-disc-id">Disclosure UUID (optional filter)</label>
              <input
                id="emp-disc-id"
                placeholder="disclosure-uuid"
                value={disclosureId}
                onChange={(e) => setDisclosureId(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="emp-proof-id">Proof UUID</label>
              <input
                id="emp-proof-id"
                placeholder="proof-uuid"
                value={proofId}
                onChange={(e) => setProofId(e.target.value)}
              />
            </div>
          </div>
          <div className="btn-row">
            <button type="button" className="btn" onClick={handleListDisclosedProofs} disabled={busy === "list"}>
              {busy === "list" ? "Listing..." : "List Available Proofs"}
            </button>
            <button type="button" className="btn" onClick={handleGetProof} disabled={busy === "get"}>
              {busy === "get" ? "Fetching..." : "Fetch Proof"}
            </button>
            <button type="button" className="btn btn-primary" onClick={handleVerifyStored} disabled={busy === "verify-stored"}>
              {busy === "verify-stored" ? "Verifying..." : "Verify Stored Proof"}
            </button>
          </div>
        </article>

        <article className="card stack-sm">
          <h2>Standalone Proof Verification (<code>POST /api/proofs/verify</code>)</h2>
          <form onSubmit={handleVerifyStandalone} className="form-grid">
            <div className="field">
              <label htmlFor="emp-standalone">Standalone Proof JSON</label>
              <textarea
                id="emp-standalone"
                rows={5}
                placeholder='{"cryptoSchemaVersion":1,"signatureAlgorithm":"Ed25519",...}'
                value={standaloneJson}
                onChange={(e) => setStandaloneJson(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy === "verify-standalone"}>
              {busy === "verify-standalone" ? "Verifying..." : "Verify Standalone Payload"}
            </button>
          </form>
        </article>
      </section>

      {clientError ? <div className="banner banner-err">{clientError}</div> : null}
      {outcomeNote ? <div className="banner banner-warn">{outcomeNote}</div> : null}
      <ApiStatusBanner title="Employer API Response" result={result} />
    </div>
  );
}

export default function EmployerDashboardPage() {
  return (
    <div className="page-stack">
      <RoleGuard requiredRole="employer">
        <EmployerOverview />
        <details className="workspace-tools">
          <summary>Workspace API tools</summary>
          <WorkspaceTools />
        </details>
      </RoleGuard>
    </div>
  );
}
