import { z } from "zod";
import { createUserScopedSupabaseClient, getSupabaseClient } from "@/lib/supabase/server";
import type { ApiErrorCode } from "@/types/api-error";
import {
  validationIssueSchema,
  type EvidenceMetadataValidationResult,
  type ValidationIssue,
  type ValidationStatus,
} from "@/types/validation";

export class ValidationPersistenceError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;

  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.name = "ValidationPersistenceError";
    this.status = status;
    this.code = code;
  }
}

export interface CreateOrReplayValidationInput {
  candidateId: string;
  actorId: string;
  submittedEventId?: string;
  resolvedEvidenceId?: string;
  evidenceReference?: string;
  schemaVersion: 1;
  validatorVersion: string;
  status: ValidationStatus;
  issues: ValidationIssue[];
  payloadDigest: string | null;
  idempotencyKey: string;
  requestDigest: string;
}

export interface ValidationRepository {
  createOrReplay(input: CreateOrReplayValidationInput): Promise<{
    result: EvidenceMetadataValidationResult;
    idempotentReplay: boolean;
  }>;
  findForUser(params: {
    id: string;
    candidateId: string;
    accessToken?: string;
  }): Promise<EvidenceMetadataValidationResult | null>;
}

interface ValidationRow {
  id: string;
  candidate_id: string;
  actor_id: string;
  source_operation?: "validate" | "ingest";
  submitted_event_id: string | null;
  resolved_evidence_id: string | null;
  evidence_reference: string | null;
  schema_version: 1;
  validator_version: string;
  status: ValidationStatus;
  issues: unknown;
  payload_digest: string | null;
  request_digest: string;
  idempotency_key: string;
  created_at: string;
  idempotent_replay?: boolean;
}

const issuesArraySchema = z.array(validationIssueSchema);

function mapRow(row: ValidationRow): EvidenceMetadataValidationResult {
  const parsedIssues = issuesArraySchema.safeParse(row.issues);
  if (!parsedIssues.success) {
    throw new ValidationPersistenceError(
      500,
      "INTERNAL_ERROR",
      "Persisted validation issues payload is corrupted",
    );
  }

  return {
    id: row.id,
    candidateId: row.candidate_id,
    actorId: row.actor_id,
    sourceOperation: row.source_operation ?? "validate",
    ...(row.submitted_event_id ? { submittedEventId: row.submitted_event_id } : {}),
    ...(row.resolved_evidence_id ? { resolvedEvidenceId: row.resolved_evidence_id } : {}),
    ...(row.evidence_reference ? { evidenceReference: row.evidence_reference } : {}),
    schemaVersion: row.schema_version,
    validatorVersion: row.validator_version,
    status: row.status,
    valid: row.status === "validated",
    issues: parsedIssues.data,
    payloadDigest: row.payload_digest,
    requestDigest: row.request_digest,
    idempotencyKey: row.idempotency_key,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export const supabaseValidationRepository: ValidationRepository = {
  async createOrReplay(input) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rpcClient = getSupabaseClient() as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }> };
    const { data, error } = await rpcClient.rpc("create_evidence_validation_atomic", {
      p_candidate_id: input.candidateId,
      p_actor_id: input.actorId,
      p_submitted_event_id: input.submittedEventId ?? null,
      p_resolved_evidence_id: input.resolvedEvidenceId ?? null,
      p_evidence_reference: input.evidenceReference ?? null,
      p_schema_version: input.schemaVersion,
      p_validator_version: input.validatorVersion,
      p_status: input.status,
      p_issues: input.issues,
      p_payload_digest: input.payloadDigest,
      p_idempotency_key: input.idempotencyKey,
      p_request_digest: input.requestDigest,
    });

    if (error) {
      const msg = error.message ?? "";
      if (error.code === "23505") {
        throw new ValidationPersistenceError(
          409,
          "CONFLICT",
          "Idempotency-Key conflicts with an earlier validation request",
        );
      }
      if (error.code === "42501") {
        if (msg.includes("CANDIDATE_OWNERSHIP_REQUIRED")) {
          throw new ValidationPersistenceError(403, "FORBIDDEN", "Candidate ownership is required");
        }
        throw new ValidationPersistenceError(404, "NOT_FOUND", "Referenced evidence record was not found");
      }
      if (error.code === "22023") {
        throw new ValidationPersistenceError(400, "INVALID_REQUEST", "Invalid validation input");
      }
      throw new ValidationPersistenceError(500, "INTERNAL_ERROR", "Unable to persist validation result");
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== "object") {
      throw new ValidationPersistenceError(500, "INTERNAL_ERROR", "Validation persistence returned no record");
    }

    const rpcRow = row as ValidationRow;
    if (typeof rpcRow.idempotent_replay !== "boolean") {
      throw new ValidationPersistenceError(500, "INTERNAL_ERROR", "Validation persistence omitted replay status");
    }

    return {
      result: mapRow(rpcRow),
      idempotentReplay: rpcRow.idempotent_replay,
    };
  },

  async findForUser({ id, candidateId, accessToken }) {
    const client =
      accessToken && process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_ANON_KEY?.trim()
        ? createUserScopedSupabaseClient(accessToken)
        : getSupabaseClient();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (client as any)
      .from("evidence_validation_results")
      .select("*")
      .eq("id", id)
      .eq("candidate_id", candidateId)
      .maybeSingle();

    if (error) {
      throw new ValidationPersistenceError(500, "INTERNAL_ERROR", "Unable to retrieve validation result");
    }
    return data ? mapRow(data as ValidationRow) : null;
  },
};
