import type { EvidenceEvent } from "@/types/evidence";
import type { CryptoVerificationResult } from "@/types/crypto";

export const DEMO_DATA_LABEL = "DEMO DATA" as const;

export type DemoRole = "candidate" | "employer" | "reviewer";

export interface DemoActor {
  userId: string;
  role: DemoRole;
  displayName: string;
  email: string;
  organization?: string;
  principalId?: string;
  demo: true;
}

export type DemoAuthResult =
  | { ok: true; actor: DemoActor }
  | {
      ok: false;
      status: 401 | 403 | 503;
      code: "UNAUTHORIZED" | "FORBIDDEN" | "AUTH_UNAVAILABLE";
      message: string;
    };

export interface DemoConfig {
  demoMode: boolean;
  supabaseUrl: string;
  supabaseAnonKey: string;
  signingKeyId: string;
}

export interface DemoConfigValidationResult {
  valid: boolean;
  errors: string[];
  checkedUrl: string | null;
}

export interface DemoCandidate {
  id: string;
  email: string;
  role: "candidate";
  name: string;
  title: string;
  organization: string;
  bio: string;
  createdAt: string;
  _label: "DEMO DATA - synthetic identity";
}

export interface DemoEmployer {
  id: string;
  email: string;
  role: "employer";
  name: string;
  organization: string;
  principalId: string;
  complianceScope: string[];
  createdAt: string;
  _label: "DEMO DATA - synthetic organization";
}

export interface DemoReviewer {
  id: string;
  email: string;
  role: "reviewer";
  name: string;
  organization: string;
  createdAt: string;
  _label: "DEMO DATA - synthetic reviewer";
}

export interface DemoValidationIssue {
  field: string;
  code: string;
  message: string;
}

export interface DemoEvidence {
  id: string;
  candidateId: string;
  persona: EvidenceEvent["persona"];
  eventType: EvidenceEvent["eventType"];
  title: string;
  description: string;
  timestamp: string;
  durationMinutes: number;
  source: EvidenceEvent["source"];
  evidenceReference: string;
  validationStatus: "validated" | "needs_review" | "suspicious";
  validationIssues: DemoValidationIssue[];
  createdAt: string;
  _label: "DEMO DATA - synthetic evidence record";
  _demoOnly: true;
}

export interface DemoDisclosure {
  id: string;
  candidateId: string;
  granteeId: string;
  evidenceIds: string[];
  includeCandidateName: boolean;
  includeOrganization: boolean;
  status: "active" | "revoked";
  createdAt: string;
  revokedAt: string | null;
  _label: "DEMO DATA - synthetic disclosure";
}

export interface DemoProofRecord {
  id: string;
  candidateId: string;
  actorId: string;
  keyId: string;
  status: "active" | "superseded" | "revoked";
  cryptoSchemaVersion: number;
  signatureAlgorithm: "Ed25519";
  canonicalization: "jcs-rfc8785-v1";
  digestAlgorithm: "sha-256";
  evidenceSchemaVersion: number;
  evidenceIds: string[];
  events: EvidenceEvent[];
  evidenceDigest: string;
  signedMessageDigest: string;
  proofArtifactDigest: string;
  signature: string;
  signedAt: string;
  createdAt: string;
  _label: "DEMO DATA - genuine Ed25519 proof";
}

export interface DemoAuditEvent {
  id: string;
  eventType:
    | "DEMO_SESSION_STARTED"
    | "DEMO_EVIDENCE_SUBMITTED"
    | "DEMO_PROOF_CREATED"
    | "DEMO_PROOF_VERIFIED"
    | "DEMO_PROOF_VERIFICATION_FAILED"
    | "DEMO_DISCLOSURE_CREATED"
    | "DEMO_DISCLOSURE_REVOKED";
  actorId: string;
  actorRole: DemoRole;
  targetId?: string;
  summary: string;
  timestamp: string;
  _label: "DEMO DATA - synthetic audit event";
}

export interface DemoVerificationReport {
  proofId: string;
  verified: boolean;
  cryptographicValidity: CryptoVerificationResult["status"];
  proofLifecycleStatus: DemoProofRecord["status"];
  evidenceCount: number;
  keyId: string;
  signatureAlgorithm: "Ed25519";
  evidenceDigest: string;
  signedMessageDigest: string;
  proofArtifactDigest: string;
  tamperedCheck: boolean;
  errorCode?: string;
  errorMessage?: string;
  assessments: CryptoVerificationResult["assessments"];
  verifiedAt: string;
  _label: "DEMO DATA - independent Ed25519 verification";
}
