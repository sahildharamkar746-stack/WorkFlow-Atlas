"use client";

import { useState, useEffect, useCallback } from "react";
import { Icon } from "@/components/dashboard/icons";
import { useAuth } from "@/lib/auth/client-auth";
import { callApi } from "@/components/client-api";
import { useRouter, usePathname } from "next/navigation";

type ProofInspection = {
  proofId: string;
  candidateId: string;
  status: "active" | "superseded" | "revoked";
  keyId: string;
  evidenceIds: string[];
  evidenceDigest: string;
  signedMessageDigest: string;
  proofArtifactDigest: string;
  signature: string;
  verifiedAt: string;
  createdAt: string;
  cryptoSchemaVersion: number;
  signatureAlgorithm: string;
  canonicalization: string;
  digestAlgorithm: string;
  verificationAvailable: boolean;
};

type VerificationResult = {
  proofId: string;
  cryptographicValidity: "verified" | "invalid" | "unknown_or_untrusted" | "verification_error";
  evidenceValidationStatus: "validated" | "needs_review" | "suspicious" | "not_assessed";
  proofLifecycleStatus: "active" | "superseded" | "revoked" | "not_assessed";
  disclosureAuthorizationStatus: "authorized" | "not_authorized" | "not_assessed";
  errorCode?: string;
  errorMessage?: string;
};

export function ReviewerProofPage() {
  const { token } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const proofId = pathname.split("/").pop() ?? "";

  const [inspection, setInspection] = useState<ProofInspection | null>(null);
  const [verification, setVerification] = useState<VerificationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadProof = useCallback(async () => {
    if (!token || !proofId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await callApi(`/api/reviewer/proofs/${proofId}`, {
        method: "GET",
        token,
      });
      if (res.ok && res.body && typeof res.body === "object" && "data" in res.body) {
        setInspection((res.body as { data: ProofInspection }).data);
      } else if (res.status === 404) {
        setError("Proof not found or not accessible.");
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
      setError(err instanceof Error ? err.message : "Failed to load proof");
      setInspection(null);
    } finally {
      setLoading(false);
    }
  }, [token, proofId]);

  const verifyProof = useCallback(async () => {
    if (!token || !proofId) return;
    setVerifying(true);
    setError(null);
    try {
      const res = await callApi(`/api/reviewer/proofs/${proofId}/verify`, {
        method: "POST",
        token,
        body: {},
      });
      if (res.ok && res.body && typeof res.body === "object" && "data" in res.body) {
        setVerification((res.body as { data: VerificationResult }).data);
      } else {
        setError(
          res.body && typeof res.body === "object" && "error" in res.body
            ? (res.body as { error: { message?: string } }).error?.message ||
              `HTTP ${res.status}`
            : `HTTP ${res.status}`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Proof verification failed");
    } finally {
      setVerifying(false);
    }
  }, [token, proofId]);

  useEffect(() => {
    loadProof();
  }, [loadProof]);

  return (
    <div className="page-stack">
      {error && <div className="banner banner-err">{error}</div>}
      {!error && !loading && !inspection && (
        <div className="banner banner-warn">Loading proof record...</div>
      )}
      {!error && !loading && inspection && (
        <div className="page-stack">
          <section className="welcome-row">
            <div>
              <div className="eyebrow">REVIEWER / PROOF INSPECTION</div>
              <h1>Proof record</h1>
              <p className="page-intro">Cryptographic proof metadata and verification status.</p>
            </div>
          </section>

          <section className="panel proof-panel">
            <div className="panel-header">
              <div>
                <h2>Proof details</h2>
                <span className={`badge ${inspection.status === "active" ? "badge-ok" : "badge-err"}`}>
                  {inspection.status}
                </span>
              </div>
            </div>
            <div className="form-grid">
              <div className="field">
                <label>Proof ID</label>
                <span className="muted">{inspection.proofId}</span>
              </div>
              <div className="field">
                <label>Candidate ID</label>
                <span className="muted">{inspection.candidateId}</span>
              </div>
              <div className="field">
                <label>Signing Key ID</label>
                <span className="muted">{inspection.keyId}</span>
              </div>
              <div className="field">
                <label>Signature Algorithm</label>
                <span className="muted">{inspection.signatureAlgorithm}</span>
              </div>
              <div className="field">
                <label>Canonicalization</label>
                <span className="muted">{inspection.canonicalization}</span>
              </div>
              <div className="field">
                <label>Digest Algorithm</label>
                <span className="muted">{inspection.digestAlgorithm}</span>
              </div>
              <div className="field">
                <label>Evidence Count</label>
                <span className="muted">{inspection.evidenceIds.length}</span>
              </div>
              <div className="field">
                <label>Created At</label>
                <span className="muted">{new Date(inspection.createdAt).toLocaleString()}</span>
              </div>
              <div className="field">
                <label>Verified At</label>
                <span className="muted">{new Date(inspection.verifiedAt).toLocaleString()}</span>
              </div>
              <div className="field">
                <label>Proof Artifact Digest</label>
                <span className="muted"><code>{inspection.proofArtifactDigest}</code></span>
              </div>
              <div className="field">
                <label>Signed Message Digest</label>
                <span className="muted"><code>{inspection.signedMessageDigest}</code></span>
              </div>
              <div className="field">
                <label>Signature (base64url)</label>
                <span className="muted"><code>{inspection.signature}</code></span>
              </div>
            </div>
          </section>

          <section className="panel verify-panel">
            <div className="panel-header">
              <div>
                <h2>Cryptographic verification</h2>
                <p>Independently verify the Ed25519 signature against the authoritative key registry.</p>
              </div>
              <button
                className="btn btn-primary"
                onClick={verifyProof}
                disabled={verifying || !inspection.verificationAvailable}
              >
                {verifying ? "Verifying…" : "Verify Proof Cryptographically"}
              </button>
            </div>
            {verification && (
              <div className="form-grid">
                <div className="field">
                  <label>Cryptographic validity</label>
                  <span className={`badge ${
                    verification.cryptographicValidity === "verified" ? "badge-ok" : "badge-err"
                  }`}>
                    {verification.cryptographicValidity}
                  </span>
                </div>
                <div className="field">
                  <label>Proof lifecycle</label>
                  <span className="muted">{verification.proofLifecycleStatus}</span>
                </div>
                <div className="field">
                  <label>Disclosure authorization</label>
                  <span className="muted">{verification.disclosureAuthorizationStatus}</span>
                </div>
                {verification.errorCode && (
                  <div className="field">
                    <label>Error code</label>
                    <span className="muted">{verification.errorCode}</span>
                  </div>
                )}
                {verification.errorMessage && (
                  <div className="field">
                    <label>Error message</label>
                    <span className="muted">{verification.errorMessage}</span>
                  </div>
                )}
              </div>
            )}
            <div className="page-footnote">
              <Icon name="lock" size={14} />{" "}
              Cryptographic verification confirms signature integrity only. It does not establish
              factual truth of the evidence or constitute a human review decision.
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
