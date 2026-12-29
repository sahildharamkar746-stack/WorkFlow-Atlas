import { canonicalizeToUtf8Bytes } from "@/lib/crypto/canonicalize";
import { computeEvidenceDigest, computeProofArtifactDigest, sha256Hex } from "@/lib/crypto/hash";
import type { KeyResolver } from "@/lib/crypto/key-resolver";
import { SigningBoundaryError, type SigningKeyBoundary } from "@/lib/crypto/signing-boundary";
import {
  buildSignedEvidenceMessageV1,
  normalizeEvidenceEventV1,
  verifyEvidenceProof,
} from "@/lib/crypto/verify";
import type { AuditRepository } from "@/lib/audit/repository";
import {
  ProofIdempotencyConflictError,
  type EvidenceReadPort,
  type ProofRepository,
} from "@/lib/proof/repository";
import type { AuthenticatedActor } from "@/types/auth";
import {
  CRYPTO_SCHEMA_VERSION,
  CRYPTO_VERIFIER_VERSION,
  EVIDENCE_PAYLOAD_SCHEMA_VERSION,
  MAX_PROOF_PAYLOAD_UTF8_BYTES,
  type CryptoVerificationInput,
  type CryptoVerificationResult,
} from "@/types/crypto";
import type { DisclosureAuthorizationPort } from "@/types/disclosure";
import type { EvidenceEvent } from "@/types/evidence";
import {
  PROOF_ORCHESTRATOR_VERSION,
  type CreateProofRequest,
  type ProofApiErrorCode,
  type ProofArtifact,
  type ProofTrustBoundaryNotice,
  type ProofVerificationReport,
  type VerifyStandaloneProofRequest,
  type VerifyStoredProofRequest,
} from "@/types/proof";

const CRYPTOGRAPHIC_VALIDITY_TRUST_BOUNDARY: ProofTrustBoundaryNotice = {
  establishesRealWorldIdentity: false,
  establishesFactualTruth: false,
  summary:
    "Cryptographic verification assesses payload integrity, Ed25519 signature validity, and key lifecycle state only. It does not establish real-world issuer identity, authorization, or factual truth of the underlying evidence.",
};

export class ProofOrchestrationError extends Error {
  readonly status: number;
  readonly code: ProofApiErrorCode;

  constructor(status: number, code: ProofApiErrorCode, message: string) {
    super(message);
    this.name = "ProofOrchestrationError";
    this.status = status;
    this.code = code;
  }
}

export interface ProofOrchestratorDependencies {
  proofRepository: ProofRepository;
  evidenceReader: EvidenceReadPort;
  keyResolver: KeyResolver;
  signingBoundary: SigningKeyBoundary;
  auditRepository: AuditRepository;
  disclosureAuthorizer: DisclosureAuthorizationPort;
  clock?: () => Date;
  reuseExistingActiveProof?: boolean;
}

export function buildProofVerificationReport(params: {
  proofId?: string;
  cryptoResult: CryptoVerificationResult;
}): ProofVerificationReport {
  const { proofId, cryptoResult } = params;
  const overallStatus = cryptoResult.status === "verified"
    ? "verified"
    : cryptoResult.status === "not_assessed"
      ? "not_run"
      : "failed";
  const integrityStatus = cryptoResult.assessments.payloadIntegrity === "verified"
    ? "verified"
    : cryptoResult.assessments.payloadIntegrity === "failed"
      ? "failed"
      : "not_run";
  const signatureStatus = cryptoResult.assessments.signatureMath === "verified"
    ? "verified"
    : cryptoResult.assessments.signatureMath === "failed"
      ? "failed"
      : "not_run";

  return {
    ...(proofId !== undefined ? { proofId } : {}),
    orchestratorVersion: PROOF_ORCHESTRATOR_VERSION,
    cryptoResult,
    cryptographicValidity: cryptoResult.status,
    issuerTrust: {
      status: "not_assessed",
      signerIdentity: "not_assessed",
      signerAuthorization: "not_assessed",
      timestampAuthenticity: "not_assessed",
      evidenceProvenance: "not_assessed",
    },
    trustBoundary: CRYPTOGRAPHIC_VALIDITY_TRUST_BOUNDARY,
    viewSummary: {
      proofId: proofId ?? null,
      overallStatus,
      evidenceDigest: cryptoResult.evidenceDigest ?? null,
      signedMessageDigest: cryptoResult.signedMessageDigest ?? null,
      proofArtifactDigest: cryptoResult.proofArtifactDigest ?? null,
      integrityStatus,
      signatureStatus,
      keyTrustStatus: cryptoResult.assessments.keyTrust,
      failureMessage: cryptoResult.verified ? null : (cryptoResult.errorMessage ?? "Proof verification failed"),
    },
  };
}

