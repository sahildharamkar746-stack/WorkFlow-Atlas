"use client";

import { PassportOverview } from "@/components/dashboard/passport-overview";

import Link from "next/link";
import { useState } from "react";
import { ApiStatusBanner, type ApiResultState } from "@/components/ApiStatusBanner";
import { LoginPanel } from "@/components/auth/login-panel";
import { RoleGuard } from "@/components/auth/role-guard";
import { callApi } from "@/components/client-api";
import { Icon } from "@/components/dashboard/icons";
import { useAuth } from "@/lib/auth/client-auth";
import "./passport.css";

function PassportWorkspaceTools() {
  const { token } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [evidenceResult, setEvidenceResult] = useState<ApiResultState | null>(null);
  const [proofsResult, setProofsResult] = useState<ApiResultState | null>(null);

  async function handleCheckEvidenceFeed() {
    setBusy("evidence");
    const res = await callApi("/api/evidence", { method: "GET", token });
    setEvidenceResult(res);
    setBusy(null);
  }

  async function handleLoadProofs() {
    setBusy("proofs");
    const res = await callApi("/api/proofs", { method: "GET", token });
    setProofsResult(res);
    setBusy(null);
  }

  const proofRows =
    proofsResult?.ok &&
    proofsResult.body &&
    typeof proofsResult.body === "object" &&
    "data" in proofsResult.body &&
    Array.isArray((proofsResult.body as { data?: unknown[] }).data)
      ? ((proofsResult.body as { data: Array<Record<string, unknown>> }).data)
      : [];

  return (
    <div className="stack-md">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
        <div>
          <span className="muted" style={{ fontSize: "0.75rem", letterSpacing: "0.06em" }}>
            CANDIDATE / EVIDENCE PASSPORT
          </span>
          <h2 style={{ margin: "0.15rem 0 0.25rem" }}>Evidence Passport</h2>
          <p className="muted" style={{ margin: 0 }}>
            Inspect candidate evidence containment status and signed Ed25519 proof records.
          </p>
        </div>
        <Link href="/candidate/disclosure" className="btn btn-primary" style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
          <Icon name="share" size={16} /> Choose What to Share
        </Link>
      </div>

      <LoginPanel />

      <section className="card stack-sm">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <h2 style={{ display: "flex", alignItems: "center", gap: "0.45rem", margin: 0 }}>
            <Icon name="shield" size={18} /> Evidence Feed (<code>GET /api/evidence</code>)
          </h2>
          <span className="badge badge-warn">HTTP 503 Contained</span>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          Direct evidence reads via <code>GET /api/evidence</code> remain intentionally disabled
          (HTTP 503 <code>SERVICE_UNAVAILABLE</code>) during security containment. No synthetic
          evidence records are substituted.
        </p>
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            onClick={handleCheckEvidenceFeed}
            disabled={busy === "evidence"}
          >
            {busy === "evidence" ? "Checking..." : "Check Evidence Feed (GET /api/evidence)"}
          </button>
        </div>
        <ApiStatusBanner title="Evidence Feed Response" result={evidenceResult} />
      </section>

      <section className="card stack-sm">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <h2 style={{ display: "flex", alignItems: "center", gap: "0.45rem", margin: 0 }}>
            <Icon name="file" size={18} /> Signed Proof Records (<code>GET /api/proofs</code>)
          </h2>
          <span className="badge badge-ok">{proofRows.length} Loaded</span>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          Loads your authenticated candidate proofs from the canonical <code>/api/proofs</code> endpoint.
        </p>
        <div className="btn-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleLoadProofs}
            disabled={busy === "proofs"}
          >
            {busy === "proofs" ? "Loading Proofs..." : "Load Candidate Proofs"}
          </button>
          <Link href="/candidate" className="btn">
            Back to Candidate Dashboard
          </Link>
        </div>
        {proofRows.length > 0 ? (
          <div className="stack-sm">
            {proofRows.map((p, idx) => (
              <div key={String(p.id ?? idx)} className="list-item">
                <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
                  <strong>Proof {String(p.id ?? "unknown")}</strong>
                  <span className={p.status === "active" ? "badge badge-ok" : "badge badge-err"}>
                    {String(p.status ?? "unknown")}
                  </span>
                </div>
                <span className="muted">
                  Key: <code>{String(p.keyId ?? "n/a")}</code> · Digest:{" "}
                  <code>{String(p.proofArtifactDigest ?? "n/a")}</code>
                </span>
              </div>
            ))}
          </div>
        ) : null}
        <ApiStatusBanner title="Proofs API Response" result={proofsResult} />
      </section>
    </div>
  );
}

export default function CandidatePassportPage() {
  return (
    <div className="page-stack">
      <RoleGuard requiredRole="candidate">
        <PassportOverview />
        <details className="workspace-tools">
          <summary>Workspace API tools</summary>
          <PassportWorkspaceTools />
        </details>
      </RoleGuard>
    </div>
  );
}
