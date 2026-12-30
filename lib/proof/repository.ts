import { randomUUID } from "node:crypto";
import type { ApiErrorCode } from "@/types/api-error";
import type { EvidenceEvent } from "@/types/evidence";
import type { ProofArtifact, ProofArtifactStatus, ProofLifecycleTargetStatus } from "@/types/proof";

export class ProofIdempotencyConflictError extends Error {
  constructor(message = "Idempotency-Key has already been used for a different proof payload") {
    super(message);
    this.name = "ProofIdempotencyConflictError";
  }
}

export class ProofPersistenceError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;

  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.name = "ProofPersistenceError";
    this.status = status;
    this.code = code;
  }
}

export interface CreateProofArtifactInput {
  candidateId: string;
  actorId: string;
  cryptoSchemaVersion: 1;
  signatureAlgorithm: "Ed25519";
  canonicalization: "jcs-rfc8785-v1";
  digestAlgorithm: "sha-256";
  keyId: string;
  evidenceSchemaVersion: 1;
  evidenceIds: string[];
  evidenceDigest: string;
  signedMessageDigest: string;
  proofArtifactDigest: string;
  signature: string;
  idempotencyKey: string;
  requestDigest: string;
  status: ProofArtifactStatus;
}

export interface ProofCreateResult {
  artifact: ProofArtifact;
  idempotentReplay: boolean;
}

export interface TransitionProofStatusInput {
  proofId: string;
  candidateId: string;
  actorId: string;
  actorRole: "candidate";
  targetStatus: ProofLifecycleTargetStatus;
  reason?: string;
}

export interface ProofTransitionResult {
  artifact: ProofArtifact;
  previousStatus: ProofArtifactStatus;
  auditRecorded: boolean;
}

export interface ProofRepository {
  findByIdempotencyKey(candidateId: string, idempotencyKey: string): Promise<ProofArtifact | null>;
  findActiveByRequestDigest(params: {
    candidateId: string;
    keyId: string;
    requestDigest: string;
  }): Promise<ProofArtifact | null>;
  createProof(input: CreateProofArtifactInput): Promise<ProofCreateResult>;
  getById(proofId: string): Promise<ProofArtifact | null>;
  listByCandidate(params: {
    candidateId: string;
    limit: number;
    offset: number;
  }): Promise<{ data: ProofArtifact[]; total: number }>;
  listForSharedEvidence(params: {
    candidateId: string;
    sharedEvidenceIds: readonly string[];
    limit: number;
    offset: number;
  }): Promise<{ data: ProofArtifact[]; total: number }>;
  transitionStatus(input: TransitionProofStatusInput): Promise<ProofTransitionResult>;
}

export interface OwnedEvidenceRecord {
  event: EvidenceEvent;
  /** Nullable until Member 3 backfills candidate ownership on legacy rows. */
  candidateId: string | null;
}

export interface EvidenceReadPort {
  getEventsByIds(ids: readonly string[]): Promise<OwnedEvidenceRecord[]>;
}

function cloneArtifact(artifact: ProofArtifact): ProofArtifact {
  return {
    ...artifact,
    evidenceIds: [...artifact.evidenceIds],
  };
}

export class InMemoryProofRepository implements ProofRepository {
  private readonly proofsById = new Map<string, ProofArtifact>();
  private readonly idempotencyIndex = new Map<string, string>();
  private readonly clock: () => Date;

  constructor(clock: () => Date = () => new Date()) {
    this.clock = clock;
  }

  private idempotencyMapKey(candidateId: string, idempotencyKey: string): string {
    return `${candidateId}:${idempotencyKey}`;
  }

  async findByIdempotencyKey(candidateId: string, idempotencyKey: string): Promise<ProofArtifact | null> {
    const existingId = this.idempotencyIndex.get(this.idempotencyMapKey(candidateId, idempotencyKey));
    if (!existingId) return null;
    const found = this.proofsById.get(existingId);
    return found ? cloneArtifact(found) : null;
  }

