import { describe, expect, it } from "vitest";
import { SupabaseBearerAuthenticator } from "@/lib/auth/authenticator";
import { createDisclosureHandlers } from "@/lib/disclosure/handlers";
import { createReviewerHandlers } from "@/lib/reviewer/handlers";
import type { DisclosureGrant } from "@/types/disclosure";
import type { DisclosureCrudRepository } from "@/lib/disclosure/repository";
import type { ReviewerRepository } from "@/lib/reviewer/repository";
import { createReviewerAuthorizationService } from "@/lib/reviewer/authorization";

const CANDIDATE_ID = "11111111-1111-4111-8111-111111111111";
const EMPLOYER_A_ID = "22222222-2222-4222-8222-222222222222";
const EMPLOYER_B_ID = "33333333-3333-4333-8333-333333333333";
const EVIDENCE_ID = "44444444-4444-4444-8444-444444444444";
const DISCLOSURE_B_ID = "55555555-5555-4555-8555-555555555555";
const DISCLOSURE_A_ID = "66666666-6666-4666-8666-666666666666";

function makeAuthWithPayload(userPayload: Record<string, unknown>) {
  return new SupabaseBearerAuthenticator("https://example.supabase.co", "anon-key", async () => {
    return new Response(JSON.stringify(userPayload), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
}

function makeDisclosureRepo(grants: DisclosureGrant[]): DisclosureCrudRepository {
  return {
    async create() {
      throw new Error("not used");
    },
    async listForCandidate() {
      return { data: [], total: 0 };
    },
    async listForEmployer({ granteeId }) {
      const data = grants.filter((g) => g.granteeId === granteeId && g.status === "active");
      return { data, total: data.length };
    },
    async getById(id) {
      return grants.find((g) => g.id === id) ?? null;
    },
    async revokeForCandidate() {
      return null;
    },
  };
}

function makeReviewerRepo(): ReviewerRepository {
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

const activeGrantForEmployerB: DisclosureGrant = {
  id: DISCLOSURE_B_ID,
  candidateId: CANDIDATE_ID,
  granteeId: EMPLOYER_B_ID,
  evidenceIds: [EVIDENCE_ID],
  includeCandidateName: true,
  includeOrganization: false,
  status: "active",
  createdAt: "2027-01-01T00:00:00.000Z",
};

const activeGrantForEmployerA: DisclosureGrant = {
  id: DISCLOSURE_A_ID,
  candidateId: CANDIDATE_ID,
  granteeId: EMPLOYER_A_ID,
  evidenceIds: [EVIDENCE_ID],
  includeCandidateName: false,
  includeOrganization: false,
  status: "active",
  createdAt: "2027-01-01T00:00:00.000Z",
};

describe("Principal isolation & forged-metadata regression tests", () => {
  it("ignores forged user_metadata.role='reviewer' on a candidate account", async () => {
    const auth = makeAuthWithPayload({
      id: CANDIDATE_ID,
      app_metadata: { role: "candidate" },
      user_metadata: { role: "reviewer", principal_id: EMPLOYER_B_ID },
    });

    const result = await auth.authenticate(
      new Request("https://example.test/api/reviewer", {
        headers: { authorization: "Bearer test-token" },
      }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.actor.role).toBe("candidate");
      expect(result.actor.principalId).toBeUndefined();
    }

    const reviewerHandlers = createReviewerHandlers({
      authenticator: auth,
      repository: makeReviewerRepo(),
      authorization: createReviewerAuthorizationService(),
    });
    const res = await reviewerHandlers.listReviewQueue(
      new Request("https://example.test/api/reviewer", {
        headers: { authorization: "Bearer test-token" },
      }),
    );
    expect(res.status).toBe(403);
  });

  it("denies Employer A with forged app_metadata.principal_id equal to Employer B's userId", async () => {
    const auth = makeAuthWithPayload({
      id: EMPLOYER_A_ID,
      app_metadata: { role: "employer", principal_id: EMPLOYER_B_ID },
    });
    const handlers = createDisclosureHandlers({
      authenticator: auth,
      repository: makeDisclosureRepo([activeGrantForEmployerA, activeGrantForEmployerB]),
      clock: () => new Date("2027-01-02T12:00:00.000Z"),
    });

    const res = await handlers.get(
      new Request(`https://example.test/api/disclosures/${DISCLOSURE_B_ID}`, {
        headers: { authorization: "Bearer test-token" },
      }),
      DISCLOSURE_B_ID,
    );
    expect(res.status).toBe(404);
  });

  it("binds employer authorization strictly to auth.uid() when principal_id is missing", async () => {
    const auth = makeAuthWithPayload({
      id: EMPLOYER_A_ID,
      app_metadata: { role: "employer" },
    });
    const handlers = createDisclosureHandlers({
      authenticator: auth,
      repository: makeDisclosureRepo([activeGrantForEmployerA, activeGrantForEmployerB]),
      clock: () => new Date("2027-01-02T12:00:00.000Z"),
    });

    const ownRes = await handlers.get(
      new Request(`https://example.test/api/disclosures/${DISCLOSURE_A_ID}`, {
        headers: { authorization: "Bearer test-token" },
      }),
      DISCLOSURE_A_ID,
    );
    expect(ownRes.status).toBe(200);

    const otherRes = await handlers.get(
      new Request(`https://example.test/api/disclosures/${DISCLOSURE_B_ID}`, {
        headers: { authorization: "Bearer test-token" },
      }),
      DISCLOSURE_B_ID,
    );
    expect(otherRes.status).toBe(404);
  });

  it("denies expired and revoked disclosure grants to the previously authorized employer", async () => {
    const revokedGrant: DisclosureGrant = {
      ...activeGrantForEmployerA,
      status: "revoked",
      revokedAt: "2027-01-02T10:00:00.000Z",
    };
    const expiredGrant: DisclosureGrant = {
      ...activeGrantForEmployerB,
      granteeId: EMPLOYER_A_ID,
      expiresAt: "2027-01-02T11:00:00.000Z",
    };
    const auth = makeAuthWithPayload({
      id: EMPLOYER_A_ID,
      app_metadata: { role: "employer" },
    });
    const handlers = createDisclosureHandlers({
      authenticator: auth,
      repository: makeDisclosureRepo([revokedGrant, expiredGrant]),
      clock: () => new Date("2027-01-02T12:00:00.000Z"),
    });

    const revokedRes = await handlers.get(
      new Request(`https://example.test/api/disclosures/${revokedGrant.id}`, {
        headers: { authorization: "Bearer test-token" },
      }),
      revokedGrant.id,
    );
    expect(revokedRes.status).toBe(404);

    const expiredRes = await handlers.get(
      new Request(`https://example.test/api/disclosures/${expiredGrant.id}`, {
        headers: { authorization: "Bearer test-token" },
      }),
      expiredGrant.id,
    );
    expect(expiredRes.status).toBe(404);
  });
});
