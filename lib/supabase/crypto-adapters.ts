import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuditRepository } from "@/lib/audit/repository";
import { buildSafeAuditEvent } from "@/lib/audit/repository";
import { constantTimeEqualSha256Hex } from "@/lib/crypto/hash";
import { KeyRegistryError, validatePublicKeyRecord } from "@/lib/crypto/key-registry";
import type { EncodedPublicKey, KeyRecord, KeyResolver } from "@/lib/crypto/key-resolver";
import type { DisclosureRepository } from "@/lib/disclosure/authorization";
import {
  ProofIdempotencyConflictError,
  ProofPersistenceError,
  type CreateProofArtifactInput,
  type EvidenceReadPort,
  type OwnedEvidenceRecord,
  type ProofCreateResult,
  type ProofRepository,
  type ProofTransitionResult,
  type TransitionProofStatusInput,
} from "@/lib/proof/repository";
import { toEvidenceEvent } from "@/lib/evidence/repository";
import type { EvidenceRow } from "@/lib/supabase/server";
import type { CreateProofAuditEventInput, ProofAuditEvent } from "@/types/audit";
import type { KeyLifecycleState, RevocationReason } from "@/types/crypto";
import type { DisclosureGrant, DisclosureStatus } from "@/types/disclosure";
import type { ProofArtifact, ProofArtifactStatus } from "@/types/proof";

export interface CryptoSigningKeyRow {
  key_id: string;
  algorithm: string;
  public_key_format: "spki-pem" | "spki-der-base64";
  public_key_pem: string | null;
  public_key_der_base64: string | null;
  status: KeyLifecycleState;
  not_before: string;
  not_after: string | null;
  rotated_at: string | null;
  grace_until: string | null;
  revoked_at: string | null;
  revocation_reason: RevocationReason | null;
}

export interface ProofRow {
  id: string;
  candidate_id: string;
  actor_id: string;
  crypto_schema_version: 1;
  signature_algorithm: "Ed25519";
  canonicalization: "jcs-rfc8785-v1";
  digest_algorithm: "sha-256";
  key_id: string;
  evidence_schema_version: 1;
  evidence_ids: string[];
  evidence_digest: string;
  signed_message_digest: string;
  proof_artifact_digest: string;
  signature: string;
  verified_at: string;
  idempotency_key: string;
  request_digest: string;
  status: ProofArtifactStatus;
  created_at: string;
}

export interface DisclosureRow {
  id: string;
  candidate_id: string;
  grantee_id: string;
  evidence_ids: string[];
  include_candidate_name: boolean;
  include_organization: boolean;
  status: DisclosureStatus;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
}

type UntypedSupabaseClient = SupabaseClient<any, any, any>;

function toIsoStringStrict(value: string): string {
  return new Date(value).toISOString();
}

export function mapKeyRowToKeyRecord(row: CryptoSigningKeyRow): KeyRecord {
  let publicKey: EncodedPublicKey;
  if (row.public_key_format === "spki-pem" && typeof row.public_key_pem === "string") {
    publicKey = { format: "spki-pem", key: row.public_key_pem };
  } else if (row.public_key_format === "spki-der-base64" && typeof row.public_key_der_base64 === "string") {
    publicKey = { format: "spki-der", key: new Uint8Array(Buffer.from(row.public_key_der_base64, "base64")) };
  } else {
    throw new KeyRegistryError("INVALID_KEY_RECORD", "Signing key row is missing encoded public key material");
  }

  return validatePublicKeyRecord({
    keyId: row.key_id,
    algorithm: row.algorithm,
    publicKey,
    status: row.status,
    notBefore: toIsoStringStrict(row.not_before),
    ...(row.not_after !== null ? { notAfter: toIsoStringStrict(row.not_after) } : {}),
    ...(row.rotated_at !== null ? { rotatedAt: toIsoStringStrict(row.rotated_at) } : {}),
    ...(row.grace_until !== null ? { graceUntil: toIsoStringStrict(row.grace_until) } : {}),
    ...(row.revoked_at !== null ? { revokedAt: toIsoStringStrict(row.revoked_at) } : {}),
    ...(row.revocation_reason !== null ? { revocationReason: row.revocation_reason } : {}),
  });
}

