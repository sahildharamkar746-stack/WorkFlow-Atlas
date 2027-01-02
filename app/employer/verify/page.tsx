"use client";

import Link from "next/link";
import { useState } from "react";
import { ApiStatusBanner, type ApiResultState } from "@/components/ApiStatusBanner";
import { LoginPanel } from "@/components/auth/login-panel";
import { RoleGuard } from "@/components/auth/role-guard";
import { callApi, UUID_REGEX } from "@/components/client-api";
import { Icon } from "@/components/dashboard/icons";
import { useAuth } from "@/lib/auth/client-auth";
import "../employer.css";

function describeVerificationOutcome(result: ApiResultState | null): { badge: string; className: string; detail: string } {
  if (!result) {
    return {
      badge: "Not Run",
      className: "proof-state-not-run",
      detail: "No backend verification has been run in this session.",
    };
  }
  if (result.status === 401 || result.status === 403) {
    return {
      badge: "Unauthorized",
      className: "badge-err",
      detail: "Unauthorized access: provide a valid employer JWT with server-controlled app_metadata.role.",
    };
  }
  if (result.status === 404) {
    return {
      badge: "Missing / Revoked",
      className: "badge-err",
      detail: "Missing or inaccessible proof: proof does not exist, is not disclosed, or was revoked.",
    };
  }
  if (result.status === 503) {
    return {
      badge: "Backend Unavailable",
      className: "badge-warn",
      detail: "Unavailable backend (HTTP 503): Supabase/signing env unconfigured or containment active.",
    };
  }
  if (result.ok && result.body && typeof result.body === "object" && "data" in result.body) {
    const data = (result.body as { data?: { status?: string; valid?: boolean } }).data;
    if (data && (data.status === "verified" || data.valid === true)) {
      return {
        badge: "Valid Signature",
        className: "badge-ok",
        detail: "Backend cryptographic verification succeeded against the authoritative Ed25519 key registry.",
      };
    }
    if (data && (data.status === "invalid" || data.valid === false)) {
      return {
        badge: "Invalid Signature",
        className: "badge-err",
        detail: "Backend verifier reported an invalid signature or integrity mismatch.",
      };
    }
  }
  return {
    badge: `HTTP ${result.status}`,
    className: result.ok ? "badge-ok" : "badge-err",
    detail: `Backend responded with HTTP ${result.status}.`,
  };
}

