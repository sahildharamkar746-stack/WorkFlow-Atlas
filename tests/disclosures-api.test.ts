import { describe, expect, it } from "vitest";
import { createDisclosureHandlers } from "@/lib/disclosure/handlers";
import type { CreateDisclosureInput, DisclosureCrudRepository } from "@/lib/disclosure/repository";
import type { RequestAuthenticator } from "@/types/auth";
import type { DisclosureGrant } from "@/types/disclosure";

const CANDIDATE_A = "11111111-1111-4111-8111-111111111111";
const CANDIDATE_B = "22222222-2222-4222-8222-222222222222";
const EMPLOYER_1 = "33333333-3333-4333-8333-333333333333";
const EMPLOYER_2 = "33333333-3333-4333-8333-333333333334";
const REVIEWER_1 = "44444444-4444-4444-8444-444444444444";
const EVT_1 = "550e8400-e29b-41d4-a716-446655440001";

function makeAuth(): RequestAuthenticator {
  return {
    async authenticate(request: Request) {
      const token = request.headers.get("authorization");
      if (token === "Bearer candA") return { ok: true, actor: { userId: CANDIDATE_A, role: "candidate" } };
      if (token === "Bearer candB") return { ok: true, actor: { userId: CANDIDATE_B, role: "candidate" } };
      if (token === "Bearer emp1") return { ok: true, actor: { userId: EMPLOYER_1, role: "employer" } };
      if (token === "Bearer emp2") return { ok: true, actor: { userId: EMPLOYER_2, role: "employer" } };
      if (token === "Bearer rev1") return { ok: true, actor: { userId: REVIEWER_1, role: "reviewer" } };
      return { ok: false, status: 401, code: "UNAUTHORIZED", message: "Unauthorized" };
    },
  };
}

function makeInMemoryRepo(): DisclosureCrudRepository {
  const store = new Map<string, DisclosureGrant>();
  let seq = 1;
  return {
    async create(input: CreateDisclosureInput) {
      const id = `990e8400-e29b-41d4-a716-44665544000${seq++}`;
      const grant: DisclosureGrant = {
        id,
        candidateId: input.candidateId,
        granteeId: input.granteeId,
        evidenceIds: [...input.evidenceIds],
        includeCandidateName: input.includeCandidateName,
        includeOrganization: input.includeOrganization,
        status: "active",
        createdAt: "2026-12-28T10:00:00.000Z",
        ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
      };
      store.set(id, grant);
      return grant;
    },
    async listForCandidate({ candidateId, limit, offset }) {
      const all = Array.from(store.values()).filter((d) => d.candidateId === candidateId);
      return { data: all.slice(offset, offset + limit), total: all.length };
    },
    async listForEmployer({ granteeId, now, limit, offset }) {
      const all = Array.from(store.values()).filter(
        (d) =>
          d.granteeId === granteeId &&
          d.status === "active" &&
          !d.revokedAt &&
          (!d.expiresAt || Date.parse(d.expiresAt) > now.getTime()),
      );
      return { data: all.slice(offset, offset + limit), total: all.length };
    },
    async getById(id) {
      return store.get(id) ?? null;
    },
    async revokeForCandidate({ id, candidateId, now }) {
      const existing = store.get(id);
      if (!existing || existing.candidateId !== candidateId) return null;
      if (existing.status === "revoked") return existing;
      const updated: DisclosureGrant = { ...existing, status: "revoked", revokedAt: now.toISOString() };
      store.set(id, updated);
      return updated;
    },
  };
}

describe("Disclosures CRUD handlers (F12 / AD-04 / AD-05)", () => {
  it("supports candidate create -> employer read -> candidate soft revoke -> employer 404", async () => {
    const handlers = createDisclosureHandlers({
      authenticator: makeAuth(),
      repository: makeInMemoryRepo(),
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
    });

    // Employer & reviewer cannot create disclosures (403)
    const empCreate = await handlers.create(
      new Request("http://localhost/api/disclosures", {
        method: "POST",
        headers: { authorization: "Bearer emp1", "content-type": "application/json" },
        body: JSON.stringify({ granteeId: EMPLOYER_1, evidenceIds: [EVT_1] }),
      }),
    );
    expect(empCreate.status).toBe(403);

    // Self-disclosure rejected (400)
    const selfCreate = await handlers.create(
      new Request("http://localhost/api/disclosures", {
        method: "POST",
        headers: { authorization: "Bearer candA", "content-type": "application/json" },
        body: JSON.stringify({ granteeId: CANDIDATE_A, evidenceIds: [EVT_1] }),
      }),
    );
    expect(selfCreate.status).toBe(400);

    // Candidate A creates disclosure for Employer 1
    const createdRes = await handlers.create(
      new Request("http://localhost/api/disclosures", {
        method: "POST",
        headers: { authorization: "Bearer candA", "content-type": "application/json" },
        body: JSON.stringify({ granteeId: EMPLOYER_1, evidenceIds: [EVT_1] }),
      }),
    );
    expect(createdRes.status).toBe(201);
    const created = (await createdRes.json()).data as DisclosureGrant;

    // Employer 1 can read; Candidate B & Employer 2 get 404; Reviewer gets 403
    expect(
      (await handlers.get(new Request(`http://localhost/api/disclosures/${created.id}`, { headers: { authorization: "Bearer emp1" } }), created.id)).status,
    ).toBe(200);
    expect(
      (await handlers.get(new Request(`http://localhost/api/disclosures/${created.id}`, { headers: { authorization: "Bearer candB" } }), created.id)).status,
    ).toBe(404);
    expect(
      (await handlers.get(new Request(`http://localhost/api/disclosures/${created.id}`, { headers: { authorization: "Bearer emp2" } }), created.id)).status,
    ).toBe(404);
    expect(
      (await handlers.get(new Request(`http://localhost/api/disclosures/${created.id}`, { headers: { authorization: "Bearer rev1" } }), created.id)).status,
    ).toBe(403);

    // Candidate B cannot revoke Candidate A's disclosure (404)
    expect(
      (await handlers.revoke(new Request(`http://localhost/api/disclosures/${created.id}`, { method: "DELETE", headers: { authorization: "Bearer candB" } }), created.id)).status,
    ).toBe(404);

    // Candidate A revokes disclosure -> 200; Employer 1 now gets 404
    const revokeRes = await handlers.revoke(
      new Request(`http://localhost/api/disclosures/${created.id}`, {
        method: "DELETE",
        headers: { authorization: "Bearer candA" },
      }),
      created.id,
    );
    expect(revokeRes.status).toBe(200);
    expect((await revokeRes.json()).data.status).toBe("revoked");

    expect(
      (await handlers.get(new Request(`http://localhost/api/disclosures/${created.id}`, { headers: { authorization: "Bearer emp1" } }), created.id)).status,
    ).toBe(404);
  });
});