export function mapProofRowToArtifact(row: ProofRow): ProofArtifact {
  return {
    id: row.id,
    candidateId: row.candidate_id,
    actorId: row.actor_id,
    cryptoSchemaVersion: row.crypto_schema_version,
    signatureAlgorithm: row.signature_algorithm,
    canonicalization: row.canonicalization,
    digestAlgorithm: row.digest_algorithm,
    keyId: row.key_id,
    evidenceSchemaVersion: row.evidence_schema_version,
    evidenceIds: [...row.evidence_ids],
    evidenceDigest: row.evidence_digest,
    signedMessageDigest: row.signed_message_digest,
    proofArtifactDigest: row.proof_artifact_digest,
    signature: row.signature,
    verifiedAt: toIsoStringStrict(row.verified_at),
    idempotencyKey: row.idempotency_key,
    requestDigest: row.request_digest,
    status: row.status,
    createdAt: toIsoStringStrict(row.created_at),
  };
}

export class SupabaseKeyResolver implements KeyResolver {
  private readonly client: UntypedSupabaseClient;

  constructor(client: UntypedSupabaseClient) {
    this.client = client;
  }

  async resolveKey(keyId: string): Promise<KeyRecord | null> {
    const { data, error } = await this.client
      .from("crypto_signing_keys")
      .select(
        "key_id, algorithm, public_key_format, public_key_pem, public_key_der_base64, status, not_before, not_after, rotated_at, grace_until, revoked_at, revocation_reason",
      )
      .eq("key_id", keyId)
      .maybeSingle();

    if (error) {
      throw new Error("Key registry lookup failed");
    }
    if (!data) {
      return null;
    }
    const mapped = mapKeyRowToKeyRecord(data as CryptoSigningKeyRow);
    if (mapped.keyId !== keyId) {
      throw new KeyRegistryError("INVALID_KEY_RECORD", "Database key record keyId does not match requested keyId");
    }
    return mapped;
  }
}

export interface AuthoritativeKeyResolverOptions {
  primary: KeyResolver;
  fallback?: KeyResolver;
  /**
   * When false (the security-safe default), a key missing from the primary database registry
   * fails closed as unknown (null) rather than falling back to static environment configuration.
   */
  allowFallbackWhenPrimaryMissing?: boolean;
}

/**
 * Enforces database-authoritative key lifecycle resolution.
 * Never swallows primary lookup failures and never permits fallback/env keys
 * to override any database-recorded lifecycle state.
 */
export class AuthoritativeKeyResolver implements KeyResolver {
  private readonly primary: KeyResolver;
  private readonly fallback?: KeyResolver;
  private readonly allowFallbackWhenPrimaryMissing: boolean;

  constructor(options: AuthoritativeKeyResolverOptions) {
    this.primary = options.primary;
    this.fallback = options.fallback;
    this.allowFallbackWhenPrimaryMissing = options.allowFallbackWhenPrimaryMissing ?? false;
  }

  async resolveKey(keyId: string): Promise<KeyRecord | null> {
    const primaryRecord = await this.primary.resolveKey(keyId);
    if (primaryRecord !== null) {
      if (primaryRecord.keyId !== keyId) {
        throw new KeyRegistryError("INVALID_KEY_RECORD", "Authoritative keyId mismatch");
      }
      return primaryRecord;
    }

    if (!this.allowFallbackWhenPrimaryMissing || !this.fallback) {
      return null;
    }

    const fallbackRecord = await this.fallback.resolveKey(keyId);
    if (fallbackRecord !== null && fallbackRecord.keyId !== keyId) {
      throw new KeyRegistryError("INVALID_KEY_RECORD", "Fallback keyId mismatch");
    }
    return fallbackRecord;
  }
}

export class CompositeKeyResolver implements KeyResolver {
  private readonly resolvers: readonly KeyResolver[];

  constructor(resolvers: readonly KeyResolver[]) {
    this.resolvers = resolvers;
  }

  async resolveKey(keyId: string): Promise<KeyRecord | null> {
    for (const resolver of this.resolvers) {
      const found = await resolver.resolveKey(keyId);
      if (found) return found;
    }
    return null;
  }
}

export class SupabaseEvidenceReadAdapter implements EvidenceReadPort {
  private readonly client: UntypedSupabaseClient;

  constructor(client: UntypedSupabaseClient) {
    this.client = client;
  }

  async getEventsByIds(ids: readonly string[]): Promise<OwnedEvidenceRecord[]> {
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) return [];

    const { data, error } = await this.client
      .from("evidence_events")
      .select("*")
      .in("id", uniqueIds);

