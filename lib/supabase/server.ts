import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { EvidenceEvent } from "@/types/evidence";

export type EvidenceRow = {
  id: string;
  persona: EvidenceEvent["persona"];
  event_type: EvidenceEvent["eventType"];
  title: string;
  description: string;
  timestamp: string;
  duration_minutes: number;
  source: EvidenceEvent["source"];
  evidence_reference: string;
  candidate_id: string | null;
  actor_id: string | null;
  inserted_at: string;
  payload_digest: string | null;
  idempotency_key: string | null;
  request_digest: string | null;
  validation_id: string | null;
};

export type EvidenceValidationResultRow = {
  id: string;
  candidate_id: string;
  actor_id: string;
  source_operation: "validate" | "ingest";
  submitted_event_id: string | null;
  resolved_evidence_id: string | null;
  evidence_reference: string | null;
  schema_version: number;
  validator_version: string;
  status: "validated" | "needs_review";
  issues: unknown[];
  payload_digest: string | null;
  request_digest: string;
  idempotency_key: string;
  created_at: string;
};

export type CryptoSigningKeyRow = {
  key_id: string;
  algorithm: string;
  public_key_format: "spki-pem" | "spki-der-base64";
  public_key_pem: string | null;
  public_key_der_base64: string | null;
  status: "active" | "rotated" | "expired" | "revoked";
  not_before: string;
  not_after: string | null;
  rotated_at: string | null;
  grace_until: string | null;
  revoked_at: string | null;
  revocation_reason: string | null;
  created_at: string;
};

export type EvidenceDisclosureRow = {
  id: string;
  candidate_id: string;
  grantee_id: string;
  evidence_ids: string[];
  include_candidate_name: boolean;
  include_organization: boolean;
  status: "active" | "revoked";
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
};

export type EvidenceProofRow = {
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
  status: "active" | "superseded" | "revoked";
  created_at: string;
};

export type EvidenceProofIdempotencyAliasRow = {
  candidate_id: string;
  idempotency_key: string;
  request_digest: string;
  proof_id: string;
  created_at: string;
};

export type EvidenceProofItemRow = {
  proof_id: string;
  evidence_id: string;
  position: number;
};

export type ProofAuditEventRow = {
  id: string;
  event_type: string;
  actor_id: string;
  actor_role: "candidate" | "employer" | "reviewer" | "service";
  proof_id: string | null;
  candidate_id: string | null;
  disclosure_id: string | null;
  key_id: string | null;
  verification_context: string | null;
  verification_status: string | null;
  error_code: string | null;
  evidence_ids: string[];
  evidence_digest: string | null;
  signed_message_digest: string | null;
  proof_artifact_digest: string | null;
  trusted_anchor_recorded_at: string | null;
  occurred_at: string;
  metadata: Record<string, unknown>;
};

export type Database = {
  public: {
    Tables: {
      evidence_events: {
        Row: EvidenceRow;
        Insert: Omit<
          EvidenceRow,
          "id" | "candidate_id" | "actor_id" | "payload_digest" | "idempotency_key" | "request_digest" | "validation_id"
        > & {
          id?: string;
          candidate_id?: string | null;
          actor_id?: string | null;
          payload_digest?: string | null;
          idempotency_key?: string | null;
          request_digest?: string | null;
          validation_id?: string | null;
        };
        Update: Partial<EvidenceRow>;
        Relationships: [
          {
            columns: ["validation_id"];
            referencedTable: "evidence_validation_results";
            referencedColumns: ["id"];
          },
        ];
      };
      evidence_validation_results: {
        Row: EvidenceValidationResultRow;
        Insert: Omit<
          EvidenceValidationResultRow,
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: Partial<EvidenceValidationResultRow>;
        Relationships: [
          {
            columns: ["resolved_evidence_id"];
            referencedTable: "evidence_events";
            referencedColumns: ["id"];
          },
        ];
      };
      crypto_signing_keys: {
        Row: CryptoSigningKeyRow;
        Insert: Omit<CryptoSigningKeyRow, "created_at"> & {
          created_at?: string;
        };
        Update: Partial<CryptoSigningKeyRow>;
        Relationships: [];
      };
      evidence_disclosures: {
        Row: EvidenceDisclosureRow;
        Insert: Omit<
          EvidenceDisclosureRow,
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: Partial<EvidenceDisclosureRow>;
        Relationships: [];
      };
      evidence_proofs: {
        Row: EvidenceProofRow;
        Insert: Omit<EvidenceProofRow, "id" | "created_at"> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<EvidenceProofRow>;
        Relationships: [
          {
            columns: ["key_id"];
            referencedTable: "crypto_signing_keys";
            referencedColumns: ["key_id"];
          },
        ];
      };
      evidence_proof_idempotency_aliases: {
        Row: EvidenceProofIdempotencyAliasRow;
        Insert: Omit<
          EvidenceProofIdempotencyAliasRow,
          "created_at"
        > & { created_at?: string };
        Update: Partial<EvidenceProofIdempotencyAliasRow>;
        Relationships: [
          {
            columns: ["proof_id"];
            referencedTable: "evidence_proofs";
            referencedColumns: ["id"];
          },
        ];
      };
      evidence_proof_items: {
        Row: EvidenceProofItemRow;
        Insert: EvidenceProofItemRow;
        Update: Partial<EvidenceProofItemRow>;
        Relationships: [
          {
            columns: ["proof_id"];
            referencedTable: "evidence_proofs";
            referencedColumns: ["id"];
          },
          {
            columns: ["evidence_id"];
            referencedTable: "evidence_events";
            referencedColumns: ["id"];
          },
        ];
      };
      proof_audit_events: {
        Row: ProofAuditEventRow;
        Insert: Omit<ProofAuditEventRow, "id" | "occurred_at"> & {
          id?: string;
          occurred_at?: string;
        };
        Update: Partial<ProofAuditEventRow>;
        Relationships: [
          {
            columns: ["proof_id"];
            referencedTable: "evidence_proofs";
            referencedColumns: ["id"];
          },
          {
            columns: ["disclosure_id"];
            referencedTable: "evidence_disclosures";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

let client: SupabaseClient<Database> | undefined;

export function getSupabaseClient(): SupabaseClient<Database> {
  if (!client) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("Supabase environment variables are missing");
    client = createClient<Database>(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return client;
}

/**
 * Creates a user-scoped Supabase client using SUPABASE_ANON_KEY + user Bearer JWT
 * so PostgreSQL F01 RLS policies are enforced on client-facing SELECT queries.
 */
export function createUserScopedSupabaseClient(
  accessToken: string,
  env: Record<string, string | undefined> = process.env,
): SupabaseClient<Database> {
  const url = env.SUPABASE_URL?.trim();
  const anonKey = env.SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) {
    throw new Error("Supabase user-scoped environment variables are missing");
  }
  return createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    },
  });
}
