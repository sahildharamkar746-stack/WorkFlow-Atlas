import { createUserScopedSupabaseClient, getSupabaseClient, type EvidenceRow } from "@/lib/supabase/server";
import type { ApiErrorCode } from "@/types/api-error";
import type { EvidenceEvent } from "@/types/evidence";
import type { CreateEvidenceRequest } from "@/types/evidence-api";

export interface EvidenceRepository {
  create(input: CreateEvidenceRequest): Promise<EvidenceEvent>;
  list(page: { limit: number; offset: number }): Promise<{ data: EvidenceEvent[]; total: number }>;
  get(id: string): Promise<EvidenceEvent | null>;
}

export class EvidenceIngestError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;

  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.name = "EvidenceIngestError";
    this.status = status;
    this.code = code;
  }
}

export interface IngestValidatedEvidenceInput {
  candidateId: string;
  actorId: string;
  eventId: string;
  preflightValidationId?: string;
  input: CreateEvidenceRequest;
  validatorVersion: string;
  payloadDigest: string;
  idempotencyKey: string;
  requestDigest: string;
}

export interface SecuredEvidenceRepository {
  ingestValidated(params: IngestValidatedEvidenceInput): Promise<{ event: EvidenceEvent; idempotentReplay: boolean }>;
  listForCandidate(params: {
    candidateId: string;
    accessToken?: string;
    limit: number;
    offset: number;
  }): Promise<{ data: EvidenceEvent[]; total: number }>;
  listForDisclosedIds(params: {
    candidateId: string;
    evidenceIds: readonly string[];
    disclosureId?: string;
    accessToken?: string;
    limit: number;
    offset: number;
  }): Promise<{ data: EvidenceEvent[]; total: number }>;
  getForCandidate(params: {
    id: string;
    candidateId: string;
    accessToken?: string;
  }): Promise<EvidenceEvent | null>;
  getForEmployer(params: {
    id: string;
    candidateId: string;
    disclosureId?: string;
    accessToken?: string;
  }): Promise<EvidenceEvent | null>;
}

export function toEvidenceEvent(row: EvidenceRow): EvidenceEvent {
  return {
    id: row.id,
    persona: row.persona,
    eventType: row.event_type,
    title: row.title,
    description: row.description,
    timestamp: new Date(row.timestamp).toISOString(),
    durationMinutes: row.duration_minutes,
    source: row.source,
    evidenceReference: row.evidence_reference,
  };
}

export const evidenceRepository: EvidenceRepository = {
  async create(input) {
    const { data, error } = await getSupabaseClient()
      .from("evidence_events")
      .insert({
        persona: input.persona,
        event_type: input.eventType,
        title: input.title,
        description: input.description,
        timestamp: input.timestamp,
        duration_minutes: input.durationMinutes,
        source: input.source,
        evidence_reference: input.evidenceReference,
      } as any)
      .select()
      .single();
    if (error || !data) throw new Error("Evidence creation failed");
    return toEvidenceEvent(data);
  },
  async list({ limit, offset }) {
    const { data, count, error } = await getSupabaseClient().from("evidence_events")
      .select("*", { count: "exact" })
      .order("timestamp", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error?.code === "PGRST103" && offset > 0) {
      const result = await getSupabaseClient().from("evidence_events")
        .select("*", { count: "exact", head: true });
      if (!result.error && result.count !== null && offset >= result.count) {
        return { data: [], total: result.count };
      }
    }
    if (error || !data || count === null) throw new Error("Evidence listing failed");
    return { data: data.map(toEvidenceEvent), total: count };
  },
  async get(id) {
    const { data, error } = await getSupabaseClient().from("evidence_events")
      .select().eq("id", id).maybeSingle();
    if (error) throw new Error("Evidence retrieval failed");
    return data ? toEvidenceEvent(data) : null;
  },
};

/**
 * Creates a user-scoped Supabase client for RLS-enforced reads.
 *
 * When `accessToken` is provided, the client carries the authenticated user's JWT,
 * and PostgreSQL RLS policies (e.g. `evidence_events_select_disclosed`,
 * `evidence_events_select_own`) enforce authorization at the database layer.
 *
 * When `accessToken` is absent, this falls back to the service-role client, which
 * bypasses RLS. This fallback exists only for backward compatibility; all
 * authenticated employer/candidate evidence reads must supply an access token.
 * Direct service-role reads of `evidence_events` bypass RLS and must not be used
 * as a substitute for user-scoped reads.
 */
function getReadClient(accessToken?: string) {
  if (accessToken && process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_ANON_KEY?.trim()) {
    return createUserScopedSupabaseClient(accessToken);
  }
  return getSupabaseClient();
}

/**
 * Service-role write-path security boundary.
 *
 * The Supabase service-role client used by `getSupabaseClient()` bypasses PostgreSQL Row
 * Level Security (RLS). All evidence write operations MUST go through the approved
 * `ingest_validated_evidence_atomic` RPC, which is responsible for enforcing:
 *   - Candidate ownership (candidate_id = actor_id = authenticated user)
 *   - Validation binding (validation_id references a validated ingest record)
 *   - Idempotency via the (candidate_id, idempotency_key) unique index
 *   - Atomicity across evidence_events and evidence_validation_results
 *
 * Direct service-role table INSERT, UPDATE, or DELETE operations on `evidence_events`
 * must NOT be introduced as a substitute for the RPC. Any future direct write path
 * requires separate security review and authorization.
 */