    if (error || !Array.isArray(data)) {
      throw new Error("Evidence lookup failed");
    }

    return data.map((raw) => {
      const row = raw as EvidenceRow & { candidate_id?: string | null };
      return {
        event: toEvidenceEvent(row),
        candidateId: typeof row.candidate_id === "string" ? row.candidate_id : null,
      };
    });
  }
}

export class SupabaseProofRepository implements ProofRepository {
  private readonly client: UntypedSupabaseClient;

  constructor(client: UntypedSupabaseClient) {
    this.client = client;
  }

  async findByIdempotencyKey(candidateId: string, idempotencyKey: string): Promise<ProofArtifact | null> {
    const { data, error } = await this.client
      .from("evidence_proofs")
      .select("*")
      .eq("candidate_id", candidateId)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    if (error) throw new Error("Proof idempotency lookup failed");
    return data ? mapProofRowToArtifact(data as ProofRow) : null;
  }

  async findActiveByRequestDigest(params: {
    candidateId: string;
    keyId: string;
    requestDigest: string;
  }): Promise<ProofArtifact | null> {
    const { data, error } = await this.client
      .from("evidence_proofs")
      .select("*")
      .eq("candidate_id", params.candidateId)
      .eq("key_id", params.keyId)
      .eq("request_digest", params.requestDigest)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();

    if (error) throw new Error("Active proof lookup failed");
    return data ? mapProofRowToArtifact(data as ProofRow) : null;
  }

  async createProof(input: CreateProofArtifactInput): Promise<ProofCreateResult> {
    const insertRow = {
      candidate_id: input.candidateId,
      actor_id: input.actorId,
      crypto_schema_version: input.cryptoSchemaVersion,
      signature_algorithm: input.signatureAlgorithm,
      canonicalization: input.canonicalization,
      digest_algorithm: input.digestAlgorithm,
      key_id: input.keyId,
      evidence_schema_version: input.evidenceSchemaVersion,
      evidence_ids: [...input.evidenceIds],
      evidence_digest: input.evidenceDigest,
      signed_message_digest: input.signedMessageDigest,
      proof_artifact_digest: input.proofArtifactDigest,
      signature: input.signature,
      idempotency_key: input.idempotencyKey,
      request_digest: input.requestDigest,
      status: input.status,
    };

    const { data, error } = await this.client
      .from("evidence_proofs")
      .insert(insertRow)
      .select()
      .single();

    if (error?.code === "23505") {
      const existing = await this.findByIdempotencyKey(input.candidateId, input.idempotencyKey);
      if (existing) {
        if (!constantTimeEqualSha256Hex(existing.requestDigest, input.requestDigest)) {
          throw new ProofIdempotencyConflictError();
        }
        return { artifact: existing, idempotentReplay: true };
      }
    }

    if (error || !data) {
      throw new Error("Proof persistence failed");
    }

    const artifact = mapProofRowToArtifact(data as ProofRow);
    const items = input.evidenceIds.map((evidenceId, position) => ({
      proof_id: artifact.id,
      evidence_id: evidenceId,
      position,
    }));

    const { error: itemsError } = await this.client
      .from("evidence_proof_items")
      .insert(items);

    if (itemsError) {
      await this.client.from("evidence_proofs").delete().eq("id", artifact.id);
      throw new Error("Proof item linkage persistence failed");
    }

    return { artifact, idempotentReplay: false };
  }

  async getById(proofId: string): Promise<ProofArtifact | null> {
    const { data, error } = await this.client
      .from("evidence_proofs")
      .select("*")
      .eq("id", proofId)
      .maybeSingle();

    if (error) throw new Error("Proof lookup failed");
    return data ? mapProofRowToArtifact(data as ProofRow) : null;
  }