  async findActiveByRequestDigest(params: {
    candidateId: string;
    keyId: string;
    requestDigest: string;
  }): Promise<ProofArtifact | null> {
    for (const proof of this.proofsById.values()) {
      if (
        proof.candidateId === params.candidateId &&
        proof.keyId === params.keyId &&
        proof.requestDigest === params.requestDigest &&
        proof.status === "active"
      ) {
        return cloneArtifact(proof);
      }
    }
    return null;
  }

  async createProof(input: CreateProofArtifactInput): Promise<ProofCreateResult> {
    const key = this.idempotencyMapKey(input.candidateId, input.idempotencyKey);
    const existingId = this.idempotencyIndex.get(key);
    if (existingId) {
      const existing = this.proofsById.get(existingId);
      if (existing) {
        if (existing.requestDigest !== input.requestDigest) {
          throw new ProofIdempotencyConflictError();
        }
        return { artifact: cloneArtifact(existing), idempotentReplay: true };
      }
    }

    const nowIso = this.clock().toISOString();
    const artifact: ProofArtifact = {
      id: randomUUID(),
      ...input,
      evidenceIds: [...input.evidenceIds],
      verifiedAt: nowIso,
      createdAt: nowIso,
    };

    this.proofsById.set(artifact.id, artifact);
    this.idempotencyIndex.set(key, artifact.id);
    return { artifact: cloneArtifact(artifact), idempotentReplay: false };
  }

  async transitionStatus(input: TransitionProofStatusInput): Promise<ProofTransitionResult> {
    if (input.actorRole === "candidate" && input.actorId !== input.candidateId) {
      throw new ProofPersistenceError(403, "FORBIDDEN", "Candidate ownership is required");
    }

    const existing = this.proofsById.get(input.proofId);
    if (!existing || existing.candidateId !== input.candidateId) {
      throw new ProofPersistenceError(404, "NOT_FOUND", "Proof not found");
    }

    if (existing.status === "revoked") {
      throw new ProofPersistenceError(409, "CONFLICT", "Revoked proofs are terminal and cannot transition");
    }

    const allowed =
      (existing.status === "active" && (input.targetStatus === "superseded" || input.targetStatus === "revoked")) ||
      (existing.status === "superseded" && input.targetStatus === "revoked");

    if (!allowed) {
      throw new ProofPersistenceError(
        409,
        "CONFLICT",
        `Cannot transition proof from ${existing.status} to ${input.targetStatus}`,
      );
    }

    const updated: ProofArtifact = {
      ...existing,
      evidenceIds: [...existing.evidenceIds],
      status: input.targetStatus,
    };
    this.proofsById.set(existing.id, updated);

    return {
      artifact: cloneArtifact(updated),
      previousStatus: existing.status,
      auditRecorded: false,
    };
  }

  async getById(proofId: string): Promise<ProofArtifact | null> {
    const found = this.proofsById.get(proofId);
    return found ? cloneArtifact(found) : null;
  }

  async listByCandidate(params: {
    candidateId: string;
    limit: number;
    offset: number;
  }): Promise<{ data: ProofArtifact[]; total: number }> {
    const matching = Array.from(this.proofsById.values())
      .filter((proof) => proof.candidateId === params.candidateId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));

    return {
      data: matching.slice(params.offset, params.offset + params.limit).map(cloneArtifact),
      total: matching.length,
    };
  }

  async listForSharedEvidence(params: {
    candidateId: string;
    sharedEvidenceIds: readonly string[];
    limit: number;
    offset: number;
  }): Promise<{ data: ProofArtifact[]; total: number }> {
    const sharedSet = new Set(params.sharedEvidenceIds);
    const matching = Array.from(this.proofsById.values())
      .filter(
        (proof) =>
          proof.candidateId === params.candidateId &&
          proof.status === "active" &&
          proof.evidenceIds.length > 0 &&
          proof.evidenceIds.every((id) => sharedSet.has(id)),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));

    return {
      data: matching.slice(params.offset, params.offset + params.limit).map(cloneArtifact),
      total: matching.length,
    };
  }
}
