import { describe, expect, it, vi } from "vitest";
import { createDisclosureAuthorizationService } from "@/lib/disclosure/authorization";
import { createEvidenceHandlers } from "@/lib/evidence/handlers";
import { EvidenceIngestError, toEvidenceEvent, type SecuredEvidenceRepository } from "@/lib/evidence/repository";
import type { RequestAuthenticator } from "@/types/auth";
import type { EvidenceEvent } from "@/types/evidence";
import type { CreateEvidenceRequest } from "@/types/evidence-api";

const CANDIDATE_ID = "11111111-1111-4111-8111-111111111111";
const EMPLOYER_ID = "33333333-3333-4333-8333-333333333333";
const REVIEWER_ID = "44444444-4444-4444-8444-444444444444";
const IDEM_KEY = "770e8400-e29b-41d4-a716-446655440001";
const DISCLOSURE_ID = "990e8400-e29b-41d4-a716-446655440001";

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
const event: EvidenceEvent = { id: "550e8400-e29b-41d4-a716-446655440000", ...input };

function makeAuthenticator(): RequestAuthenticator {
  return {
    async authenticate(request: Request) {
      const auth = request.headers.get("authorization");
      if (auth === "Bearer candidate") {
        return { ok: true, actor: { userId: CANDIDATE_ID, role: "candidate" } };
      }
      if (auth === "Bearer employer") {
        return { ok: true, actor: { userId: EMPLOYER_ID, role: "employer" } };
      }
      if (auth === "Bearer reviewer") {
        return { ok: true, actor: { userId: REVIEWER_ID, role: "reviewer" } };
      }
      return { ok: false, status: 401, code: "UNAUTHORIZED", message: "Unauthorized" };
    },
  };
}

function makeRepository(): SecuredEvidenceRepository {
  return {
    ingestValidated: vi.fn(async (params) => ({
      event: { id: params.eventId, ...params.input },
      idempotentReplay: false,
    })),
    listForCandidate: vi.fn(async () => ({ data: [event], total: 1 })),
    listForDisclosedIds: vi.fn(async () => ({ data: [event], total: 1 })),
    getForCandidate: vi.fn(async ({ id }) => (id === event.id ? event : null)),
    getForEmployer: vi.fn(async ({ id }) => (id === event.id ? event : null)),
  };
}

function makeHandlers(repo = makeRepository()) {
  const grant = {
    id: DISCLOSURE_ID,
    candidateId: CANDIDATE_ID,
    granteeId: EMPLOYER_ID,
    evidenceIds: [event.id],
    includeCandidateName: false,
    includeOrganization: false,
    status: "active" as const,
    createdAt: "2026-12-27T09:00:00.000Z",
  };
  return {
    repo,
    handlers: createEvidenceHandlers({
      authenticator: makeAuthenticator(),
      repository: repo,
      disclosureAuthorizer: createDisclosureAuthorizationService({
        async getById(id) {
          return id === DISCLOSURE_ID ? grant : null;
        },
      }),
      clock: () => new Date("2026-12-27T12:00:00.000Z"),
    }),
  };
}