  async listByCandidate(params: {
    candidateId: string;
    limit: number;
    offset: number;
  }): Promise<{ data: ProofArtifact[]; total: number }> {
    const { data, count, error } = await this.client
      .from("evidence_proofs")
      .select("*", { count: "exact" })
      .eq("candidate_id", params.candidateId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(params.offset, params.offset + params.limit - 1);

    if (error?.code === "PGRST103" && params.offset > 0) {
      const countResult = await this.client
        .from("evidence_proofs")
        .select("*", { count: "exact", head: true })
        .eq("candidate_id", params.candidateId);
      if (!countResult.error && countResult.count !== null && params.offset >= countResult.count) {
        return { data: [], total: countResult.count };
      }
    }

    if (error || !data || count === null) {
      throw new Error("Proof listing failed");
    }

    return {
      data: (data as ProofRow[]).map(mapProofRowToArtifact),
      total: count,
    };
  }

  async listForSharedEvidence(params: {
    candidateId: string;
    sharedEvidenceIds: readonly string[];
    limit: number;
    offset: number;
  }): Promise<{ data: ProofArtifact[]; total: number }> {
    const shared = Array.from(new Set(params.sharedEvidenceIds));
    if (shared.length === 0) {
      return { data: [], total: 0 };
    }

    const { data, count, error } = await this.client
      .from("evidence_proofs")
      .select("*", { count: "exact" })
      .eq("candidate_id", params.candidateId)
      .eq("status", "active")
      .not("evidence_ids", "eq", "{}")
      .containedBy("evidence_ids", shared)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(params.offset, params.offset + params.limit - 1);

    if (error?.code === "PGRST103" && params.offset > 0) {
      const countResult = await this.client
        .from("evidence_proofs")
        .select("*", { count: "exact", head: true })
        .eq("candidate_id", params.candidateId)
        .eq("status", "active")
        .not("evidence_ids", "eq", "{}")
        .containedBy("evidence_ids", shared);
      if (!countResult.error && countResult.count !== null && params.offset >= countResult.count) {
        return { data: [], total: countResult.count };
      }
    }

    if (error || !data || count === null) {
      throw new Error("Shared proof listing failed");
    }

    const sharedSet = new Set(shared);
    const filtered = (data as ProofRow[])
      .map(mapProofRowToArtifact)
      .filter((proof) => proof.status === "active" && proof.evidenceIds.length > 0 && proof.evidenceIds.every((id) => sharedSet.has(id)));

    return {
      data: filtered,
      total: count,
    };
  }

  async transitionStatus(_input: TransitionProofStatusInput): Promise<ProofTransitionResult> {
    throw new ProofPersistenceError(
      503,
      "SERVICE_UNAVAILABLE",
      "Atomic proof lifecycle transition RPC is required for status updates",
    );
  }
}

interface AtomicProofRpcRow extends ProofRow {
  idempotent_replay: boolean;
}

/**
 * Atomic PostgreSQL RPC-backed proof repository that commits evidence_proofs and
 * evidence_proof_items inside a single database transaction (pending Member 3 migration
 * of create_evidence_proof_atomic).
 */
export class SupabaseAtomicProofRepository extends SupabaseProofRepository {
  private readonly rpcClient: UntypedSupabaseClient;
  private readonly reuseActiveByDigest: boolean;

  constructor(client: UntypedSupabaseClient, options: { reuseActiveByDigest?: boolean } = {}) {
    super(client);
    this.rpcClient = client;
    this.reuseActiveByDigest = options.reuseActiveByDigest ?? true;
  }

  override async createProof(input: CreateProofArtifactInput): Promise<ProofCreateResult> {
    const { data, error } = await this.rpcClient.rpc("create_evidence_proof_atomic", {
      p_candidate_id: input.candidateId,
      p_actor_id: input.actorId,
      p_crypto_schema_version: input.cryptoSchemaVersion,
      p_signature_algorithm: input.signatureAlgorithm,
      p_canonicalization: input.canonicalization,
      p_digest_algorithm: input.digestAlgorithm,
      p_key_id: input.keyId,
      p_evidence_schema_version: input.evidenceSchemaVersion,
      p_evidence_ids: [...input.evidenceIds],
      p_evidence_digest: input.evidenceDigest,
      p_signed_message_digest: input.signedMessageDigest,
      p_proof_artifact_digest: input.proofArtifactDigest,
      p_signature: input.signature,
      p_idempotency_key: input.idempotencyKey,
      p_request_digest: input.requestDigest,
      p_reuse_active_by_digest: this.reuseActiveByDigest,
    });

    if (error) {
      const msg = error.message ?? "";
      if (
        error.code === "23505" &&
        (msg.includes("IDEMPOTENCY_CONFLICT") || msg.includes("ACTIVE_PROOF_ALREADY_EXISTS"))
      ) {
        throw new ProofIdempotencyConflictError();
      }
      if (error.code === "42501") {
        if (msg.includes("EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED")) {
          throw new ProofPersistenceError(404, "NOT_FOUND", "One or more requested evidence records were not found");
        }
        if (msg.includes("CANDIDATE_OWNERSHIP_REQUIRED")) {
          throw new ProofPersistenceError(403, "FORBIDDEN", "Candidate ownership is required");
        }
      }
      if (error.code === "22023") {
        if (msg.includes("EVIDENCE_NOT_VALIDATED")) {
          throw new ProofPersistenceError(422, "VALIDATION_FAILED", "One or more evidence records have not passed validation");
        }
        throw new ProofPersistenceError(400, "INVALID_REQUEST", "Invalid proof persistence input");
      }
      if (error.code === "55000" && msg.includes("SIGNING_KEY_NOT_ACTIVE")) {
        throw new ProofPersistenceError(503, "SIGNING_UNAVAILABLE", "Authorized signing key is unavailable or ineligible for signing");
      }
      throw new Error("Atomic proof persistence failed");
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== "object") {
      throw new Error("Atomic proof persistence returned no record");
    }

    const rpcRow = row as AtomicProofRpcRow;
    if (typeof rpcRow.idempotent_replay !== "boolean") {
      throw new Error("Atomic proof persistence omitted idempotency status");
    }

    return {
      artifact: mapProofRowToArtifact(rpcRow),
      idempotentReplay: rpcRow.idempotent_replay,
    };
  }

