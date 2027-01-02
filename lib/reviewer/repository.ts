import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ReviewerQueueEntry, ReviewerQueueParams, ReviewerEvidenceInspection, ReviewerProofInspection } from "@/types/reviewer";

type UntypedSupabaseClient = SupabaseClient<any, "public", any>;

function toIsoStringStrict(value: string): string {
  return new Date(value).toISOString();
}

function mapValidationStatus(rawStatus: string | null): ReviewerQueueEntry["validationStatus"] {
  if (rawStatus === "validated") return "validated";
  if (rawStatus === "suspicious") return "suspicious";
  if (rawStatus === "needs_review") return "needs_review";
  return "needs_review";
}

export class ReviewerPersistenceError extends Error {
  readonly status: number;
  readonly code: "NOT_FOUND" | "FORBIDDEN" | "INTERNAL_ERROR";

  constructor(
    status: number,
    code: "NOT_FOUND" | "FORBIDDEN" | "INTERNAL_ERROR",
    message: string,
  ) {
    super(message);
    this.name = "ReviewerPersistenceError";
    this.status = status;
    this.code = code;
  }
}

export interface ReviewerRepository {
  listReviewQueue(params: ReviewerQueueParams): Promise<{ data: ReviewerQueueEntry[]; total: number }>;
  getEvidenceForReview(params: { reviewerId: string; evidenceId: string }): Promise<ReviewerEvidenceInspection | null>;
  getProofForReview(params: { reviewerId: string; proofId: string }): Promise<ReviewerProofInspection | null>;
  getEvidenceEventsByIds(params: { reviewerId: string; ids: string[] }): Promise<Array<{
    id: string;
    persona: string;
    eventType: string;
    title: string;
    description: string;
    timestamp: string;
    durationMinutes: number;
    source: string;
    evidenceReference: string;
    candidateId: string | null;
  }>>;
}

interface EvidenceEventRow {
  id: string;
  persona: string;
  event_type: string;
  title: string;
  description: string;
  timestamp: string;
  duration_minutes: number;
  source: string;
  evidence_reference: string;
  candidate_id: string | null;
  actor_id: string | null;
  inserted_at: string;
  payload_digest: string | null;
  idempotency_key: string | null;
  request_digest: string | null;
  validation_id: string | null;
}

interface EvidenceValidationResultRow {
  id: string;
  candidate_id: string;
  actor_id: string;
  source_operation: string;
  submitted_event_id: string | null;
  resolved_evidence_id: string | null;
  evidence_reference: string | null;
  schema_version: number;
  validator_version: string;
  status: string;
  issues: unknown[];
  payload_digest: string | null;
  request_digest: string;
  idempotency_key: string;
  created_at: string;
}

interface EvidenceProofRow {
  id: string;
  candidate_id: string;
  actor_id: string;
  crypto_schema_version: number;
  signature_algorithm: string;
  canonicalization: string;
  digest_algorithm: string;
  key_id: string;
  evidence_schema_version: number;
  evidence_ids: string[];
  evidence_digest: string;
  signed_message_digest: string;
  proof_artifact_digest: string;
  signature: string;
  verified_at: string;
  idempotency_key: string;
  request_digest: string;
  status: string;
  created_at: string;
}

/**
 * Read-only reviewer repository.
 *
 * All methods use the service-role Supabase client, which bypasses RLS.
 * Application-level authorization is enforced by the handler layer before
 * any repository method is called. The reviewerId parameter is recorded for
 * audit purposes but does not filter results — reviewers may inspect all
 * eligible records within the existing security contract.
 */
export class SupabaseReviewerRepository implements ReviewerRepository {
  private readonly client: UntypedSupabaseClient;

  constructor(client: UntypedSupabaseClient) {
    this.client = client;
  }

  async listReviewQueue(params: ReviewerQueueParams): Promise<{ data: ReviewerQueueEntry[]; total: number }> {
    const { reviewerId, limit, offset } = params;

    const { data, error, count } = await this.client
      .from("evidence_events")
      .select(`
        id,
        persona,
        event_type,
        title,
        description,
        timestamp,
        duration_minutes,
        source,
        evidence_reference,
        candidate_id,
        validation_id,
        evidence_validation_results!evidence_events_validation_id_fkey (
          id,
          candidate_id,
          status,
          payload_digest,
          created_at
        )
      `, { count: "exact" })
      .not("candidate_id", "is", null)
      .order("timestamp", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + limit - 1);

    if (error || !data) {
      console.error("Reviewer queue query error:", error);
      throw new ReviewerPersistenceError(500, "INTERNAL_ERROR", "Reviewer queue query failed");
    }

    const total = count ?? data.length;

    const entries: ReviewerQueueEntry[] = (data as unknown as any[]).map((row: any) => {
      const validation = row.evidence_validation_results;
      const validationStatus = validation ? mapValidationStatus(validation.status) : "needs_review";

      return {
        id: `${row.id}-review`,
        candidateId: row.candidate_id ?? "",
        evidenceId: row.id,
        evidenceType: row.event_type,
        evidenceTitle: row.title,
        evidenceReference: row.evidence_reference,
        timestamp: row.timestamp,
        durationMinutes: row.duration_minutes,
        source: row.source,
        validationStatus,
        validationTimestamp: validation ? toIsoStringStrict(validation.created_at) : undefined,
        proofId: undefined,
        proofStatus: undefined,
        signingKeyId: undefined,
        verificationAvailable: false,
      };
    });

    return { data: entries, total: total };
  }