function EmployerVerifyTools() {
  const { token } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [disclosureId, setDisclosureId] = useState("");
  const [proofId, setProofId] = useState("");
  const [keyId, setKeyId] = useState("");
  const [standalonePayload, setStandalonePayload] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);
  const [result, setResult] = useState<ApiResultState | null>(null);

  async function handleListProofs() {
    setClientError(null);
    const disc = disclosureId.trim();
    if (disc && !UUID_REGEX.test(disc)) {
      setClientError("Optional Disclosure ID must be a valid UUID.");
      return;
    }
    setBusy("list");
    const qs = disc ? `?disclosureId=${encodeURIComponent(disc)}` : "";
    const res = await callApi(`/api/proofs${qs}`, { method: "GET", token });
    setResult(res);
    setBusy(null);
  }

  async function handleFetchProof() {
    setClientError(null);
    if (!UUID_REGEX.test(proofId.trim())) {
      setClientError("Proof UUID must be a valid UUID.");
      return;
    }
    const disc = disclosureId.trim();
    if (disc && !UUID_REGEX.test(disc)) {
      setClientError("Optional Disclosure ID must be a valid UUID.");
      return;
    }
    setBusy("fetch");
    const qs = disc ? `?disclosureId=${encodeURIComponent(disc)}` : "";
    const res = await callApi(`/api/proofs/${proofId.trim()}${qs}`, { method: "GET", token });
    setResult(res);
    setBusy(null);
  }

  async function handleVerifyStored() {
    setClientError(null);
    if (!UUID_REGEX.test(proofId.trim())) {
      setClientError("Proof UUID must be a valid UUID.");
      return;
    }
    const disc = disclosureId.trim();
    if (disc && !UUID_REGEX.test(disc)) {
      setClientError("Optional Disclosure ID must be a valid UUID.");
      return;
    }
    setBusy("verify-stored");
    const res = await callApi(`/api/proofs/${proofId.trim()}/verify`, {
      method: "POST",
      token,
      body: disc ? { disclosureId: disc } : {},
    });
    setResult(res);
    setBusy(null);
  }

  async function handleVerifyStandalone(e: React.FormEvent) {
    e.preventDefault();
    setClientError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(standalonePayload);
    } catch {
      setClientError("Standalone proof payload must be valid JSON.");
      return;
    }
    setBusy("verify-standalone");
    const res = await callApi("/api/proofs/verify", { method: "POST", token, body: parsed });
    setResult(res);
    setBusy(null);
  }

  async function handleLookupKey() {
    setClientError(null);
    const k = keyId.trim();
    if (!k || k.length > 256 || /[\s\u0000-\u001f\u007f]/.test(k)) {
      setClientError("Enter a valid keyId (1-256 non-whitespace chars).");
      return;
    }
    setBusy("key");
    const res = await callApi(`/api/crypto/keys/${encodeURIComponent(k)}`, { method: "GET" });
    setResult(res);
    setBusy(null);
  }

  const outcome = describeVerificationOutcome(result);

  return (
    <div className="page-stack employer-verify-page">
      <div className="demo-banner">
        <span className="demo-banner-icon">
          <Icon name="shield" size={16} />
        </span>
        <span>
          <strong>Cryptographic verification interface</strong> — verification runs against the
          backend Ed25519 key registry; no proof values are fabricated.
        </span>
        <span className="banner-spacer" />
      </div>

      <section className="welcome-row">
        <div>
          <div className="eyebrow">EMPLOYER / CRYPTOGRAPHIC VERIFICATION</div>
          <h1>Employer Verification</h1>
          <p className="page-intro">
            Verify disclosed Ed25519 proofs and inspect public signing keys via backend APIs.
          </p>
        </div>
        <Link href="/employer" className="button button-outline">
          <Icon name="chevron" size={15} /> Back to Employer Dashboard
        </Link>
      </section>

      <section className="verification-result-card panel">
        <div className="result-emblem">
          <Icon name="shield" size={23} />
        </div>
        <div className="result-content">
          <span className="micro-label">OVERALL VERIFICATION STATUS</span>
          <h2>Verification Status: {outcome.badge}</h2>
          <p>{outcome.detail}</p>
        </div>
        <span className={`proof-state-pill ${outcome.className}`}>{outcome.badge}</span>
      </section>

      <section className="grid-2">
        <article className="card stack-sm">
          <h2>Stored Proof &amp; Public Key Lookup</h2>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="ev-disc">Disclosure UUID (optional)</label>
              <input id="ev-disc" placeholder="disclosure-uuid" value={disclosureId} onChange={(e) => setDisclosureId(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="ev-proof">Proof UUID</label>
              <input id="ev-proof" placeholder="proof-uuid" value={proofId} onChange={(e) => setProofId(e.target.value)} />
            </div>
          </div>
          <div className="btn-row">
            <button type="button" className="btn" onClick={handleListProofs} disabled={busy === "list"}>
              {busy === "list" ? "Listing..." : "List Proofs"}
            </button>
            <button type="button" className="btn" onClick={handleFetchProof} disabled={busy === "fetch"}>
              {busy === "fetch" ? "Fetching..." : "Fetch Proof"}
            </button>
            <button type="button" className="btn btn-primary" onClick={handleVerifyStored} disabled={busy === "verify-stored"}>
              {busy === "verify-stored" ? "Verifying..." : "Verify Proof"}
            </button>
          </div>
          <div className="form-grid" style={{ marginTop: "0.5rem" }}>
            <div className="field">
              <label htmlFor="ev-key">Public Signing Key ID (<code>GET /api/crypto/keys/[keyId]</code>)</label>
              <input id="ev-key" placeholder="key-id" value={keyId} onChange={(e) => setKeyId(e.target.value)} />
            </div>
            <button type="button" className="btn" onClick={handleLookupKey} disabled={busy === "key"}>
              {busy === "key" ? "Looking up..." : "Lookup Public Key"}
            </button>
          </div>
        </article>

        <article className="card stack-sm">
          <h2>Standalone Proof Verification (<code>POST /api/proofs/verify</code>)</h2>
          <form onSubmit={handleVerifyStandalone} className="form-grid">
            <div className="field">
              <label htmlFor="ev-standalone">Standalone Proof JSON</label>
              <textarea
                id="ev-standalone"
                rows={7}
                placeholder='{"cryptoSchemaVersion":1,"signatureAlgorithm":"Ed25519",...}'
                value={standalonePayload}
                onChange={(e) => setStandalonePayload(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy === "verify-standalone"}>
              {busy === "verify-standalone" ? "Verifying..." : "Verify Standalone Proof"}
            </button>
          </form>
        </article>
      </section>

      {clientError ? <div className="banner banner-err">{clientError}</div> : null}
      <ApiStatusBanner title="Verification API Response" result={result} />

      <details className="workspace-tools">
        <summary>Session controls</summary>
        <LoginPanel />
      </details>
    </div>
  );
}

export default function EmployerVerifyPage() {
  return (
    <div className="page-stack">
      <RoleGuard requiredRole="employer">
        <EmployerVerifyTools />
      </RoleGuard>
    </div>
  );
}