  override async transitionStatus(input: TransitionProofStatusInput): Promise<ProofTransitionResult> {
    const { data, error } = await this.rpcClient.rpc("transition_evidence_proof_status_atomic", {
      p_proof_id: input.proofId,
      p_candidate_id: input.candidateId,
      p_actor_id: input.actorId,
      p_target_status: input.targetStatus,
      p_reason: input.reason ?? null,
    });

    if (error) {
      const msg = error.message ?? "";
      if (error.code === "42501") {
        if (msg.includes("PROOF_OWNERSHIP_OR_EXISTENCE_FAILED")) {
          throw new ProofPersistenceError(404, "NOT_FOUND", "Proof not found");
        }
        if (msg.includes("CANDIDATE_OWNERSHIP_REQUIRED") || msg.includes("PROOF_TRANSITION_FORBIDDEN")) {
          throw new ProofPersistenceError(403, "FORBIDDEN", "Not authorized to transition this proof");
        }
        if (msg.includes("PROOF_REVOKED_TERMINAL")) {
          throw new ProofPersistenceError(409, "CONFLICT", "Revoked proofs are terminal and cannot transition");
        }
        if (msg.includes("INVALID_PROOF_STATUS_TRANSITION")) {
          throw new ProofPersistenceError(409, "CONFLICT", "Invalid proof lifecycle transition");
        }
      }
      if (error.code === "22023") {
        throw new ProofPersistenceError(400, "INVALID_REQUEST", "Invalid proof lifecycle transition input");
      }
      throw new Error("Atomic proof lifecycle transition failed");
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== "object") {
      throw new Error("Atomic proof lifecycle transition returned no record");
    }

    const rpcRow = row as ProofRow & { previous_status?: ProofArtifactStatus };
    if (
      rpcRow.previous_status !== "active" &&
      rpcRow.previous_status !== "superseded" &&
      rpcRow.previous_status !== "revoked"
    ) {
      throw new Error("Atomic proof lifecycle transition omitted previous_status");
    }

    return {
      artifact: mapProofRowToArtifact(rpcRow),
      previousStatus: rpcRow.previous_status,
      auditRecorded: true,
    };
  }
}

export class SupabaseDisclosureRepository implements DisclosureRepository {
  private readonly client: UntypedSupabaseClient;

  constructor(client: UntypedSupabaseClient) {
    this.client = client;
  }

  async getById(disclosureId: string): Promise<DisclosureGrant | null> {
    const { data, error } = await this.client
      .from("evidence_disclosures")
      .select("*")
      .eq("id", disclosureId)
      .maybeSingle();

    if (error) {
      throw new Error("Disclosure lookup failed");
    }
    if (!data) {
      return null;
    }

    const row = data as DisclosureRow;
    return {
      id: row.id,
      candidateId: row.candidate_id,
      granteeId: row.grantee_id,
      evidenceIds: [...row.evidence_ids],
      includeCandidateName: row.include_candidate_name,
      includeOrganization: row.include_organization,
      status: row.status,
      createdAt: toIsoStringStrict(row.created_at),
      ...(row.expires_at !== null ? { expiresAt: toIsoStringStrict(row.expires_at) } : {}),
      ...(row.revoked_at !== null ? { revokedAt: toIsoStringStrict(row.revoked_at) } : {}),
    };
  }
}

export class SupabaseAuditRepository implements AuditRepository {
  private readonly client: UntypedSupabaseClient;

