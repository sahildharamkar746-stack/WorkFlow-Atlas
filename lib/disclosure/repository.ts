import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { DisclosureGrant } from "@/types/disclosure";

export class DisclosurePersistenceError extends Error {
  readonly status: number;
  readonly code: "INVALID_REQUEST" | "NOT_FOUND" | "FORBIDDEN" | "INTERNAL_ERROR";

  constructor(
    status: number,
    code: "INVALID_REQUEST" | "NOT_FOUND" | "FORBIDDEN" | "INTERNAL_ERROR",
    message: string,
  ) {
    super(message);
    this.name = "DisclosurePersistenceError";
    this.status = status;
    this.code = code;
  }
}

export interface CreateDisclosureInput {
  candidateId: string;
  granteeId: string;
  evidenceIds: string[];
  includeCandidateName: boolean;
  includeOrganization: boolean;
  expiresAt?: string;
}

export interface DisclosureCrudRepository {
  create(input: CreateDisclosureInput): Promise<DisclosureGrant>;
  listForCandidate(params: {
    candidateId: string;
    limit: number;
    offset: number;
  }): Promise<{ data: DisclosureGrant[]; total: number }>;
  listForEmployer(params: {
    granteeId: string;
    now: Date;
    limit: number;
    offset: number;
  }): Promise<{ data: DisclosureGrant[]; total: number }>;
  getById(id: string): Promise<DisclosureGrant | null>;
  revokeForCandidate(params: { id: string; candidateId: string; now: Date }): Promise<DisclosureGrant | null>;
}

interface DisclosureRow {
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
}

function mapRow(row: DisclosureRow): DisclosureGrant {
  return {
    id: row.id,
    candidateId: row.candidate_id,
    granteeId: row.grantee_id,
    evidenceIds: [...row.evidence_ids],
    includeCandidateName: row.include_candidate_name,
    includeOrganization: row.include_organization,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    ...(row.expires_at ? { expiresAt: new Date(row.expires_at).toISOString() } : {}),
    ...(row.revoked_at ? { revokedAt: new Date(row.revoked_at).toISOString() } : {}),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type UntypedSupabaseClient = SupabaseClient<any, "public", any>;

export class SupabaseDisclosureCrudRepository implements DisclosureCrudRepository {
  private readonly client: UntypedSupabaseClient;

  constructor(client: UntypedSupabaseClient) {
    this.client = client;
  }

  async create(input: CreateDisclosureInput): Promise<DisclosureGrant> {
    const { data, error } = await this.client
      .from("evidence_disclosures")
      .insert({
        candidate_id: input.candidateId,
        grantee_id: input.granteeId,
        evidence_ids: [...input.evidenceIds],
        include_candidate_name: input.includeCandidateName,
        include_organization: input.includeOrganization,
        status: "active",
        ...(input.expiresAt !== undefined ? { expires_at: input.expiresAt } : {}),
      })
      .select("*")
      .single();

    if (error) {
      const msg = error.message ?? "";
      if (error.code === "42501" && msg.includes("DISCLOSURE_EVIDENCE_OWNERSHIP_FAILED")) {
        throw new DisclosurePersistenceError(404, "NOT_FOUND", "One or more requested evidence records were not found");
      }
      if (error.code === "22023" || error.code === "23514") {
        throw new DisclosurePersistenceError(400, "INVALID_REQUEST", "Invalid disclosure request");
      }
      throw new DisclosurePersistenceError(500, "INTERNAL_ERROR", "Unable to create disclosure");
    }

    if (!data) {
      throw new DisclosurePersistenceError(500, "INTERNAL_ERROR", "Unable to create disclosure");
    }
    return mapRow(data as DisclosureRow);
  }

  async listForCandidate(params: {
    candidateId: string;
    limit: number;
    offset: number;
  }): Promise<{ data: DisclosureGrant[]; total: number }> {
    const { data, count, error } = await this.client
      .from("evidence_disclosures")
      .select("*", { count: "exact" })
      .eq("candidate_id", params.candidateId)
      .order("created_at", { ascending: false })
      .range(params.offset, params.offset + params.limit - 1);

    if (error || !data || count === null) {
      throw new DisclosurePersistenceError(500, "INTERNAL_ERROR", "Unable to list disclosures");
    }
    return { data: (data as DisclosureRow[]).map(mapRow), total: count };
  }

  async listForEmployer(params: {
    granteeId: string;
    now: Date;
    limit: number;
    offset: number;
  }): Promise<{ data: DisclosureGrant[]; total: number }> {
    const nowIso = params.now.toISOString();
    const { data, count, error } = await this.client
      .from("evidence_disclosures")
      .select("*", { count: "exact" })
      .eq("grantee_id", params.granteeId)
      .eq("status", "active")
      .is("revoked_at", null)
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .order("created_at", { ascending: false })
      .range(params.offset, params.offset + params.limit - 1);

    if (error || !data || count === null) {
      throw new DisclosurePersistenceError(500, "INTERNAL_ERROR", "Unable to list disclosures");
    }
    return { data: (data as DisclosureRow[]).map(mapRow), total: count };
  }

  async getById(id: string): Promise<DisclosureGrant | null> {
    const { data, error } = await this.client
      .from("evidence_disclosures")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) {
      throw new DisclosurePersistenceError(500, "INTERNAL_ERROR", "Unable to retrieve disclosure");
    }
    return data ? mapRow(data as DisclosureRow) : null;
  }

  async revokeForCandidate(params: {
    id: string;
    candidateId: string;
    now: Date;
  }): Promise<DisclosureGrant | null> {
    const existing = await this.getById(params.id);
    if (!existing || existing.candidateId !== params.candidateId) {
      return null;
    }
    if (existing.status === "revoked") {
      return existing;
    }

    const { data, error } = await this.client
      .from("evidence_disclosures")
      .update({
        status: "revoked",
        revoked_at: params.now.toISOString(),
      })
      .eq("id", params.id)
      .eq("candidate_id", params.candidateId)
      .eq("status", "active")
      .select("*")
      .single();

    if (error || !data) {
      throw new DisclosurePersistenceError(500, "INTERNAL_ERROR", "Unable to revoke disclosure");
    }
    return mapRow(data as DisclosureRow);
  }
}

export function createDisclosureServiceClient(url: string, serviceRoleKey: string): UntypedSupabaseClient {
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