function computeProofRequestDigest(params: {
  candidateId: string;
  evidenceIds: readonly string[];
  evidenceDigest: string;
}): string {
  const bytes = canonicalizeToUtf8Bytes({
    candidateId: params.candidateId,
    evidenceIds: [...params.evidenceIds],
    evidenceDigest: params.evidenceDigest,
  });
  return sha256Hex(bytes);
}

function mapSigningBoundaryError(err: SigningBoundaryError): ProofOrchestrationError {
  switch (err.code) {
    case "SIGNING_NOT_CONFIGURED":
    case "KEY_NOT_FOUND":
    case "KEY_REVOKED":
    case "KEY_ROTATED":
    case "KEY_EXPIRED":
    case "KEY_NOT_YET_VALID":
    case "KEY_ALGORITHM_MISMATCH":
    case "KEY_MISMATCH":
    case "INVALID_PRIVATE_KEY":
      return new ProofOrchestrationError(
        503,
        "SIGNING_UNAVAILABLE",
        "Authorized signing key is unavailable or ineligible for signing",
      );
    default:
      return new ProofOrchestrationError(500, "INTERNAL_ERROR", "Proof signature generation failed");
  }
}

export class ProofOrchestrationService {
  private readonly proofRepository: ProofRepository;
  private readonly evidenceReader: EvidenceReadPort;
  private readonly keyResolver: KeyResolver;
  private readonly signingBoundary: SigningKeyBoundary;
  private readonly auditRepository: AuditRepository;
  private readonly disclosureAuthorizer: DisclosureAuthorizationPort;
  private readonly clock: () => Date;
  private readonly reuseExistingActiveProof: boolean;

  constructor(deps: ProofOrchestratorDependencies) {
    this.proofRepository = deps.proofRepository;
    this.evidenceReader = deps.evidenceReader;
    this.keyResolver = deps.keyResolver;
    this.signingBoundary = deps.signingBoundary;
    this.auditRepository = deps.auditRepository;
    this.disclosureAuthorizer = deps.disclosureAuthorizer;
    this.clock = deps.clock ?? (() => new Date());
    this.reuseExistingActiveProof = deps.reuseExistingActiveProof ?? true;
  }

  private async safeRecordAudit(input: Parameters<AuditRepository["record"]>[0]): Promise<void> {
    await this.auditRepository.record(input);
  }

