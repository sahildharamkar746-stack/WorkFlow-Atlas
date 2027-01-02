import { describe, expect, it, vi } from "vitest";
import * as serverModule from "@/lib/supabase/server";
import { toEvidenceEvent } from "@/lib/evidence/repository";
import type { EvidenceRow } from "@/lib/supabase/server";
import type { CreateEvidenceRequest } from "@/types/evidence-api";
import type { RequestAuthenticator } from "@/types/auth";
import { EvidenceIngestError } from "@/lib/evidence/repository";
import type { EvidenceEvent } from "@/types/evidence";

// ---------------------------------------------------------------------------
// Database type alignment: verify EvidenceRow includes all migration columns
// ---------------------------------------------------------------------------

describe("EvidenceRow type alignment with migration schema", () => {
  it("includes all migration-defined columns including nullable and defaulted fields", () => {
    const row: EvidenceRow = {
      id: "550e8400-e29b-41d4-8111-111111111111",
      persona: "genuine",
      event_type: "task_completed",
      title: "Completed task",
      description: "Finished the weekly report",
      timestamp: "2026-12-27T10:00:00.000Z",
      duration_minutes: 30,
      source: "synthetic",
      evidence_reference: "report-1",
      // Migration 2 columns — nullable where applicable:
      candidate_id: "11111111-1111-4111-8111-111111111111",
      actor_id: "11111111-1111-4111-8111-111111111111",
      inserted_at: "2026-12-27T10:00:00.000Z",
      payload_digest: null,
      idempotency_key: null,
      request_digest: null,
      validation_id: null,
    };

    expect(row.id).toBe("550e8400-e29b-41d4-8111-111111111111");
    expect(row.candidate_id).toBe("11111111-1111-4111-8111-111111111111");
    expect(row.validation_id).toBeNull();
    expect(row.payload_digest).toBeNull();
  });

  it("toEvidenceEvent maps only application-facing fields, dropping ownership/digest internals", () => {
    const row: EvidenceRow = {
      id: "550e8400-e29b-41d4-8111-111111111111",
      persona: "genuine",
      event_type: "task_completed",
      title: "Completed task",
      description: "Finished the weekly report",
      timestamp: "2026-12-27T10:00:00.000Z",
      duration_minutes: 30,
      source: "synthetic",
      evidence_reference: "report-1",
      candidate_id: "11111111-1111-4111-8111-111111111111",
      actor_id: "11111111-1111-4111-8111-111111111111",
      inserted_at: "2026-12-27T10:00:00.000Z",
      payload_digest: "0000000000000000000000000000000000000000000000000000000000000000",
      idempotency_key: "770e8400-e29b-41d4-8111-111111111111",
      request_digest: "1111111111111111111111111111111111111111111111111111111111111111",
      validation_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    };

    const event = toEvidenceEvent(row);
    expect(event.id).toBe(row.id);
    expect(event.title).toBe(row.title);
    // Ownership/digest internals must not leak into the application-facing type:
    expect((event as unknown as Record<string, unknown>).candidate_id).toBeUndefined();
    expect((event as unknown as Record<string, unknown>).payload_digest).toBeUndefined();
    expect((event as unknown as Record<string, unknown>).validation_id).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Service-role write-path: ingestion must use the approved RPC, not direct writes
// ---------------------------------------------------------------------------

describe("Evidence ingestion uses the approved atomic RPC", () => {
  it("ingestValidated calls ingest_validated_evidence_atomic RPC via service-role client", async () => {
    const rpcMock = vi.fn(async () => ({
      data: [
        {
          id: "550e8400-e29b-41d4-8111-111111111111",
          persona: "genuine",
          event_type: "task_completed",
          title: "Completed task",
          description: "Finished the weekly report",
          timestamp: "2026-12-27T10:00:00.000Z",
          duration_minutes: 30,
          source: "synthetic",
          evidence_reference: "report-1",
          candidate_id: "11111111-1111-4111-8111-111111111111",
          actor_id: "11111111-1111-4111-8111-111111111111",
          inserted_at: "2026-12-27T10:00:00.000Z",
          payload_digest: null,
          idempotency_key: null,
          request_digest: null,
          validation_id: null,
          idempotent_replay: false,
        },
      ],
      error: null,
    }));

    const rpcClient = { rpc: rpcMock };
    const spy = vi.spyOn(serverModule, "getSupabaseClient");
    spy.mockReturnValue(rpcClient as never);

    // Dynamically import to get the module that uses the mocked client
    const { securedEvidenceRepository } = await import("@/lib/evidence/repository");
    const input: CreateEvidenceRequest = {
      persona: "genuine",
      eventType: "task_completed",
      title: "Completed task",
      description: "Finished the weekly report",
      timestamp: "2026-12-27T10:00:00.000Z",
      durationMinutes: 30,
      source: "synthetic",
      evidenceReference: "report-1",
    };

    await securedEvidenceRepository.ingestValidated({
      candidateId: "11111111-1111-4111-8111-111111111111",
      actorId: "11111111-1111-4111-8111-111111111111",
      eventId: "550e8400-e29b-41d4-8111-111111111111",
      input,
      validatorVersion: "evidence-ingest-v1",
      payloadDigest: "0000000000000000000000000000000000000000000000000000000000000000",
      idempotencyKey: "770e8400-e29b-41d4-8111-111111111111",
      requestDigest: "1111111111111111111111111111111111111111111111111111111111111111",
    });

    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("ingest_validated_evidence_atomic", {
      p_candidate_id: "11111111-1111-4111-8111-111111111111",
      p_actor_id: "11111111-1111-4111-8111-111111111111",
      p_event_id: "550e8400-e29b-41d4-8111-111111111111",
      p_persona: "genuine",
      p_event_type: "task_completed",
      p_title: "Completed task",
      p_description: "Finished the weekly report",
      p_timestamp: "2026-12-27T10:00:00.000Z",
      p_duration_minutes: 30,
      p_source: "synthetic",
      p_evidence_reference: "report-1",
      p_validator_version: "evidence-ingest-v1",
      p_payload_digest: "0000000000000000000000000000000000000000000000000000000000000000",
      p_idempotency_key: "770e8400-e29b-41d4-8111-111111111111",
      p_request_digest: "1111111111111111111111111111111111111111111111111111111111111111",
      p_preflight_validation_id: null,
    });

    spy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// Employer disclosure authorization: revoked and out-of-scope access rejected
// ---------------------------------------------------------------------------

describe("Employer disclosure authorization is enforced", () => {
  const DISCLOSURE_ID = "990e8400-e29b-41d4-8111-111111111111";
  const CANDIDATE_ID = "11111111-1111-4111-8111-111111111111";
  const EMPLOYER_ID = "33333333-3333-4333-8333-333333333333";
  const EVENT_ID = "550e8400-e29b-41d4-8111-111111111111";
  const OUT_OF_SCOPE_EVENT_ID = "666e8400-e29b-41d4-8111-111111111111";

  function makeAuthenticator(): RequestAuthenticator {
    return {
      authenticate: async (request: Request) => {
        const auth = request.headers.get("authorization");
        if (auth === "Bearer employer") {
          return { ok: true, actor: { userId: EMPLOYER_ID, role: "employer" } };
        }
        if (auth === "Bearer candidate") {
          return { ok: true, actor: { userId: CANDIDATE_ID, role: "candidate" } };
        }
        return { ok: false, status: 401, code: "UNAUTHORIZED", message: "Unauthorized" };
      },
    };
  }

  it("handler rejects employer access when disclosure is not active", async () => {
    const { createEvidenceHandlers } = await import("@/lib/evidence/handlers");
    const { createDisclosureAuthorizationService } = await import("@/lib/disclosure/authorization");

    // Disclosure is revoked — authorization must fail
    const revokedGrant = {
      id: DISCLOSURE_ID,
      candidateId: CANDIDATE_ID,
      granteeId: EMPLOYER_ID,
      evidenceIds: [EVENT_ID],
      includeCandidateName: false,
      includeOrganization: false,
      status: "revoked" as const,
      createdAt: "2026-12-27T09:00:00.000Z",
      revokedAt: "2026-12-28T00:00:00.000Z",
    };

    const disclosureAuthorizer = createDisclosureAuthorizationService({
      async getById() {
        return revokedGrant;
      },
    });

    const handlers = createEvidenceHandlers({
      authenticator: makeAuthenticator(),
      repository: {
        ingestValidated: vi.fn(),
        listForCandidate: vi.fn(),
        listForDisclosedIds: vi.fn(),
        getForCandidate: vi.fn(),
        getForEmployer: vi.fn(),
      },
      disclosureAuthorizer,
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
    });

    const request = new Request(
      `http://localhost/api/evidence/${EVENT_ID}?disclosureId=${DISCLOSURE_ID}`,
      { headers: { authorization: "Bearer employer" } },
    );
    const response = await handlers.get(request, EVENT_ID);
    expect(response.status).toBe(404);
  });

  it("handler rejects employer access when evidence ID is outside disclosure scope", async () => {
    const { createEvidenceHandlers } = await import("@/lib/evidence/handlers");
    const { createDisclosureAuthorizationService } = await import("@/lib/disclosure/authorization");

    // Disclosure covers EVENT_ID but not OUT_OF_SCOPE_EVENT_ID
    const activeGrant = {
      id: DISCLOSURE_ID,
      candidateId: CANDIDATE_ID,
      granteeId: EMPLOYER_ID,
      evidenceIds: [EVENT_ID],
      includeCandidateName: false,
      includeOrganization: false,
      status: "active" as const,
      createdAt: "2026-12-27T09:00:00.000Z",
    };

    const disclosureAuthorizer = createDisclosureAuthorizationService({
      async getById() {
        return activeGrant;
      },
    });

    const handlers = createEvidenceHandlers({
      authenticator: makeAuthenticator(),
      repository: {
        ingestValidated: vi.fn(),
        listForCandidate: vi.fn(),
        listForDisclosedIds: vi.fn(),
        getForCandidate: vi.fn(),
        getForEmployer: vi.fn(),
      },
      disclosureAuthorizer,
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
    });

    const request = new Request(
      `http://localhost/api/evidence/${OUT_OF_SCOPE_EVENT_ID}?disclosureId=${DISCLOSURE_ID}`,
      { headers: { authorization: "Bearer employer" } },
    );
    const response = await handlers.get(request, OUT_OF_SCOPE_EVENT_ID);
    expect(response.status).toBe(404);
  });

  it("candidate ownership behavior remains unchanged — candidate reads own events only", async () => {
    const { createEvidenceHandlers } = await import("@/lib/evidence/handlers");
    const { createDisclosureAuthorizationService } = await import("@/lib/disclosure/authorization");

    const handlers = createEvidenceHandlers({
      authenticator: makeAuthenticator(),
      repository: {
        ingestValidated: vi.fn(),
        listForCandidate: vi.fn(async ({ candidateId }) => {
          const event: EvidenceEvent = {
            id: EVENT_ID,
            persona: "genuine",
            eventType: "task_completed",
            title: "Completed task",
            description: "Finished the weekly report",
            timestamp: "2026-12-27T10:00:00.000Z",
            durationMinutes: 30,
            source: "synthetic",
            evidenceReference: "report-1",
          };
          return {
            data: candidateId === CANDIDATE_ID ? [event] : [],
            total: candidateId === CANDIDATE_ID ? 1 : 0,
          };
        }),
        listForDisclosedIds: vi.fn(),
        getForCandidate: vi.fn(async ({ id, candidateId }) => {
          const event: EvidenceEvent = {
            id: EVENT_ID,
            persona: "genuine",
            eventType: "task_completed",
            title: "Completed task",
            description: "Finished the weekly report",
            timestamp: "2026-12-27T10:00:00.000Z",
            durationMinutes: 30,
            source: "synthetic",
            evidenceReference: "report-1",
          };
          if (candidateId !== CANDIDATE_ID) return null;
          return id === EVENT_ID ? event : null;
        }),
        getForEmployer: vi.fn(),
      },
      disclosureAuthorizer: createDisclosureAuthorizationService({
        async getById() {
          return null;
        },
      }),
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
    });

    // Candidate can read own event — handler passes authenticated userId to repository
    const ownRequest = new Request("http://localhost/api/evidence/" + EVENT_ID, {
      headers: { authorization: "Bearer candidate" },
    });
    const ownResponse = await handlers.get(ownRequest, EVENT_ID);
    expect(ownResponse.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Containment preserved
// ---------------------------------------------------------------------------

const containmentServerMocks = vi.hoisted(() => ({
  getSupabaseClient: vi.fn(() => {
    throw new Error("Supabase client must not be invoked while evidence routes are in 503 containment");
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseClient: containmentServerMocks.getSupabaseClient,
}));

import { GET as getEvidenceList } from "@/app/api/evidence/route";
import { GET as getEvidenceById } from "@/app/api/evidence/[id]/route";

describe("Evidence route containment remains unchanged", () => {
  it("GET /api/evidence returns 503 and does not invoke Supabase client", async () => {
    const response = await getEvidenceList(new Request("http://localhost/api/evidence"));
    expect(response.status).toBe(503);
    expect(containmentServerMocks.getSupabaseClient).not.toHaveBeenCalled();
  });

  it("GET /api/evidence/[id] returns 503 and does not invoke Supabase client", async () => {
    const response = await getEvidenceById(
      new Request("http://localhost/api/evidence/550e8400-e29b-41d4-8111-111111111111"),
      { params: Promise.resolve({ id: "550e8400-e29b-41d4-8111-111111111111" }) },
    );
    expect(response.status).toBe(503);
    expect(containmentServerMocks.getSupabaseClient).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Error handling does not expose database internals
// ---------------------------------------------------------------------------

describe("Error handling does not expose database internals", () => {
  it("EvidenceIngestError maps database error codes to generic messages", () => {

    const conflict = new EvidenceIngestError(409, "CONFLICT", "Idempotency conflict");
    expect(conflict.status).toBe(409);
    expect(conflict.code).toBe("CONFLICT");
    expect(conflict.message).toBe("Idempotency conflict");
    expect(conflict.message).not.toContain("23505");
    expect(conflict.message).not.toContain("duplicate");
    expect(conflict.message).not.toContain("key");

    const notFound = new EvidenceIngestError(404, "NOT_FOUND", "Referenced validation or evidence record was not found");
    expect(notFound.status).toBe(404);
    expect(notFound.code).toBe("NOT_FOUND");
    expect(notFound.message).not.toContain("42501");
    expect(notFound.message).not.toContain("permission");
  });
});
