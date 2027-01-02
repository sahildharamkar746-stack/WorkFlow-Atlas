import { describe, expect, it } from "vitest";
import { createReviewerHandlers } from "@/lib/reviewer/handlers";
import type { ReviewerRepository } from "@/lib/reviewer/repository";
import type { RequestAuthenticator } from "@/types/auth";
import type { ReviewerAuthorizationPort } from "@/types/reviewer";
import type { AuditRepository } from "@/lib/audit/repository";
import type { ProofAuditEvent } from "@/types/audit";

const REVIEWER_ID = "11111111-1111-4111-8111-111111111111";
const CANDIDATE_ID = "22222222-2222-4222-8222-222222222222";
const EMPLOYER_ID = "33333333-3333-4333-8333-333333333333";

function makeAuth(role: string, userId: string): RequestAuthenticator {
  return {
    async authenticate(request: Request) {
      const token = request.headers.get("authorization");
      const expectedToken = `Bearer ${role}-${userId}`;
      if (token === expectedToken) {
        return { ok: true, actor: { userId, role: role as "candidate" | "employer" | "reviewer" } };
      }
      return { ok: false, status: 401, code: "UNAUTHORIZED", message: "Unauthorized" };
    },
  };
}

function makeInMemoryRepo(): ReviewerRepository {
  return {
    async listReviewQueue() {
      return { data: [], total: 0 };
    },
    async getEvidenceForReview() {
      return null;
    },
    async getProofForReview() {
      return null;
    },
    async getEvidenceEventsByIds() {
      return [];
    },
  };
}

function makeInMemoryAuthz(role: string): ReviewerAuthorizationPort {
  return {
    async authorizeReviewerAccess(params) {
      if (params.actorRole !== "reviewer") {
        return { authorized: false, reasonCode: "REVIEWER_ROLE_REQUIRED", metadata: { operation: params.operation } };
      }
      return { authorized: true, actorId: params.actorId, metadata: { operation: params.operation } };
    },
  };
}

function makeInMemoryAudit(): AuditRepository {
  const events: ProofAuditEvent[] = [];
  return {
    async record(input) {
      const event: ProofAuditEvent = {
        id: "audit-1",
        eventType: input.eventType,
        actorId: input.actorId,
        actorRole: input.actorRole,
        evidenceIds: [...input.evidenceIds],
        occurredAt: new Date().toISOString(),
      };
      events.push(event);
      return event;
    },
    async listByProofId() {
      return [];
    },
    async listByActorId() {
      return events;
    },
  };
}