  async createProof(params: {
    actor: AuthenticatedActor;
    idempotencyKey: string;
    request: CreateProofRequest;
  }): Promise<{ artifact: ProofArtifact; idempotentReplay: boolean }> {
    const { actor, idempotencyKey, request } = params;

    if (actor.role !== "candidate") {
      await this.safeRecordAudit({
        eventType: "PROOF_ACCESS_DENIED",
        actorId: actor.userId,
        actorRole: actor.role,
        candidateId: request.candidateId,
        evidenceIds: request.evidenceIds,
        errorCode: "FORBIDDEN",
        metadata: { operation: "createProof", reason: "role_not_candidate" },
      });
      throw new ProofOrchestrationError(403, "FORBIDDEN", "Only candidates may generate proofs for their evidence");
    }

    if (request.candidateId !== undefined && request.candidateId !== actor.userId) {
      await this.safeRecordAudit({
        eventType: "PROOF_ACCESS_DENIED",
        actorId: actor.userId,
        actorRole: actor.role,
        candidateId: request.candidateId,
        evidenceIds: request.evidenceIds,
        errorCode: "FORBIDDEN",
        metadata: { operation: "createProof", reason: "candidate_mismatch" },
      });
      throw new ProofOrchestrationError(403, "FORBIDDEN", "Cannot generate proof for another candidate");
    }

    const candidateId = actor.userId;

    const existingByIdem = await this.proofRepository.findByIdempotencyKey(candidateId, idempotencyKey);
    const ownedRecords = await this.evidenceReader.getEventsByIds(request.evidenceIds);
    const recordsById = new Map(ownedRecords.map((item) => [item.event.id, item]));

    const missingIds: string[] = [];
    const unauthorizedIds: string[] = [];
    const orderedEvents: EvidenceEvent[] = [];

    for (const id of request.evidenceIds) {
      const found = recordsById.get(id);
      if (!found) {
        missingIds.push(id);
        continue;
      }
      if (found.candidateId === null || found.candidateId !== candidateId) {
        unauthorizedIds.push(id);
        continue;
      }
      orderedEvents.push(found.event);
    }

    if (unauthorizedIds.length > 0) {
      await this.safeRecordAudit({
        eventType: "PROOF_ACCESS_DENIED",
        actorId: actor.userId,
        actorRole: actor.role,
        candidateId,
        evidenceIds: request.evidenceIds,
        errorCode: "FORBIDDEN",
        metadata: { operation: "createProof", reason: "evidence_ownership_failed" },
      });
      throw new ProofOrchestrationError(
        403,
        "FORBIDDEN",
        "One or more evidence records are not owned by the authenticated candidate",
      );
    }

    if (missingIds.length > 0) {
      await this.safeRecordAudit({
        eventType: "PROOF_GENERATION_FAILED",
        actorId: actor.userId,
        actorRole: actor.role,
        candidateId,
        evidenceIds: request.evidenceIds,
        errorCode: "NOT_FOUND",
        metadata: { operation: "createProof", missingCount: missingIds.length },
      });
      throw new ProofOrchestrationError(404, "NOT_FOUND", "One or more requested evidence records were not found");
    }

    let precomputedEvidenceDigest: string;
    try {
      const normalized = orderedEvents.map(normalizeEvidenceEventV1);
      const evidencePayloadBytes = canonicalizeToUtf8Bytes(
        {
          evidenceSchemaVersion: EVIDENCE_PAYLOAD_SCHEMA_VERSION,
          events: normalized,
        },
        { maxBytes: MAX_PROOF_PAYLOAD_UTF8_BYTES },
      );
      precomputedEvidenceDigest = computeEvidenceDigest(evidencePayloadBytes);
    } catch {
      await this.safeRecordAudit({
        eventType: "PROOF_GENERATION_FAILED",
        actorId: actor.userId,
        actorRole: actor.role,
        candidateId,
        evidenceIds: request.evidenceIds,
        errorCode: "INVALID_REQUEST",
      });
      throw new ProofOrchestrationError(400, "INVALID_REQUEST", "Evidence bundle cannot be canonicalized within bounds");
    }

    const requestDigest = computeProofRequestDigest({
      candidateId,
      evidenceIds: request.evidenceIds,
      evidenceDigest: precomputedEvidenceDigest,
    });

    if (existingByIdem) {
      if (existingByIdem.requestDigest !== requestDigest) {
        await this.safeRecordAudit({
          eventType: "PROOF_GENERATION_FAILED",
          actorId: actor.userId,
          actorRole: actor.role,
          proofId: existingByIdem.id,
          candidateId,
          evidenceIds: request.evidenceIds,
          evidenceDigest: precomputedEvidenceDigest,
          errorCode: "CONFLICT",
        });
        throw new ProofOrchestrationError(409, "CONFLICT", "Idempotency-Key conflicts with an earlier proof request");
      }
      await this.safeRecordAudit({
        eventType: "PROOF_GENERATION_REPLAYED",
        actorId: actor.userId,
        actorRole: actor.role,
        proofId: existingByIdem.id,
        candidateId,
        keyId: existingByIdem.keyId,
        evidenceIds: existingByIdem.evidenceIds,
        evidenceDigest: existingByIdem.evidenceDigest,
        signedMessageDigest: existingByIdem.signedMessageDigest,
        proofArtifactDigest: existingByIdem.proofArtifactDigest,
      });
      return { artifact: existingByIdem, idempotentReplay: true };
    }

    let activeKey: { keyId: string; algorithm: "Ed25519" };
    try {
      activeKey = await this.signingBoundary.getActiveKeyMetadata();
    } catch (err) {
      const mapped = err instanceof SigningBoundaryError
        ? mapSigningBoundaryError(err)
        : new ProofOrchestrationError(500, "INTERNAL_ERROR", "Signing boundary metadata lookup failed");
      await this.safeRecordAudit({
        eventType: "PROOF_GENERATION_FAILED",
        actorId: actor.userId,
        actorRole: actor.role,
        candidateId,
        evidenceIds: request.evidenceIds,
        evidenceDigest: precomputedEvidenceDigest,
        errorCode: err instanceof SigningBoundaryError ? err.code : mapped.code,
        metadata: { operation: "getActiveKeyMetadata" },
      });
      throw mapped;
    }

    if (this.reuseExistingActiveProof) {
      const existingActive = await this.proofRepository.findActiveByRequestDigest({
        candidateId,
        keyId: activeKey.keyId,
        requestDigest,
      });
      if (existingActive) {
        await this.safeRecordAudit({
          eventType: "PROOF_GENERATION_REPLAYED",
          actorId: actor.userId,
          actorRole: actor.role,
          proofId: existingActive.id,
          candidateId,
          keyId: existingActive.keyId,
          evidenceIds: existingActive.evidenceIds,
          evidenceDigest: existingActive.evidenceDigest,
          signedMessageDigest: existingActive.signedMessageDigest,
          proofArtifactDigest: existingActive.proofArtifactDigest,
          metadata: { deduplicatedByDigest: true },
        });
        return { artifact: existingActive, idempotentReplay: true };
      }
    }

    let built: ReturnType<typeof buildSignedEvidenceMessageV1>;
    try {
      built = buildSignedEvidenceMessageV1({
        keyId: activeKey.keyId,
        evidenceIds: request.evidenceIds,
        events: orderedEvents,
      });
    } catch {
      await this.safeRecordAudit({
        eventType: "PROOF_GENERATION_FAILED",
        actorId: actor.userId,
        actorRole: actor.role,
        candidateId,
        keyId: activeKey.keyId,
        evidenceIds: request.evidenceIds,
        errorCode: "INVALID_REQUEST",
      });
      throw new ProofOrchestrationError(400, "INVALID_REQUEST", "Evidence bundle cannot be canonicalized within bounds");
    }

    let signed: Awaited<ReturnType<SigningKeyBoundary["signMessage"]>>;
    try {
      signed = await this.signingBoundary.signMessage({
        keyId: activeKey.keyId,
        signedMessageBytes: built.signedMessageBytes,
      });
    } catch (err) {
      const mapped = err instanceof SigningBoundaryError
        ? mapSigningBoundaryError(err)
        : new ProofOrchestrationError(500, "INTERNAL_ERROR", "Signing operation failed");
      await this.safeRecordAudit({
        eventType: "PROOF_GENERATION_FAILED",
        actorId: actor.userId,
        actorRole: actor.role,
        candidateId,
        keyId: activeKey.keyId,
        evidenceIds: request.evidenceIds,
        evidenceDigest: built.evidenceDigest,
        signedMessageDigest: built.signedMessageDigest,
        errorCode: err instanceof SigningBoundaryError ? err.code : mapped.code,
      });
      throw mapped;
    }

    const proofArtifactDigest = computeProofArtifactDigest(
      built.signedMessageBytes,
      Buffer.from(signed.signature, "base64url"),
    );

    const selfVerification = await verifyEvidenceProof(
      {
        cryptoSchemaVersion: CRYPTO_SCHEMA_VERSION,
        signatureAlgorithm: "Ed25519",
        canonicalization: "jcs-rfc8785-v1",
        digestAlgorithm: "sha-256",
        keyId: signed.keyId,
        evidenceSchemaVersion: EVIDENCE_PAYLOAD_SCHEMA_VERSION,
        evidenceIds: request.evidenceIds,
        events: orderedEvents,
        expectedEvidenceIds: request.evidenceIds,
        expectedEvidenceDigest: built.evidenceDigest,
        signature: signed.signature,
      },
      {
        keyResolver: this.keyResolver,
        context: "ingestion",
        clock: this.clock,
      },
    );

    if (!selfVerification.verified) {
      await this.safeRecordAudit({
        eventType: "PROOF_GENERATION_FAILED",
        actorId: actor.userId,
        actorRole: actor.role,
        candidateId,
        keyId: signed.keyId,
        verificationContext: "ingestion",
        verificationStatus: selfVerification.status,
        errorCode: selfVerification.errorCode ?? "SELF_VERIFICATION_FAILED",
        evidenceIds: request.evidenceIds,
        evidenceDigest: built.evidenceDigest,
        signedMessageDigest: built.signedMessageDigest,
        proofArtifactDigest,
      });
      throw new ProofOrchestrationError(
        503,
        "SIGNING_UNAVAILABLE",
        "Generated proof failed pre-persistence cryptographic verification",
      );
    }

    let persisted: { artifact: ProofArtifact; idempotentReplay: boolean };
    try {
      persisted = await this.proofRepository.createProof({
        candidateId,
        actorId: actor.userId,
        cryptoSchemaVersion: CRYPTO_SCHEMA_VERSION,
        signatureAlgorithm: "Ed25519",
        canonicalization: "jcs-rfc8785-v1",
        digestAlgorithm: "sha-256",
        keyId: signed.keyId,
        evidenceSchemaVersion: EVIDENCE_PAYLOAD_SCHEMA_VERSION,
        evidenceIds: [...request.evidenceIds],
        evidenceDigest: built.evidenceDigest,
        signedMessageDigest: built.signedMessageDigest,
        proofArtifactDigest,
        signature: signed.signature,
        idempotencyKey,
        requestDigest,
        status: "active",
      });
    } catch (err) {
      if (err instanceof ProofIdempotencyConflictError) {
        await this.safeRecordAudit({
          eventType: "PROOF_GENERATION_FAILED",
          actorId: actor.userId,
          actorRole: actor.role,
          candidateId,
          keyId: signed.keyId,
          evidenceIds: request.evidenceIds,
          evidenceDigest: built.evidenceDigest,
          errorCode: "CONFLICT",
        });
        throw new ProofOrchestrationError(409, "CONFLICT", err.message);
      }
      throw err;
    }

    await this.safeRecordAudit({
      eventType: persisted.idempotentReplay ? "PROOF_GENERATION_REPLAYED" : "PROOF_GENERATED",
      actorId: actor.userId,
      actorRole: actor.role,
      proofId: persisted.artifact.id,
      candidateId,
      keyId: persisted.artifact.keyId,
      verificationContext: "ingestion",
      verificationStatus: "verified",
      evidenceIds: persisted.artifact.evidenceIds,
      evidenceDigest: persisted.artifact.evidenceDigest,
      signedMessageDigest: persisted.artifact.signedMessageDigest,
      proofArtifactDigest: persisted.artifact.proofArtifactDigest,
      trustedAnchorRecordedAt: persisted.artifact.verifiedAt,
    });

    return persisted;
  }