  constructor(client: UntypedSupabaseClient) {
    this.client = client;
  }

  async record(input: CreateProofAuditEventInput): Promise<ProofAuditEvent> {
    const event = buildSafeAuditEvent(input);
    const { error } = await this.client.from("proof_audit_events").insert({
      id: event.id,
      event_type: event.eventType,
      actor_id: event.actorId,
      actor_role: event.actorRole,
      proof_id: event.proofId ?? null,
      candidate_id: event.candidateId ?? null,
      disclosure_id: event.disclosureId ?? null,
      key_id: event.keyId ?? null,
      verification_context: event.verificationContext ?? null,
      verification_status: event.verificationStatus ?? null,
      error_code: event.errorCode ?? null,
      evidence_ids: event.evidenceIds,
      evidence_digest: event.evidenceDigest ?? null,
      signed_message_digest: event.signedMessageDigest ?? null,
      proof_artifact_digest: event.proofArtifactDigest ?? null,
      trusted_anchor_recorded_at: event.trustedAnchorRecordedAt ?? null,
      occurred_at: event.occurredAt,
      metadata: event.metadata ?? {},
    });

    if (error) {
      throw new Error("Audit event persistence failed");
    }
    return event;
  }

  async listByProofId(proofId: string): Promise<ProofAuditEvent[]> {
    const { data, error } = await this.client
      .from("proof_audit_events")
      .select("*")
      .eq("proof_id", proofId)
      .order("occurred_at", { ascending: false });

    if (error || !Array.isArray(data)) {
      throw new Error("Audit lookup failed");
    }

    return data.map(mapAuditRow);
  }

  async listByActorId(
    actorId: string,
    page: { limit: number; offset: number } = { limit: 50, offset: 0 },
  ): Promise<ProofAuditEvent[]> {
    const { data, error } = await this.client
      .from("proof_audit_events")
      .select("*")
      .eq("actor_id", actorId)
      .order("occurred_at", { ascending: false })
      .range(page.offset, page.offset + page.limit - 1);

    if (error || !Array.isArray(data)) {
      throw new Error("Audit listing failed");
    }

    return data.map(mapAuditRow);
  }
}

function mapAuditRow(raw: Record<string, unknown>): ProofAuditEvent {
  return {
    id: String(raw.id),
    eventType: raw.event_type as ProofAuditEvent["eventType"],
    actorId: String(raw.actor_id),
    actorRole: raw.actor_role as ProofAuditEvent["actorRole"],
    ...(typeof raw.proof_id === "string" ? { proofId: raw.proof_id } : {}),
    ...(typeof raw.candidate_id === "string" ? { candidateId: raw.candidate_id } : {}),
    ...(typeof raw.disclosure_id === "string" ? { disclosureId: raw.disclosure_id } : {}),
    ...(typeof raw.key_id === "string" ? { keyId: raw.key_id } : {}),
    ...(typeof raw.verification_context === "string"
      ? { verificationContext: raw.verification_context as ProofAuditEvent["verificationContext"] }
      : {}),
    ...(typeof raw.verification_status === "string"
      ? { verificationStatus: raw.verification_status as ProofAuditEvent["verificationStatus"] }
      : {}),
    ...(typeof raw.error_code === "string" ? { errorCode: raw.error_code } : {}),
    evidenceIds: Array.isArray(raw.evidence_ids) ? raw.evidence_ids.map(String) : [],
    ...(typeof raw.evidence_digest === "string" ? { evidenceDigest: raw.evidence_digest } : {}),
    ...(typeof raw.signed_message_digest === "string" ? { signedMessageDigest: raw.signed_message_digest } : {}),
    ...(typeof raw.proof_artifact_digest === "string" ? { proofArtifactDigest: raw.proof_artifact_digest } : {}),
    ...(typeof raw.trusted_anchor_recorded_at === "string"
      ? { trustedAnchorRecordedAt: toIsoStringStrict(raw.trusted_anchor_recorded_at) }
      : {}),
    occurredAt: toIsoStringStrict(String(raw.occurred_at)),
    ...(raw.metadata && typeof raw.metadata === "object" && !Array.isArray(raw.metadata)
      ? { metadata: raw.metadata as ProofAuditEvent["metadata"] }
      : {}),
  };
}