function post(body: unknown, token = "Bearer candidate", idemKey: string | null = IDEM_KEY) {
  const headers = new Headers({ "content-type": "application/json" });
  if (token) headers.set("authorization", token);
  if (idemKey !== null) headers.set("idempotency-key", idemKey);
  return new Request("http://localhost/api/evidence", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("secured evidence API handlers (F03 / AD-01 / AD-04 / AD-05)", () => {
  it("requires authentication (401) and candidate role (403) on POST", async () => {
    const { handlers, repo } = makeHandlers();
    expect((await handlers.create(post(input, ""))).status).toBe(401);
    expect((await handlers.create(post(input, "Bearer employer"))).status).toBe(403);
    expect((await handlers.create(post(input, "Bearer reviewer"))).status).toBe(403);
    expect(repo.ingestValidated).not.toHaveBeenCalled();
  });

  it("requires valid UUID Idempotency-Key header on POST", async () => {
    const { handlers, repo } = makeHandlers();
    expect((await handlers.create(post(input, "Bearer candidate", null))).status).toBe(400);
    expect((await handlers.create(post(input, "Bearer candidate", "not-a-uuid"))).status).toBe(400);
    expect(repo.ingestValidated).not.toHaveBeenCalled();
  });

  it("validates, computes 64-hex payload_digest & request_digest, and ingests atomically", async () => {
    const { handlers, repo } = makeHandlers();
    const response = await handlers.create(post({ ...input, title: "  Completed task  " }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.idempotentReplay).toBe(false);
    expect(body.data.title).toBe("Completed task");
    expect(repo.ingestValidated).toHaveBeenCalledWith(
      expect.objectContaining({
        candidateId: CANDIDATE_ID,
        actorId: CANDIDATE_ID,
        idempotencyKey: IDEM_KEY,
        payloadDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
        requestDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    );
  });

  it("maps idempotent replay (200), conflict (409), and preflight mismatch (422)", async () => {
    const { handlers, repo } = makeHandlers();
    vi.mocked(repo.ingestValidated)
      .mockResolvedValueOnce({ event, idempotentReplay: true })
      .mockRejectedValueOnce(new EvidenceIngestError(409, "CONFLICT", "Conflict"))
      .mockRejectedValueOnce(new EvidenceIngestError(422, "VALIDATION_FAILED", "Mismatch"));

    expect((await handlers.create(post(input))).status).toBe(200);
    expect((await handlers.create(post(input))).status).toBe(409);
    expect((await handlers.create(post(input))).status).toBe(422);
  });

  it.each([
    { persona: "unknown" },
    { durationMinutes: 0 },
    { durationMinutes: 1.5 },
    { timestamp: "yesterday" },
    { title: " " },
    { extraField: true },
  ])("rejects invalid input %j with 400 INVALID_REQUEST", async (change) => {
    const { handlers, repo } = makeHandlers();
    const response = await handlers.create(post({ ...input, ...change }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("INVALID_REQUEST");
    expect(repo.ingestValidated).not.toHaveBeenCalled();
  });

  it("enforces candidate & employer disclosure scoping on GET list and GET by id", async () => {
    const { handlers } = makeHandlers();

    // Candidate list & get
    const candList = await handlers.list(
      new Request("http://localhost/api/evidence?limit=10&offset=2", {
        headers: { authorization: "Bearer candidate" },
      }),
    );
    expect(candList.status).toBe(200);
    expect(await candList.json()).toEqual({ data: [event], pagination: { limit: 10, offset: 2, total: 1 } });

    // Candidate cannot pass disclosureId
    expect(
      (
        await handlers.list(
          new Request(`http://localhost/api/evidence?disclosureId=${DISCLOSURE_ID}`, {
            headers: { authorization: "Bearer candidate" },
          }),
        )
      ).status,
    ).toBe(403);

    // Employer requires disclosureId (403 if missing), gets 404 on unknown disclosureId
    expect(
      (
        await handlers.list(
          new Request("http://localhost/api/evidence", {
            headers: { authorization: "Bearer employer" },
          }),
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await handlers.list(
          new Request("http://localhost/api/evidence?disclosureId=990e8400-e29b-41d4-a716-446655449999", {
            headers: { authorization: "Bearer employer" },
          }),
        )
      ).status,
    ).toBe(404);

    // Employer with active disclosure succeeds
    expect(
      (
        await handlers.get(
          new Request(`http://localhost/api/evidence/${event.id}?disclosureId=${DISCLOSURE_ID}`, {
            headers: { authorization: "Bearer employer" },
          }),
          event.id,
        )
      ).status,
    ).toBe(200);

    // Employer requesting unshared evidence ID -> 404 (AD-05)
    expect(
      (
        await handlers.get(
          new Request(`http://localhost/api/evidence/550e8400-e29b-41d4-a716-446655440099?disclosureId=${DISCLOSURE_ID}`, {
            headers: { authorization: "Bearer employer" },
          }),
          "550e8400-e29b-41d4-a716-446655440099",
        )
      ).status,
    ).toBe(404);

    // Reviewer denied (403)
    expect(
      (
        await handlers.list(
          new Request("http://localhost/api/evidence", {
            headers: { authorization: "Bearer reviewer" },
          }),
        )
      ).status,
    ).toBe(403);
  });
});

it("maps database columns to the existing evidence contract", () => {
  expect(
    toEvidenceEvent({
      id: event.id,
      persona: input.persona,
      event_type: input.eventType,
      title: input.title,
      description: input.description,
      timestamp: "2026-12-27T12:00:00+02:00",
      duration_minutes: input.durationMinutes,
      source: input.source,
      evidence_reference: input.evidenceReference,
      candidate_id: null,
      actor_id: null,
      inserted_at: "2026-12-27T12:00:00+02:00",
      payload_digest: null,
      idempotency_key: null,
      request_digest: null,
      validation_id: null,
    }),
  ).toEqual(event);
});
