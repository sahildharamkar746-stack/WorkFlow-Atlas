import type { EvidenceEvent, Persona } from "./evidence";

export const CRYPTO_SCHEMA_VERSION = 1 as const;
export const EVIDENCE_PAYLOAD_SCHEMA_VERSION = 1 as const;
export const CRYPTO_VERIFIER_VERSION = "crypto-verifier-v1" as const;

export const MAX_PROOF_EVENTS = 1000 as const;
export const MAX_PROOF_PAYLOAD_UTF8_BYTES = 1024 * 1024;
export const MAX_PROOF_ENVELOPE_OVERHEAD_UTF8_BYTES = 64 * 1024;
export const MAX_PROOF_ENVELOPE_UTF8_BYTES =
  MAX_PROOF_PAYLOAD_UTF8_BYTES + MAX_PROOF_ENVELOPE_OVERHEAD_UTF8_BYTES;

export const PROOF_MESSAGE_DOMAIN_SEPARATOR = "WorkFlow-Atlas:EvidenceProof:v1\n" as const;
export const PROOF_ARTIFACT_DOMAIN_SEPARATOR = "WorkFlow-Atlas:ProofArtifact:v1\n" as const;

export type CryptoSignatureAlgorithm = "Ed25519";
export type CryptoDigestAlgorithm = "sha-256";
export type CanonicalizationScheme = "jcs-rfc8785-v1";

export type CryptoVerificationStatus =
  | "verified"
  | "invalid"
  | "unknown_or_untrusted"
  | "not_assessed"
  | "verification_error";

export type DimensionAssessment = "verified" | "failed" | "not_assessed";
export type KeyTrustAssessment = "trusted" | "untrusted" | "unknown" | "not_assessed";

export type InvalidCryptoErrorCode =
  | "DIGEST_MISMATCH"
  | "REFERENCE_MISMATCH"
  | "INVALID_SIGNATURE";

export type UntrustedCryptoErrorCode =
  | "KEY_NOT_FOUND"
  | "KEY_REVOKED"
  | "KEY_EXPIRED"
  | "KEY_ROTATED"
  | "KEY_NOT_YET_VALID"
  | "KEY_ALGORITHM_MISMATCH"
  | "HISTORICAL_TIME_UNAVAILABLE"
  | "UNSUPPORTED_ALGORITHM";

export type NotAssessedCryptoErrorCode = "PROOF_ABSENT";

export type VerificationErrorCode =
  | "INVALID_INPUT"
  | "UNSUPPORTED_VERSION"
  | "INTERNAL_CRYPTO_ERROR";

export type CryptoErrorCode =
  | InvalidCryptoErrorCode
  | UntrustedCryptoErrorCode
  | NotAssessedCryptoErrorCode
  | VerificationErrorCode;

export type VerificationContext = "ingestion" | "historical_audit";

export type KeyLifecycleState = "active" | "rotated" | "expired" | "revoked";
export type ObservedKeyState = KeyLifecycleState | "not_yet_valid" | "unknown";
export type RevocationReason = "compromise" | "superseded" | "cessation" | "unspecified";

/**
 * Authoritative record-existence anchor for historical key-window evaluation.
 * A database verified_at timestamp indicates when a server record was persisted;
 * it does NOT establish original evidence creation time or signature-generation time.
 */
export interface TrustedAnchor {
  source: "db_verified_at";
  recordedAt: string;
}

export interface NormalizedEvidencePayloadV1 {
  id: string;
  persona: Persona;
  eventType: EvidenceEvent["eventType"];
  title: string;
  description: string;
  timestamp: string;
  durationMinutes: number;
  source: EvidenceEvent["source"];
  evidenceReference: string;
}

export interface SigningEnvelopeV1 {
  cryptoSchemaVersion: typeof CRYPTO_SCHEMA_VERSION;
  signatureAlgorithm: CryptoSignatureAlgorithm;
  canonicalization: CanonicalizationScheme;
  digestAlgorithm: CryptoDigestAlgorithm;
  keyId: string;
  evidenceSchemaVersion: typeof EVIDENCE_PAYLOAD_SCHEMA_VERSION;
  evidenceIds: string[];
  evidenceHash: string;
  events: NormalizedEvidencePayloadV1[];
}

export interface CryptoVerificationInput {
  cryptoSchemaVersion: number;
  signatureAlgorithm: string;
  canonicalization: string;
  digestAlgorithm: string;
  keyId: string;
  evidenceSchemaVersion: number;
  evidenceIds: string[];
  events: EvidenceEvent[];
  /** Optional caller-supplied IDs that the proof's evidenceIds must match in exact order. */
  expectedEvidenceIds?: string[];
  /** Optional expected lowercase hex SHA-256 digest of the canonical evidence payload bundle. */
  expectedEvidenceDigest?: string;
  /** Unpadded base64url-encoded 64-byte raw PureEdDSA (Ed25519) signature over M. */
  signature: string;
  /** Untrusted informational claim; validated structurally if provided, never used for key lifecycle checks. */
  claimedSignedAt?: string;
}

export interface CryptoAssessments {
  payloadIntegrity: DimensionAssessment;
  signatureMath: DimensionAssessment;
  keyTrust: KeyTrustAssessment;
  signerIdentity: DimensionAssessment;
  signerAuthorization: DimensionAssessment;
  /** Remains "not_assessed" unless an independent cryptographic timestamp claim is established. */
  timestampAuthenticity: DimensionAssessment;
  evidenceProvenance: DimensionAssessment;
}

export interface CryptoVerificationResult {
  cryptoSchemaVersion: typeof CRYPTO_SCHEMA_VERSION;
  verifierVersion: typeof CRYPTO_VERIFIER_VERSION;
  /** Strict invariant: true if and only if status === "verified". */
  verified: boolean;
  status: CryptoVerificationStatus;
  errorCode?: CryptoErrorCode;
  errorMessage?: string;
  verificationContext: VerificationContext;
  evaluatedAt: string;
  /** Server anchor timestamp used for historical key-window check; does not verify timestampAuthenticity. */
  trustedAnchorRecordedAt?: string;
  /** Lowercase hex SHA-256 digest of canonical { evidenceSchemaVersion, events }. */
  evidenceDigest?: string;
  /** Lowercase hex SHA-256 digest of the domain-separated signed message bytes M. */
  signedMessageDigest?: string;
  /** Lowercase hex SHA-256 digest of PROOF_ARTIFACT_DOMAIN_SEPARATOR || M || signatureBytes. */
  proofArtifactDigest?: string;
  keyId?: string;
  keyStateObserved?: ObservedKeyState;
  signatureAlgorithm?: CryptoSignatureAlgorithm;
  canonicalization?: CanonicalizationScheme;
  assessments: CryptoAssessments;
}