  private async authorizeProofRead(params: {
    actor: AuthenticatedActor;
    proof: ProofArtifact;
    disclosureId?: string;
    operation: string;
  }): Promise<void> {
    const { actor, proof, disclosureId, operation } = params;

    if (actor.role === "candidate") {
      if (proof.candidateId !== actor.userId || disclosureId !== undefined) {
        await this.safeRecordAudit({
          eventType: "PROOF_ACCESS_DENIED",
          actorId: actor.userId,
          actorRole: actor.role,
          proofId: proof.id,
          candidateId: proof.candidateId,
          disclosureId,
          evidenceIds: proof.evidenceIds,
          errorCode: "FORBIDDEN",
          metadata: { operation },
        });
        throw new ProofOrchestrationError(403, "FORBIDDEN", "You are not authorized to access this proof");
      }
      return;
    }

    if (actor.role === "employer") {
      if (!disclosureId) {
        await this.safeRecordAudit({
          eventType: "PROOF_ACCESS_DENIED",
          actorId: actor.userId,
          actorRole: actor.role,
          proofId: proof.id,
          candidateId: proof.candidateId,
          evidenceIds: proof.evidenceIds,
          errorCode: "FORBIDDEN",
          metadata: { operation, reason: "missing_disclosure_id" },
        });
        throw new ProofOrchestrationError(403, "FORBIDDEN", "An authorized disclosureId is required for employer access");
      }

      const decision = await this.disclosureAuthorizer.authorizeProofAccess({
        disclosureId,
        employerUserId: actor.userId,
        proofCandidateId: proof.candidateId,
        proofEvidenceIds: proof.evidenceIds,
        now: this.clock(),
      });

      if (!decision.authorized) {
        await this.safeRecordAudit({
          eventType: "PROOF_ACCESS_DENIED",
          actorId: actor.userId,
          actorRole: actor.role,
          proofId: proof.id,
          candidateId: proof.candidateId,
          disclosureId,
          evidenceIds: proof.evidenceIds,
          errorCode: decision.reasonCode ?? "FORBIDDEN",
          metadata: { operation },
        });
        throw new ProofOrchestrationError(
          403,
          "FORBIDDEN",
          "Employer is not authorized to access unshared or revoked evidence proof",
        );
      }
      return;
    }

    await this.safeRecordAudit({
      eventType: "PROOF_ACCESS_DENIED",
      actorId: actor.userId,
      actorRole: actor.role,
      proofId: proof.id,
      candidateId: proof.candidateId,
      disclosureId,
      evidenceIds: proof.evidenceIds,
      errorCode: "FORBIDDEN",
      metadata: { operation, reason: "unsupported_role_without_grant" },
    });
    throw new ProofOrchestrationError(403, "FORBIDDEN", "Actor role is not authorized to access this proof");
  }