  async getEvidenceForReview(params: { reviewerId: string; evidenceId: string }): Promise<ReviewerEvidenceInspection | null> {
    const { evidenceId } = params;

    const { data, error } = await this.client
      .from("evidence_events")
      .select(`
        id,
        persona,
        event_type,
        title,
        description,
        timestamp,
        duration_minutes,
        source,
        evidence_reference,
        candidate_id,
        payload_digest,
        validation_id,
        evidence_validation_results!evidence_events_validation_id_fkey (
          id,
          candidate_id,
          status,
          payload_digest,
          created_at
        )
      `)
      .eq("id", evidenceId)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    const row = data as unknown as {
      id: string;
      persona: string;
      event_type: string;
      title: string;
      description: string;
      timestamp: string;
      duration_minutes: number;
      source: string;
      evidence_reference: string;
      candidate_id: string | null;
      payload_digest: string | null;
      validation_id: string | null;
      evidence_validation_results: {
        id: string;
        candidate_id: string;
        status: string;
        payload_digest: string | null;
        created_at: string;
      } | null;
    };

    const validation = row.evidence_validation_results;

    return {
      evidenceId: row.id,
      candidateId: row.candidate_id ?? "",
      evidenceType: row.event_type,
      evidenceTitle: row.title,
      evidenceReference: row.evidence_reference,
      timestamp: row.timestamp,
      durationMinutes: row.duration_minutes,
      source: row.source,
      validationStatus: validation ? mapValidationStatus(validation.status) : "needs_review",
      validationTimestamp: validation ? toIsoStringStrict(validation.created_at) : undefined,
      payloadDigest: row.payload_digest ?? validation?.payload_digest ?? undefined,
      proofId: undefined,
      proofStatus: undefined,
      proofKeyId: undefined,
      disclosureId: undefined,
      disclosureStatus: undefined,
    };
  }

  async getProofForReview(params: { reviewerId: string; proofId: string }): Promise<ReviewerProofInspection | null> {
    const { proofId } = params;

    const { data, error } = await this.client
      .from("evidence_proofs")
      .select("*")
      .eq("id", proofId)
      .maybeSingle();

    if (error || !data) {
      return null;
    }

    const row = data as EvidenceProofRow;

    return {
      proofId: row.id,
      candidateId: row.candidate_id,
      status: row.status as ReviewerProofInspection["status"],
      keyId: row.key_id,
      evidenceIds: [...row.evidence_ids],
      evidenceDigest: row.evidence_digest,
      signedMessageDigest: row.signed_message_digest,
      proofArtifactDigest: row.proof_artifact_digest,
      signature: row.signature,
      verifiedAt: toIsoStringStrict(row.verified_at),
      createdAt: toIsoStringStrict(row.created_at),
      cryptoSchemaVersion: row.crypto_schema_version,
      signatureAlgorithm: row.signature_algorithm,
      canonicalization: row.canonicalization,
      digestAlgorithm: row.digest_algorithm,
      verificationAvailable: true,
    };
  }

  async getEvidenceEventsByIds(params: { reviewerId: string; ids: string[] }): Promise<Array<{
    id: string;
    persona: string;
    eventType: string;
    title: string;
    description: string;
    timestamp: string;
    durationMinutes: number;
    source: string;
    evidenceReference: string;
    candidateId: string | null;
  }>> {
    const { ids } = params;
    if (ids.length === 0) return [];

    const uniqueIds = Array.from(new Set(ids));
    const { data, error } = await this.client
      .from("evidence_events")
      .select("id, persona, event_type, title, description, timestamp, duration_minutes, source, evidence_reference, candidate_id")
      .in("id", uniqueIds)
      .not("candidate_id", "is", null);

    if (error || !Array.isArray(data)) {
      throw new ReviewerPersistenceError(500, "INTERNAL_ERROR", "Evidence events lookup failed");
    }

    return (data as EvidenceEventRow[]).map((row) => ({
      id: row.id,
      persona: row.persona,
      eventType: row.event_type,
      title: row.title,
      description: row.description,
      timestamp: toIsoStringStrict(row.timestamp),
      durationMinutes: row.duration_minutes,
      source: row.source,
      evidenceReference: row.evidence_reference,
      candidateId: row.candidate_id,
    }));
  }
}

export function createReviewerServiceClient(url: string, serviceRoleKey: string): UntypedSupabaseClient {
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
