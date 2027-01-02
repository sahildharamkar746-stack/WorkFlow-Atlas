export type ReviewerRole = "reviewer";

export interface ReviewerAuthorizationDecision {
  authorized: boolean;
  actorId?: string;
  reasonCode?:
    | "REVIEWER_ROLE_REQUIRED"
    | "REVIEWER_NOT_AUTHORIZED"
    | "REVIEWER_ACCESS_DENIED"
    | "REVIEWER_RESOURCE_NOT_FOUND"
    | "REVIEWER_INVALID_REQUEST";
  metadata?: Record<string, string | number | boolean | undefined>;
}

export interface ReviewerAuthorizationParams {
  actorRole: string;
  actorId: string;
  operation: string;
}

export interface ReviewerAuthorizationPort {
  authorizeReviewerAccess(params: ReviewerAuthorizationParams): Promise<ReviewerAuthorizationDecision>;
}

export interface ReviewerQueueEntry {
  id: string;
  candidateId: string;
  candidateEmail?: string;
  evidenceId: string;
  evidenceType: string;
  evidenceTitle: string;
  evidenceReference: string;
  timestamp: string;
  durationMinutes: number;
  source: string;
  validationStatus: "validated" | "needs_review" | "suspicious";
  validationTimestamp?: string;
  proofId?: string;
  proofStatus?: "active" | "superseded" | "revoked";
  signingKeyId?: string;
  verificationAvailable: boolean;
}

export interface ReviewerQueueParams {
  reviewerId: string;
  limit: number;
  offset: number;
}

export interface ReviewerEvidenceInspection {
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
  payloadDigest?: string;
  proofId?: string;
  proofStatus?: "active" | "superseded" | "revoked";
  proofKeyId?: string;
  disclosureId?: string;
  disclosureStatus?: "active" | "revoked";
}

export interface ReviewerProofInspection {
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
}

export interface ReviewerProofVerificationResult {
  proofId: string;
  cryptographicValidity: "verified" | "invalid" | "unknown_or_untrusted" | "verification_error";
  evidenceValidationStatus: "validated" | "needs_review" | "suspicious" | "not_assessed";
  proofLifecycleStatus: "active" | "superseded" | "revoked" | "not_assessed";
  disclosureAuthorizationStatus: "authorized" | "not_authorized" | "not_assessed";
  errorCode?: string;
  errorMessage?: string;
}