  async getProof(params: {
    actor: AuthenticatedActor;
    proofId: string;
    disclosureId?: string;
  }): Promise<ProofArtifact> {
    const proof = await this.proofRepository.getById(params.proofId);
    if (!proof) {
      throw new ProofOrchestrationError(404, "NOT_FOUND", "Proof not found");
    }
    await this.authorizeProofRead({
      actor: params.actor,
      proof,
      disclosureId: params.disclosureId,
      operation: "getProof",
    });
    return proof;
  }

  async listProofs(params: {
    actor: AuthenticatedActor;
    limit: number;
    offset: number;
    disclosureId?: string;
  }): Promise<{ data: ProofArtifact[]; total: number }> {
    const { actor, limit, offset, disclosureId } = params;

    if (actor.role === "candidate") {
      if (disclosureId !== undefined) {
        throw new ProofOrchestrationError(403, "FORBIDDEN", "Candidate listing does not accept disclosureId");
      }
      return this.proofRepository.listByCandidate({
        candidateId: actor.userId,
        limit,
        offset,
      });
    }

    if (actor.role === "employer") {
      if (!disclosureId) {
        throw new ProofOrchestrationError(403, "FORBIDDEN", "Employer proof listing requires an authorized disclosureId");
      }
      const decision = await this.disclosureAuthorizer.authorizeDisclosureRead({
        disclosureId,
        employerUserId: actor.userId,
        now: this.clock(),
      });
      if (!decision.authorized || !decision.disclosure) {
        await this.safeRecordAudit({
          eventType: "PROOF_ACCESS_DENIED",
          actorId: actor.userId,
          actorRole: actor.role,
          disclosureId,
          evidenceIds: [],
          errorCode: decision.reasonCode ?? "FORBIDDEN",
          metadata: { operation: "listProofs" },
        });
        throw new ProofOrchestrationError(
          403,
          "FORBIDDEN",
          "Employer is not authorized to list proofs for this disclosure",
        );
      }
      return this.proofRepository.listForSharedEvidence({
        candidateId: decision.disclosure.candidateId,
        sharedEvidenceIds: decision.disclosure.evidenceIds,
        limit,
        offset,
      });
    }

    throw new ProofOrchestrationError(403, "FORBIDDEN", "Actor role is not authorized to list proofs");
  }