export const securedEvidenceRepository: SecuredEvidenceRepository = {
  async ingestValidated(params) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rpcClient = getSupabaseClient() as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }> };
    const { data, error } = await rpcClient.rpc("ingest_validated_evidence_atomic", {
      p_candidate_id: params.candidateId,
      p_actor_id: params.actorId,
      p_event_id: params.eventId,
      p_persona: params.input.persona,
      p_event_type: params.input.eventType,
      p_title: params.input.title,
      p_description: params.input.description,
      p_timestamp: params.input.timestamp,
      p_duration_minutes: params.input.durationMinutes,
      p_source: params.input.source,
      p_evidence_reference: params.input.evidenceReference,
      p_validator_version: params.validatorVersion,
      p_payload_digest: params.payloadDigest,
      p_idempotency_key: params.idempotencyKey,
      p_request_digest: params.requestDigest,
      p_preflight_validation_id: params.preflightValidationId ?? null,
    });

    if (error) {
      const msg = error.message ?? "";
      if (error.code === "23505") {
        throw new EvidenceIngestError(409, "CONFLICT", "Idempotency-Key or event ID conflicts with an existing record");
      }
      if (error.code === "42501") {
        if (msg.includes("CANDIDATE_OWNERSHIP_REQUIRED")) {
          throw new EvidenceIngestError(403, "FORBIDDEN", "Candidate ownership is required");
        }
        throw new EvidenceIngestError(404, "NOT_FOUND", "Referenced validation or evidence record was not found");
      }
      if (error.code === "22023") {
        if (msg.includes("PREFLIGHT_VALIDATION_MISMATCH")) {
          throw new EvidenceIngestError(422, "VALIDATION_FAILED", "Pre-flight validation does not match the submitted evidence payload");
        }
        throw new EvidenceIngestError(400, "INVALID_REQUEST", "Invalid evidence ingestion binding");
      }
      throw new Error("Evidence ingestion failed");
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== "object") {
      throw new Error("Evidence ingestion returned no record");
    }
    const rpcRow = row as EvidenceRow & { idempotent_replay?: boolean };
    if (typeof rpcRow.idempotent_replay !== "boolean") {
      throw new Error("Evidence ingestion omitted idempotency status");
    }
    return {
      event: toEvidenceEvent(rpcRow),
      idempotentReplay: rpcRow.idempotent_replay,
    };
  },

  async listForCandidate({ candidateId, accessToken, limit, offset }) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = getReadClient(accessToken) as any;
    const { data, count, error } = await client
      .from("evidence_events")
      .select("*", { count: "exact" })
      .eq("candidate_id", candidateId)
      .not("candidate_id", "is", null)
      .order("timestamp", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + limit - 1);

    if (error?.code === "PGRST103" && offset > 0) {
      const result = await client
        .from("evidence_events")
        .select("*", { count: "exact", head: true })
        .eq("candidate_id", candidateId)
        .not("candidate_id", "is", null);
      if (!result.error && result.count !== null && offset >= result.count) {
        return { data: [], total: result.count };
      }
    }
    if (error || !data || count === null) throw new Error("Evidence listing failed");
    return { data: (data as EvidenceRow[]).map(toEvidenceEvent), total: count };
  },

  async listForDisclosedIds({ candidateId, evidenceIds, disclosureId, accessToken, limit, offset }) {
    const ids = Array.from(new Set(evidenceIds));
    if (ids.length === 0) return { data: [], total: 0 };

    // disclosureId is provided by the handler after disclosure authorization
    // has been verified via the DisclosureAuthorizationPort. The repository
    // accepts it for defense-in-depth context; RLS enforcement on the
    // user-scoped client provides the database-level backstop.
    void disclosureId;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = getReadClient(accessToken) as any;
    const { data, count, error } = await client
      .from("evidence_events")
      .select("*", { count: "exact" })
      .eq("candidate_id", candidateId)
      .not("candidate_id", "is", null)
      .in("id", ids)
      .order("timestamp", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + limit - 1);

    if (error?.code === "PGRST103" && offset > 0) {
      const result = await client
        .from("evidence_events")
        .select("*", { count: "exact", head: true })
        .eq("candidate_id", candidateId)
        .not("candidate_id", "is", null)
        .in("id", ids);
      if (!result.error && result.count !== null && offset >= result.count) {
        return { data: [], total: result.count };
      }
    }
    if (error || !data || count === null) throw new Error("Evidence listing failed");
    return { data: (data as EvidenceRow[]).map(toEvidenceEvent), total: count };
  },

  async getForCandidate({ id, candidateId, accessToken }) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = getReadClient(accessToken) as any;
    const { data, error } = await client
      .from("evidence_events")
      .select("*")
      .eq("id", id)
      .eq("candidate_id", candidateId)
      .not("candidate_id", "is", null)
      .maybeSingle();
    if (error) throw new Error("Evidence retrieval failed");
    return data ? toEvidenceEvent(data as EvidenceRow) : null;
  },

  async getForEmployer({ id, candidateId, disclosureId, accessToken }) {
    // disclosureId is provided by the handler after disclosure authorization
    // has been verified via the DisclosureAuthorizationPort. The repository
    // accepts it for defense-in-depth context; RLS enforcement on the
    // user-scoped client provides the database-level backstop.
    void disclosureId;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = getReadClient(accessToken) as any;
    const { data, error } = await client
      .from("evidence_events")
      .select("*")
      .eq("id", id)
      .eq("candidate_id", candidateId)
      .not("candidate_id", "is", null)
      .maybeSingle();
    if (error) throw new Error("Evidence retrieval failed");
    return data ? toEvidenceEvent(data as EvidenceRow) : null;
  },
};
