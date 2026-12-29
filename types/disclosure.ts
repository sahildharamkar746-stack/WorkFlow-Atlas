export type DisclosureStatus = "active" | "revoked";

export interface DisclosureGrant {
  id: string;
  candidateId: string;
  granteeId: string;
  evidenceIds: string[];
  includeCandidateName: boolean;
  includeOrganization: boolean;
  status: DisclosureStatus;
  createdAt: string;
  expiresAt?: string;
  revokedAt?: string;
}

export type DisclosureDenialReason =
  | "DISCLOSURE_NOT_FOUND"
  | "DISCLOSURE_CANDIDATE_MISMATCH"
  | "DISCLOSURE_GRANTEE_MISMATCH"
  | "DISCLOSURE_REVOKED"
  | "DISCLOSURE_EXPIRED"
  | "DISCLOSURE_INVALID_TIME"
  | "EVIDENCE_NOT_SHARED";

export interface DisclosureAuthorizationDecision {
  authorized: boolean;
  disclosure?: DisclosureGrant;
  reasonCode?: DisclosureDenialReason;
}

export interface DisclosureAuthorizationPort {
  authorizeProofAccess(params: {
    disclosureId: string;
    employerUserId: string;
    proofCandidateId?: string;
    proofEvidenceIds: readonly string[];
    now?: Date;
  }): Promise<DisclosureAuthorizationDecision>;
  authorizeDisclosureRead(params: {
    disclosureId: string;
    employerUserId: string;
    now?: Date;
  }): Promise<DisclosureAuthorizationDecision>;
}
