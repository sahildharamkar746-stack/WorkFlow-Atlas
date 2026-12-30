import type { ApiErrorCode, ApiErrorIssue, ApiErrorResponse } from "@/types/api-error";
import type {
  CRYPTO_SCHEMA_VERSION,
  CanonicalizationScheme,
  CryptoDigestAlgorithm,
  CryptoSignatureAlgorithm,
  CryptoVerificationResult,
  CryptoVerificationStatus,
  EVIDENCE_PAYLOAD_SCHEMA_VERSION,
  KeyTrustAssessment,
} from "@/types/crypto";
import type { EvidenceEvent, ProofRecord } from "@/types/evidence";

export const PROOF_ORCHESTRATOR_VERSION = "proof-orchestrator-v1" as const;

export type ProofArtifactStatus = "active" | "superseded" | "revoked";
export type ProofLifecycleTargetStatus = "superseded" | "revoked";

export interface ProofArtifact {
  id: string;
  candidateId: string;
  actorId: string;
  cryptoSchemaVersion: typeof CRYPTO_SCHEMA_VERSION;
  signatureAlgorithm: CryptoSignatureAlgorithm;
  canonicalization: CanonicalizationScheme;
  digestAlgorithm: CryptoDigestAlgorithm;
  keyId: string;
  evidenceSchemaVersion: typeof EVIDENCE_PAYLOAD_SCHEMA_VERSION;
  evidenceIds: string[];
  evidenceDigest: string;
  signedMessageDigest: string;
  proofArtifactDigest: string;
  /** Unpadded base64url 64-byte PureEdDSA (Ed25519) signature over domain-separated canonical bytes M. */
  signature: string;
  /** Authoritative server/database persistence timestamp used as db_verified_at historical anchor. */
  verifiedAt: string;
  idempotencyKey: string;
  requestDigest: string;
  status: ProofArtifactStatus;
  createdAt: string;
}

export interface CreateProofRequest {
  evidenceIds: string[];
  /** Optional explicit candidateId; when supplied it must match the authenticated candidate actor. */
  candidateId?: string;
}

export interface TransitionProofStatusRequest {
  status: ProofLifecycleTargetStatus;
  reason?: string;
}

export interface CreateProofResponse {
  data: ProofArtifact;
  idempotentReplay: boolean;
}

export interface ProofResponse {
  data: ProofArtifact;
}

export interface ProofListResponse {
  data: ProofArtifact[];
  pagination: { limit: number; offset: number; total: number };
}

export interface VerifyStoredProofRequest {
  disclosureId?: string;
  expectedEvidenceIds?: string[];
  expectedEvidenceDigest?: string;
  allowHistoricalPreRevocationForNonCompromise?: boolean;
}

export interface VerifyStandaloneProofRequest {
  cryptoSchemaVersion: number;
  signatureAlgorithm: string;
  canonicalization: string;
  digestAlgorithm: string;
  keyId: string;
  evidenceSchemaVersion: number;
  evidenceIds: string[];
  events: unknown[];
  expectedEvidenceIds?: string[];
  expectedEvidenceDigest?: string;
  signature: string;
  claimedSignedAt?: string;
  disclosureId?: string;
  allowRotatedDuringGrace?: boolean;
}

export interface ProofTrustBoundaryNotice {
  establishesRealWorldIdentity: false;
  establishesFactualTruth: false;
  summary: string;
}

export interface ProofVerificationSummary {
  proofId: string | null;
  overallStatus: "verified" | "failed" | "not_run";
  evidenceDigest: string | null;
  signedMessageDigest: string | null;
  proofArtifactDigest: string | null;
  integrityStatus: "verified" | "failed" | "not_run";
  signatureStatus: "verified" | "failed" | "not_run";
  keyTrustStatus: KeyTrustAssessment;
  failureMessage: string | null;
}

export interface ProofVerificationReport {
  proofId?: string;
  orchestratorVersion: typeof PROOF_ORCHESTRATOR_VERSION;
  cryptoResult: CryptoVerificationResult;
  cryptographicValidity: CryptoVerificationStatus;
  issuerTrust: {
    status: "not_assessed";
    signerIdentity: "not_assessed";
    signerAuthorization: "not_assessed";
    timestampAuthenticity: "not_assessed";
    evidenceProvenance: "not_assessed";
  };
  trustBoundary: ProofTrustBoundaryNotice;
  viewSummary: ProofVerificationSummary;
}

export interface VerifyProofResponse {
  data: ProofVerificationReport;
}

export type { ApiErrorCode, ApiErrorIssue, ApiErrorResponse };

export type ProofApiErrorCode = ApiErrorCode;

export type ProofApiError = ApiErrorResponse;

/**
 * Projects a ProofArtifact into the legacy ProofRecord contract in types/evidence.ts
 * without modifying the shared evidence types file.
 */
export function toLegacyProofRecord(artifact: ProofArtifact, publicKey: string): ProofRecord {
  return {
    id: artifact.id,
    evidenceIds: [...artifact.evidenceIds],
    evidenceHash: artifact.evidenceDigest,
    signature: artifact.signature,
    publicKey,
    createdAt: artifact.verifiedAt,
  };
}