  async verifyStoredProof(params: {
    actor: AuthenticatedActor;
    proofId: string;
    options?: VerifyStoredProofRequest;
  }): Promise<ProofVerificationReport> {
    const { actor, proofId, options } = params;
    const proof = await this.proofRepository.getById(proofId);
    if (!proof) {
      throw new ProofOrchestrationError(404, "NOT_FOUND", "Proof not found");
    }

    await this.authorizeProofRead({
      actor,
      proof,
      disclosureId: options?.disclosureId,
      operation: "verifyStoredProof",
    });

    const ownedRecords = await this.evidenceReader.getEventsByIds(proof.evidenceIds);
    const byId = new Map(ownedRecords.map((item) => [item.event.id, item]));
    const orderedEvents: EvidenceEvent[] = [];
    for (const id of proof.evidenceIds) {
      const found = byId.get(id);
      if (found) {
        orderedEvents.push(found.event);
      }
    }

    let cryptoResult: CryptoVerificationResult;
    if (orderedEvents.length === 0) {
      const evaluatedAt = this.clock().toISOString();
      cryptoResult = {
        cryptoSchemaVersion: CRYPTO_SCHEMA_VERSION,
        verifierVersion: CRYPTO_VERIFIER_VERSION,
        verified: false,
        status: "invalid",
        errorCode: "REFERENCE_MISMATCH",
        errorMessage: "Persisted evidence records linked to this proof are missing",
        verificationContext: "historical_audit",
        evaluatedAt,
        trustedAnchorRecordedAt: proof.verifiedAt,
        keyId: proof.keyId,
        signatureAlgorithm: proof.signatureAlgorithm,
        canonicalization: proof.canonicalization,
        assessments: {
          payloadIntegrity: "failed",
          signatureMath: "not_assessed",
          keyTrust: "not_assessed",
          signerIdentity: "not_assessed",
          signerAuthorization: "not_assessed",
          timestampAuthenticity: "not_assessed",
          evidenceProvenance: "not_assessed",
        },
      };
    } else {
      const verificationInput: CryptoVerificationInput = {
        cryptoSchemaVersion: proof.cryptoSchemaVersion,
        signatureAlgorithm: proof.signatureAlgorithm,
        canonicalization: proof.canonicalization,
        digestAlgorithm: proof.digestAlgorithm,
        keyId: proof.keyId,
        evidenceSchemaVersion: proof.evidenceSchemaVersion,
        evidenceIds: [...proof.evidenceIds],
        events: orderedEvents,
        expectedEvidenceIds: options?.expectedEvidenceIds ?? [...proof.evidenceIds],
        expectedEvidenceDigest: options?.expectedEvidenceDigest ?? proof.evidenceDigest,
        signature: proof.signature,
      };

      cryptoResult = await verifyEvidenceProof(verificationInput, {
        keyResolver: this.keyResolver,
        context: "historical_audit",
        clock: this.clock,
        trustedAnchor: { source: "db_verified_at", recordedAt: proof.verifiedAt },
        allowHistoricalPreRevocationForNonCompromise:
          options?.allowHistoricalPreRevocationForNonCompromise ?? false,
      });
    }

    await this.safeRecordAudit({
      eventType: cryptoResult.verified ? "PROOF_VERIFIED" : "PROOF_VERIFICATION_FAILED",
      actorId: actor.userId,
      actorRole: actor.role,
      proofId: proof.id,
      candidateId: proof.candidateId,
      disclosureId: options?.disclosureId,
      keyId: proof.keyId,
      verificationContext: cryptoResult.verificationContext,
      verificationStatus: cryptoResult.status,
      errorCode: cryptoResult.errorCode,
      evidenceIds: proof.evidenceIds,
      evidenceDigest: cryptoResult.evidenceDigest ?? proof.evidenceDigest,
      signedMessageDigest: cryptoResult.signedMessageDigest ?? proof.signedMessageDigest,
      proofArtifactDigest: cryptoResult.proofArtifactDigest ?? proof.proofArtifactDigest,
      trustedAnchorRecordedAt: proof.verifiedAt,
    });

    return buildProofVerificationReport({ proofId: proof.id, cryptoResult });
  }

