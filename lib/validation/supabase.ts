import type { EvidenceValidationResult } from "../../types/validation.ts";
import { DuplicateValidationSubmissionError, type OwnedValidationRepository, type ValidationAuthenticator } from "./http.ts";

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export class SupabaseValidationAuthenticator implements ValidationAuthenticator {
  private readonly url: string;
  private readonly anonKey: string;
  private readonly fetcher: FetchLike;

  constructor(url: string, anonKey: string, fetcher: FetchLike = fetch) {
    this.url = url.replace(/\/$/, "");
    this.anonKey = anonKey;
    this.fetcher = fetcher;
  }

  async userIdForBearerToken(token: string): Promise<string | null> {
    const response = await this.fetcher(`${this.url}/auth/v1/user`, {
      method: "GET",
      headers: { apikey: this.anonKey, authorization: `Bearer ${token}` },
    });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error("Supabase Auth request failed");
    const body: unknown = await response.json();
    if (!body || typeof body !== "object" || typeof (body as Record<string, unknown>).id !== "string") return null;
    return (body as Record<string, unknown>).id as string;
  }
}

export class SupabaseValidationRepository implements OwnedValidationRepository {
  private readonly url: string;
  private readonly serviceRoleKey: string;
  private readonly fetcher: FetchLike;

  constructor(url: string, serviceRoleKey: string, fetcher: FetchLike = fetch) {
    this.url = url.replace(/\/$/, "");
    this.serviceRoleKey = serviceRoleKey;
    this.fetcher = fetcher;
  }

  async save(_result: EvidenceValidationResult, _submission: unknown): Promise<EvidenceValidationResult> {
    throw new Error("Authenticated user context is required for validation persistence");
  }

  async saveForUser(userId: string, idempotencyKey: string, result: EvidenceValidationResult, submission: unknown): Promise<EvidenceValidationResult> {
    const body = submission && typeof submission === "object" ? submission as Record<string, unknown> : {};
    const event = body.event && typeof body.event === "object" ? body.event as Record<string, unknown> : {};
    const record = {
      actor_id: userId,
      event_id: typeof event.id === "string" ? event.id : null,
      evidence_reference: typeof event.evidenceReference === "string" ? event.evidenceReference : null,
      schema_version: result.schemaVersion,
      validator_version: result.validatorVersion,
      status: result.status,
      failure_reasons: result.issues,
      idempotency_key: idempotencyKey,
    };
    const response = await this.fetcher(`${this.url}/rest/v1/evidence_validation_results?select=id,created_at`, {
      method: "POST",
      headers: {
        apikey: this.serviceRoleKey,
        authorization: `Bearer ${this.serviceRoleKey}`,
        "content-type": "application/json",
        prefer: "return=representation",
      },
      body: JSON.stringify(record),
    });
    if (response.status === 409) throw new DuplicateValidationSubmissionError();
    if (!response.ok) throw new Error("Validation result persistence failed");
    const rows: unknown = await response.json();
    if (!Array.isArray(rows) || !rows[0] || typeof rows[0] !== "object") throw new Error("Validation result persistence returned an invalid response");
    const persisted = rows[0] as Record<string, unknown>;
    if (typeof persisted.id !== "string" || typeof persisted.created_at !== "string") throw new Error("Validation result persistence omitted identifiers");
    return { ...result, id: persisted.id, actorId: userId, createdAt: persisted.created_at };
  }
}