describe("Reviewer API handlers (F13)", () => {
  it("Reviewer A can access the queue", async () => {
    const handlers = createReviewerHandlers({
      authenticator: makeAuth("reviewer", REVIEWER_ID),
      repository: makeInMemoryRepo(),
      authorization: makeInMemoryAuthz("reviewer"),
      auditRepository: makeInMemoryAudit(),
    });

    const res = await handlers.listReviewQueue(
      new Request("http://localhost/api/reviewer?limit=10&offset=0", {
        headers: { authorization: `Bearer reviewer-${REVIEWER_ID}` },
      }),
    );
    expect(res.status).toBe(200);
  });

  it("Unauthenticated reviewer queue request returns 401", async () => {
    const handlers = createReviewerHandlers({
      authenticator: makeAuth("reviewer", REVIEWER_ID),
      repository: makeInMemoryRepo(),
      authorization: makeInMemoryAuthz("reviewer"),
      auditRepository: makeInMemoryAudit(),
    });

    const res = await handlers.listReviewQueue(
      new Request("http://localhost/api/reviewer?limit=10&offset=0", {
        headers: {},
      }),
    );
    expect(res.status).toBe(401);
  });

  it("Candidate cannot access reviewer queue", async () => {
    const handlers = createReviewerHandlers({
      authenticator: makeAuth("candidate", CANDIDATE_ID),
      repository: makeInMemoryRepo(),
      authorization: makeInMemoryAuthz("candidate"),
      auditRepository: makeInMemoryAudit(),
    });

    const res = await handlers.listReviewQueue(
      new Request("http://localhost/api/reviewer?limit=10&offset=0", {
        headers: { authorization: `Bearer candidate-${CANDIDATE_ID}` },
      }),
    );
    expect(res.status).toBe(403);
  });

  it("Employer cannot access reviewer queue", async () => {
    const handlers = createReviewerHandlers({
      authenticator: makeAuth("employer", EMPLOYER_ID),
      repository: makeInMemoryRepo(),
      authorization: makeInMemoryAuthz("employer"),
      auditRepository: makeInMemoryAudit(),
    });

    const res = await handlers.listReviewQueue(
      new Request("http://localhost/api/reviewer?limit=10&offset=0", {
        headers: { authorization: `Bearer employer-${EMPLOYER_ID}` },
      }),
    );
    expect(res.status).toBe(403);
  });

  it("Invalid pagination is rejected safely", async () => {
    const handlers = createReviewerHandlers({
      authenticator: makeAuth("reviewer", REVIEWER_ID),
      repository: makeInMemoryRepo(),
      authorization: makeInMemoryAuthz("reviewer"),
      auditRepository: makeInMemoryAudit(),
    });

    const res = await handlers.listReviewQueue(
      new Request("http://localhost/api/reviewer?limit=abc&offset=0", {
        headers: { authorization: `Bearer reviewer-${REVIEWER_ID}` },
      }),
    );
    expect(res.status).toBe(400);
  });

  it("Invalid evidence ID is handled safely", async () => {
    const handlers = createReviewerHandlers({
      authenticator: makeAuth("reviewer", REVIEWER_ID),
      repository: makeInMemoryRepo(),
      authorization: makeInMemoryAuthz("reviewer"),
      auditRepository: makeInMemoryAudit(),
    });

    const res = await handlers.getEvidenceForReview(
      new Request("http://localhost/api/reviewer/evidence/not-a-uuid", {
        headers: { authorization: `Bearer reviewer-${REVIEWER_ID}` },
      }),
      "not-a-uuid",
    );
    expect(res.status).toBe(400);
  });

  it("Non-existent proof returns 404", async () => {
    const handlers = createReviewerHandlers({
      authenticator: makeAuth("reviewer", REVIEWER_ID),
      repository: makeInMemoryRepo(),
      authorization: makeInMemoryAuthz("reviewer"),
      auditRepository: makeInMemoryAudit(),
    });

    const res = await handlers.getProofForReview(
      new Request("http://localhost/api/reviewer/proofs/00000000-0000-0000-0000-000000000000", {
        headers: { authorization: `Bearer reviewer-${REVIEWER_ID}` },
      }),
      "00000000-0000-0000-0000-000000000000",
    );
    expect(res.status).toBe(404);
  });

  it("Reviewer evidence inspection returns audit event", async () => {
    const auditEvents: Array<{ eventType: string }> = [];
    const auditRepo: AuditRepository = {
      async record(input) {
        const event: ProofAuditEvent = {
          id: "audit-1",
          eventType: input.eventType,
          actorId: input.actorId,
          actorRole: input.actorRole,
          evidenceIds: [...input.evidenceIds],
          occurredAt: new Date().toISOString(),
        };
        auditEvents.push({ eventType: input.eventType });
        return event;
      },
      async listByProofId() {
        return [];
      },
      async listByActorId() {
        return [];
      },
    };

    const handlers = createReviewerHandlers({
      authenticator: makeAuth("reviewer", REVIEWER_ID),
      repository: makeInMemoryRepo(),
      authorization: makeInMemoryAuthz("reviewer"),
      auditRepository: auditRepo,
    });

    const res = await handlers.getEvidenceForReview(
      new Request("http://localhost/api/reviewer/evidence/00000000-0000-0000-0000-000000000000", {
        headers: { authorization: `Bearer reviewer-${REVIEWER_ID}` },
      }),
      "00000000-0000-0000-0000-000000000000",
    );
    expect(res.status).toBe(404);
    expect(auditEvents.some((e) => e.eventType === "REVIEWER_EVIDENCE_VIEWED" || e.eventType === "REVIEWER_ACCESS_DENIED")).toBe(true);
  });
});