  async verifyStandaloneProof(params: {
    actor: AuthenticatedActor;
    request: VerifyStandaloneProofRequest;
  }): Promise<ProofVerificationReport> {
    const { actor, request } = params;

    if (actor.role === "employer" && request.disclosureId !== undefined) {
      const idsForGrant = request.evidenceIds;
      const decision = await this.disclosureAuthorizer.authorizeProofAccess({
        disclosureId: request.disclosureId,
        employerUserId: actor.userId,
        proofEvidenceIds: idsForGrant,
        now: this.clock(),
      });
      if (!decision.authorized) {
        await this.safeRecordAudit({
          eventType: "PROOF_ACCESS_DENIED",
          actorId: actor.userId,
          actorRole: actor.role,
          disclosureId: request.disclosureId,
          evidenceIds: idsForGrant,
          errorCode: decision.reasonCode ?? "FORBIDDEN",
          metadata: { operation: "verifyStandaloneProof" },
        });
        throw new ProofOrchestrationError(403, "FORBIDDEN", "Employer disclosure authorization failed");
      }
    }

    const cryptoInput = {
      cryptoSchemaVersion: request.cryptoSchemaVersion,
      signatureAlgorithm: request.signatureAlgorithm,
      canonicalization: request.canonicalization,
      digestAlgorithm: request.digestAlgorithm,
      keyId: request.keyId,
      evidenceSchemaVersion: request.evidenceSchemaVersion,
      evidenceIds: request.evidenceIds,
      events: request.events,
      ...(request.expectedEvidenceIds !== undefined ? { expectedEvidenceIds: request.expectedEvidenceIds } : {}),
      ...(request.expectedEvidenceDigest !== undefined ? { expectedEvidenceDigest: request.expectedEvidenceDigest } : {}),
      signature: request.signature,
      ...(request.claimedSignedAt !== undefined ? { claimedSignedAt: request.claimedSignedAt } : {}),
    } as unknown as CryptoVerificationInput;

    const cryptoResult = await verifyEvidenceProof(cryptoInput, {
      keyResolver: this.keyResolver,
      context: "ingestion",
      clock: this.clock,
      allowRotatedDuringGrace: request.allowRotatedDuringGrace ?? false,
    });

    await this.safeRecordAudit({
      eventType: cryptoResult.verified ? "PROOF_VERIFIED" : "PROOF_VERIFICATION_FAILED",
      actorId: actor.userId,
      actorRole: actor.role,
      disclosureId: request.disclosureId,
      keyId: cryptoResult.keyId ?? request.keyId,
      verificationContext: cryptoResult.verificationContext,
      verificationStatus: cryptoResult.status,
      errorCode: cryptoResult.errorCode,
      evidenceIds: request.evidenceIds,
      evidenceDigest: cryptoResult.evidenceDigest,
      signedMessageDigest: cryptoResult.signedMessageDigest,
      proofArtifactDigest: cryptoResult.proofArtifactDigest,
    });

    return buildProofVerificationReport({ cryptoResult });
  }
}
