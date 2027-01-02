"use client";

import { useState, useEffect, useCallback } from "react";
import { Icon } from "@/components/dashboard/icons";
import { useAuth } from "@/lib/auth/client-auth";
import { callApi } from "@/components/client-api";
import { useRouter, usePathname } from "next/navigation";

type EvidenceInspection = {
  evidenceId: string;
  candidateId: string;
  evidenceType: string;
  evidenceTitle: string;
  evidenceReference: string;
  timestamp: string;
  durationMinutes: number;
  source: string;
  validationStatus: "validated" | "needs_review" | "suspicious";
  validationTimestamp?: string;
  payloadDigest?: string | null;
  proofId?: string;
  proofStatus?: "active" | "superseded" | "revoked";
  proofKeyId?: string;
  disclosureId?: string | null;
  disclosureStatus?: string | null;
};

export function ReviewerEvidencePage() {
  const { token } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const evidenceId = pathname.split("/").pop() ?? "";

  const [inspection, setInspection] = useState<EvidenceInspection | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadEvidence = useCallback(async () => {
    if (!token || !evidenceId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await callApi(`/api/reviewer/evidence/${evidenceId}`, {
        method: "GET",
        token,
      });
      if (res.ok && res.body && typeof res.body === "object" && "data" in res.body) {
        setInspection((res.body as { data: EvidenceInspection }).data);
      } else if (res.status === 404) {
        setError("Evidence not found or not accessible.");
        setInspection(null);
      } else {
        setError(
          res.body && typeof res.body === "object" && "error" in res.body
            ? (res.body as { error: { message?: string } }).error?.message ||
              `HTTP ${res.status}`
            : `HTTP ${res.status}`,
        );
        setInspection(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load evidence");
      setInspection(null);
    } finally {
      setLoading(false);
    }
  }, [token, evidenceId]);

  useEffect(() => {
    loadEvidence();
  }, [loadEvidence]);

  return (
    <div className="page-stack">
      {error && <div className="banner banner-err">{error}</div>}
      {!error && !loading && !inspection && (
        <div className="banner banner-warn">Loading evidence record...</div>
      )}
      {!error && !loading && inspection && (
        <div className="page-stack">
          <section className="welcome-row">
            <div>
              <div className="eyebrow">REVIEWER / EVIDENCE INSPECTION</div>
              <h1>Evidence record</h1>
              <p className="page-intro">Permissible evidence metadata for reviewer inspection.</p>
            </div>
          </section>

          <section className="panel inspection-panel">
            <div className="panel-header">
              <div>
                <h2>{inspection.evidenceTitle}</h2>
                <span className="badge badge-ok">Evidence ID: {inspection.evidenceId}</span>
              </div>
            </div>
            <div className="form-grid">
              <div className="field">
                <label>Candidate ID</label>
                <span className="muted">{inspection.candidateId}</span>
              </div>
              <div className="field">
                <label>Evidence Type</label>
                <span className="muted">{inspection.evidenceType}</span>
              </div>
              <div className="field">
                <label>Evidence Reference</label>
                <span className="muted">{inspection.evidenceReference}</span>
              </div>
              <div className="field">
                <label>Source</label>
                <span className="muted">{inspection.source}</span>
              </div>
              <div className="field">
                <label>Duration</label>
                <span className="muted">{inspection.durationMinutes} minutes</span>
              </div>
              <div className="field">
                <label>Timestamp</label>
                <span className="muted">{new Date(inspection.timestamp).toLocaleString()}</span>
              </div>
              <div className="field">
                <label>Validation Status</label>
                <span className={`badge ${inspection.validationStatus === "validated" ? "badge-ok" : "badge-warn"}`}>
                  {inspection.validationStatus}
                </span>
              </div>
              {inspection.validationTimestamp && (
                <div className="field">
                  <label>Validation Timestamp</label>
                  <span className="muted">{new Date(inspection.validationTimestamp).toLocaleString()}</span>
                </div>
              )}
              {inspection.payloadDigest && (
                <div className="field">
                  <label>Payload Digest</label>
                  <span className="muted"><code>{inspection.payloadDigest}</code></span>
                </div>
              )}
            </div>
          </section>

          {inspection.proofId && (
            <section className="panel inspection-panel">
              <div className="panel-header">
                <div>
                  <h2>Associated Proof</h2>
                  <span className="badge badge-ok">Proof ID: {inspection.proofId}</span>
                </div>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label>Proof Status</label>
                  <span className={`badge ${inspection.proofStatus === "active" ? "badge-ok" : "badge-err"}`}>
                    {inspection.proofStatus}
                  </span>
                </div>
                <div className="field">
                  <label>Signing Key ID</label>
                  <span className="muted">{inspection.proofKeyId}</span>
                </div>
                <div className="field">
                  <label>Proof Action</label>
                  <button
                    className="btn btn-primary"
                    onClick={() => router.push(`/reviewer/proofs/${inspection.proofId}`)}
                  >
                    Inspect Proof
                  </button>
                </div>
              </div>
            </section>
          )}

          {!inspection.proofId && (
            <div className="banner banner-warn">
              <Icon name="alert" size={16} /> No proof record is associated with this evidence.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
