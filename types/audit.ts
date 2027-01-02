import type { ActorRole } from "@/types/auth";
import type { CryptoVerificationStatus, VerificationContext } from "@/types/crypto";

export type AuditEventType =
  | "PROOF_GENERATED"
  | "PROOF_GENERATION_REPLAYED"
  | "PROOF_GENERATION_FAILED"
  | "PROOF_SUPERSEDED"
  | "PROOF_REVOKED"
  | "PROOF_VERIFIED"
  | "PROOF_VERIFICATION_FAILED"
  | "PROOF_ACCESS_DENIED"
  | "KEY_LIFECYCLE_CHECK_FAILED"
  | "DISCLOSURE_CREATED"
  | "DISCLOSURE_REVOKED"
  | "DISCLOSURE_ACCESSED"
  | "DISCLOSURE_ACCESS_DENIED"
  | "REVIEWER_ACCESS_GRANTED"
  | "REVIEWER_ACCESS_DENIED"
  | "REVIEWER_EVIDENCE_VIEWED"
  | "REVIEWER_PROOF_VERIFIED"
  | "REVIEWER_PROOF_VERIFICATION_FAILED";

export type SafeAuditMetadataValue = string | number | boolean;

export interface CreateProofAuditEventInput {
  eventType: AuditEventType;
  actorId: string;
  actorRole: ActorRole;
  proofId?: string;
  candidateId?: string;
  disclosureId?: string;
  keyId?: string;
  verificationContext?: VerificationContext;
  verificationStatus?: CryptoVerificationStatus;
  errorCode?: string;
  evidenceIds: readonly string[];
  evidenceDigest?: string;
  signedMessageDigest?: string;
  proofArtifactDigest?: string;
  trustedAnchorRecordedAt?: string;
  occurredAt?: string;
  metadata?: Record<string, SafeAuditMetadataValue>;
}

export interface ProofAuditEvent {
  id: string;
  eventType: AuditEventType;
  actorId: string;
  actorRole: ActorRole;
  proofId?: string;
  candidateId?: string;
  disclosureId?: string;
  keyId?: string;
  verificationContext?: VerificationContext;
  verificationStatus?: CryptoVerificationStatus;
  errorCode?: string;
  evidenceIds: string[];
  evidenceDigest?: string;
  signedMessageDigest?: string;
  proofArtifactDigest?: string;
  trustedAnchorRecordedAt?: string;
  occurredAt: string;
  metadata?: Record<string, SafeAuditMetadataValue>;
}
