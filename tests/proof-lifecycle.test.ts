import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { InMemoryAuditRepository } from "@/lib/audit/repository";
import { StaticKeyResolver } from "@/lib/crypto/key-registry";
import { createIsolatedEd25519SigningBoundary } from "@/lib/crypto/signing-boundary";
import { createDisclosureAuthorizationService, type DisclosureRepository } from "@/lib/disclosure/authorization";
import { createProofHandlers } from "@/lib/proof/handlers";
import { ProofOrchestrationService } from "@/lib/proof/orchestrator";
import {
  InMemoryProofRepository,
  ProofPersistenceError,
  type EvidenceReadPort,
} from "@/lib/proof/repository";
import {
  SupabaseAtomicProofRepository,
  SupabaseProofRepository,
} from "@/lib/supabase/crypto-adapters";
import type { RequestAuthenticator } from "@/types/auth";
import type { DisclosureGrant } from "@/types/disclosure";
import type { EvidenceEvent } from "@/types/evidence";
import type { ProofArtifact } from "@/types/proof";

const CANDIDATE_A = "11111111-1111-4111-8111-111111111111";
const CANDIDATE_B = "22222222-2222-4222-8222-222222222222";
const EMPLOYER_1 = "33333333-3333-4333-8333-333333333333";
const REVIEWER_1 = "44444444-4444-4444-8444-444444444444";
const EVT_ID = "550e8400-e29b-41d4-a716-446655440001";
const DISCLOSURE_ID = "99999999-9999-4999-8999-999999999991";
const MISSING_PROOF_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const SAMPLE_EVENT: EvidenceEvent = {
  id: EVT_ID,
  persona: "genuine",
  eventType: "task_completed",
  title: "F05 Lifecycle Proof",
  description: "Testing proof lifecycle state transitions and concealment.",
  timestamp: "2026-12-28T10:00:00.000Z",
  durationMinutes: 25,
  source: "synthetic",
  evidenceReference: "pr-f05-1",
};

function createLifecycleTestHarness() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const keyRecord = {
    keyId: "key-f05-1",
    algorithm: "Ed25519",
    publicKey: { format: "spki-pem" as const, key: publicKey.export({ format: "pem", type: "spki" }).toString() },
    status: "active" as const,
    notBefore: "2026-01-01T00:00:00.000Z",
    notAfter: "2027-12-31T00:00:00.000Z",
  };
  const clock = () => new Date("2026-12-28T12:00:00.000Z");
  const keyResolver = new StaticKeyResolver([keyRecord]);
  const signingBoundary = createIsolatedEd25519SigningBoundary({
    keyId: "key-f05-1",
    privateKey: { format: "pkcs8-pem", key: privateKey.export({ format: "pem", type: "pkcs8" }).toString() },
    keyResolver,
    clock,
  });

  const authenticator: RequestAuthenticator = {
    async authenticate(request) {
      const auth = request.headers.get("authorization");
      if (auth === "Bearer cand-a") return { ok: true, actor: { userId: CANDIDATE_A, role: "candidate" } };
      if (auth === "Bearer cand-b") return { ok: true, actor: { userId: CANDIDATE_B, role: "candidate" } };
      if (auth === "Bearer emp-1") return { ok: true, actor: { userId: EMPLOYER_1, role: "employer" } };
      if (auth === "Bearer rev-1") return { ok: true, actor: { userId: REVIEWER_1, role: "reviewer" } };
      return { ok: false, status: 401, code: "UNAUTHORIZED", message: "Unauthorized" };
    },
  };

  const evidenceReader: EvidenceReadPort = {
    async getEventsByIds(ids) {
      return ids.includes(EVT_ID) ? [{ event: SAMPLE_EVENT, candidateId: CANDIDATE_A }] : [];
    },
  };

  const disclosureRepo: DisclosureRepository = {
    async getById(id): Promise<DisclosureGrant | null> {
      if (id !== DISCLOSURE_ID) return null;
      return {
        id: DISCLOSURE_ID,
        candidateId: CANDIDATE_A,
        granteeId: EMPLOYER_1,
        evidenceIds: [EVT_ID],
        includeCandidateName: true,
        includeOrganization: false,
        status: "active",
        createdAt: "2026-12-28T11:00:00.000Z",
      };
    },
  };

  const proofRepository = new InMemoryProofRepository(clock);
  const auditRepository = new InMemoryAuditRepository(clock);
  const orchestrator = new ProofOrchestrationService({
    proofRepository,
    evidenceReader,
    keyResolver,
    signingBoundary,
    auditRepository,
    disclosureAuthorizer: createDisclosureAuthorizationService(disclosureRepo, clock),
    clock,
  });

  return {
    handlers: createProofHandlers({ authenticator, orchestrator, keyResolver }),
    proofRepository,
    auditRepository,
  };
}

async function createSampleProof(handlers: ReturnType<typeof createLifecycleTestHarness>["handlers"], idemKey: string) {
  const res = await handlers.createProof(
    new Request("http://localhost/api/proofs", {
      method: "POST",
      headers: {
        authorization: "Bearer cand-a",
        "content-type": "application/json",
        "idempotency-key": idemKey,
      },
      body: JSON.stringify({ evidenceIds: [EVT_ID] }),
    }),
  );
  expect(res.status).toBe(201);
  const body = (await res.json()) as { data: ProofArtifact };
  return body.data;
}

describe("F05 Proof Lifecycle Security Enforcement", () => {
  it("permits active -> superseded -> revoked, records audit events, and preserves all immutable fields", async () => {
    const { handlers, auditRepository } = createLifecycleTestHarness();
    const created = await createSampleProof(handlers, "770e8400-e29b-41d4-a716-446655440101");
    expect(created.status).toBe("active");

    const supersedeRes = await handlers.transitionProofStatus(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "PATCH",
        headers: {
          authorization: "Bearer cand-a",
          "content-type": "application/json",
        },
        body: JSON.stringify({ status: "superseded", reason: "Rotated to newer evidence bundle" }),
      }),
      created.id,
    );
    expect(supersedeRes.status).toBe(200);
    const superseded = ((await supersedeRes.json()) as { data: ProofArtifact }).data;
    expect(superseded.status).toBe("superseded");

    // Immutable fields preserved
    expect({ ...superseded, status: created.status }).toEqual(created);

    // Revoke from superseded
    const revokeRes = await handlers.transitionProofStatus(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "PATCH",
        headers: {
          authorization: "Bearer cand-a",
          "content-type": "application/json",
        },
        body: JSON.stringify({ status: "revoked", reason: "Key rotation completed" }),
      }),
      created.id,
    );
    expect(revokeRes.status).toBe(200);
    const revoked = ((await revokeRes.json()) as { data: ProofArtifact }).data;
    expect(revoked.status).toBe("revoked");
    expect({ ...revoked, status: created.status }).toEqual(created);

    const audits = await auditRepository.listByProofId(created.id);
    const types = audits.map((a) => a.eventType);
    expect(types).toContain("PROOF_SUPERSEDED");
    expect(types).toContain("PROOF_REVOKED");
  });

  it("permits active -> revoked via DELETE /api/proofs/[id] and blocks terminal transitions from revoked", async () => {
    const { handlers } = createLifecycleTestHarness();
    const created = await createSampleProof(handlers, "770e8400-e29b-41d4-a716-446655440102");

    const deleteRes = await handlers.revokeProof(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "DELETE",
        headers: { authorization: "Bearer cand-a" },
      }),
      created.id,
    );
    expect(deleteRes.status).toBe(200);
    const revoked = ((await deleteRes.json()) as { data: ProofArtifact }).data;
    expect(revoked.status).toBe("revoked");

    // Revoked is terminal: cannot transition to revoked, superseded, or active
    for (const target of ["revoked", "superseded"]) {
      const retryRes = await handlers.transitionProofStatus(
        new Request(`http://localhost/api/proofs/${created.id}`, {
          method: "PATCH",
          headers: {
            authorization: "Bearer cand-a",
            "content-type": "application/json",
          },
          body: JSON.stringify({ status: target }),
        }),
        created.id,
      );
      expect(retryRes.status).toBe(409);
      const errBody = await retryRes.json();
      expect(errBody.error.code).toBe("CONFLICT");
    }

    const activeRes = await handlers.transitionProofStatus(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "PATCH",
        headers: {
          authorization: "Bearer cand-a",
          "content-type": "application/json",
        },
        body: JSON.stringify({ status: "active" }),
      }),
      created.id,
    );
    expect(activeRes.status).toBe(400);
  });

  it("conceals superseded and revoked proofs from employer listing, get, and verify while keeping candidate read access", async () => {
    const { handlers, auditRepository } = createLifecycleTestHarness();
    const created = await createSampleProof(handlers, "770e8400-e29b-41d4-a716-446655440103");

    // Employer sees active proof initially
    const activeListRes = await handlers.listProofs(
      new Request(`http://localhost/api/proofs?disclosureId=${DISCLOSURE_ID}`, {
        headers: { authorization: "Bearer emp-1" },
      }),
    );
    expect(activeListRes.status).toBe(200);
    expect(((await activeListRes.json()) as { data: ProofArtifact[] }).data).toHaveLength(1);

    // Supersede the proof
    const supersedeRes = await handlers.transitionProofStatus(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "PATCH",
        headers: {
          authorization: "Bearer cand-a",
          "content-type": "application/json",
        },
        body: JSON.stringify({ status: "superseded" }),
      }),
      created.id,
    );
    expect(supersedeRes.status).toBe(200);

    // Employer list conceals superseded proof
    const supListRes = await handlers.listProofs(
      new Request(`http://localhost/api/proofs?disclosureId=${DISCLOSURE_ID}`, {
        headers: { authorization: "Bearer emp-1" },
      }),
    );
    expect(supListRes.status).toBe(200);
    const supListBody = (await supListRes.json()) as { data: ProofArtifact[]; pagination: { total: number } };
    expect(supListBody.data).toHaveLength(0);
    expect(supListBody.pagination.total).toBe(0);

    // Employer get and verify conceal superseded proof with 404 NOT_FOUND
    const empGetRes = await handlers.getProof(
      new Request(`http://localhost/api/proofs/${created.id}?disclosureId=${DISCLOSURE_ID}`, {
        headers: { authorization: "Bearer emp-1" },
      }),
      created.id,
    );
    expect(empGetRes.status).toBe(404);

    const empVerifyRes = await handlers.verifyStoredProof(
      new Request(`http://localhost/api/proofs/${created.id}/verify`, {
        method: "POST",
        headers: {
          authorization: "Bearer emp-1",
          "content-type": "application/json",
        },
        body: JSON.stringify({ disclosureId: DISCLOSURE_ID }),
      }),
      created.id,
    );
    expect(empVerifyRes.status).toBe(404);

    // Candidate can still inspect their superseded proof
    const candGetRes = await handlers.getProof(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        headers: { authorization: "Bearer cand-a" },
      }),
      created.id,
    );
    expect(candGetRes.status).toBe(200);
    expect(((await candGetRes.json()) as { data: ProofArtifact }).data.status).toBe("superseded");

    const audits = await auditRepository.listByProofId(created.id);
    expect(audits.some((a) => a.eventType === "PROOF_ACCESS_DENIED" && a.metadata?.reason === "proof_not_active")).toBe(true);
  });

  it("enforces fail-closed authorization and non-enumeration on lifecycle transitions", async () => {
    const { handlers, auditRepository } = createLifecycleTestHarness();
    const created = await createSampleProof(handlers, "770e8400-e29b-41d4-a716-446655440104");

    // Unauthenticated -> 401
    const unauthRes = await handlers.transitionProofStatus(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "revoked" }),
      }),
      created.id,
    );
    expect(unauthRes.status).toBe(401);

    // Employer & Reviewer -> 403 FORBIDDEN (even on missing proof ID, without FK violation)
    for (const token of ["emp-1", "rev-1"]) {
      const roleRes = await handlers.transitionProofStatus(
        new Request(`http://localhost/api/proofs/${MISSING_PROOF_ID}`, {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ status: "revoked" }),
        }),
        MISSING_PROOF_ID,
      );
      expect(roleRes.status).toBe(403);
    }

    // Other candidate -> 404 NOT_FOUND (same as missing proof ID, non-enumerating)
    const otherCandRes = await handlers.transitionProofStatus(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "PATCH",
        headers: {
          authorization: "Bearer cand-b",
          "content-type": "application/json",
        },
        body: JSON.stringify({ status: "revoked" }),
      }),
      created.id,
    );
    expect(otherCandRes.status).toBe(404);

    const missingCandRes = await handlers.transitionProofStatus(
      new Request(`http://localhost/api/proofs/${MISSING_PROOF_ID}`, {
        method: "PATCH",
        headers: {
          authorization: "Bearer cand-b",
          "content-type": "application/json",
        },
        body: JSON.stringify({ status: "revoked" }),
      }),
      MISSING_PROOF_ID,
    );
    expect(missingCandRes.status).toBe(404);

    const candBAudits = await auditRepository.listByActorId(CANDIDATE_B);
    expect(candBAudits.filter((a) => a.eventType === "PROOF_ACCESS_DENIED")).toHaveLength(2);
  });

  it("refuses direct table UPDATE in SupabaseProofRepository and maps transition_evidence_proof_status_atomic RPC SQLSTATEs in SupabaseAtomicProofRepository", async () => {
    const baseRepo = new SupabaseProofRepository({
      from: vi.fn(),
    } as never);

    await expect(
      baseRepo.transitionStatus({
        proofId: MISSING_PROOF_ID,
        candidateId: CANDIDATE_A,
        actorId: CANDIDATE_A,
        actorRole: "candidate",
        targetStatus: "revoked",
      }),
    ).rejects.toMatchObject({ status: 503, code: "SERVICE_UNAVAILABLE" });

    const rpcRow = {
      id: MISSING_PROOF_ID,
      candidate_id: CANDIDATE_A,
      actor_id: CANDIDATE_A,
      crypto_schema_version: 1,
      signature_algorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      digest_algorithm: "sha-256",
      key_id: "key-f05-1",
      evidence_schema_version: 1,
      evidence_ids: [EVT_ID],
      evidence_digest: "a".repeat(64),
      signed_message_digest: "b".repeat(64),
      proof_artifact_digest: "c".repeat(64),
      signature: "A".repeat(86),
      verified_at: "2026-12-28T12:00:00+00:00",
      idempotency_key: "770e8400-e29b-41d4-a716-446655440105",
      request_digest: "d".repeat(64),
      status: "revoked",
      previous_status: "active",
      created_at: "2026-12-28T12:00:00+00:00",
    };

    const fromMock = vi.fn();
    const rpcMock = vi.fn()
      .mockResolvedValueOnce({ data: [rpcRow], error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "42501", message: "PROOF_REVOKED_TERMINAL" } })
      .mockResolvedValueOnce({ data: null, error: { code: "42501", message: "PROOF_OWNERSHIP_OR_EXISTENCE_FAILED" } })
      .mockResolvedValueOnce({ data: null, error: { code: "22023", message: "INVALID_PROOF_TARGET_STATUS" } });

    const atomicRepo = new SupabaseAtomicProofRepository({ rpc: rpcMock, from: fromMock } as never);

    const ok = await atomicRepo.transitionStatus({
      proofId: MISSING_PROOF_ID,
      candidateId: CANDIDATE_A,
      actorId: CANDIDATE_A,
      actorRole: "candidate",
      targetStatus: "revoked",
      reason: "Revoked in test",
    });
    expect(fromMock).not.toHaveBeenCalled();
    expect(ok.artifact.status).toBe("revoked");
    expect(ok.previousStatus).toBe("active");
    expect(ok.auditRecorded).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("transition_evidence_proof_status_atomic", {
      p_proof_id: MISSING_PROOF_ID,
      p_candidate_id: CANDIDATE_A,
      p_actor_id: CANDIDATE_A,
      p_target_status: "revoked",
      p_reason: "Revoked in test",
    });

    await expect(
      atomicRepo.transitionStatus({
        proofId: MISSING_PROOF_ID,
        candidateId: CANDIDATE_A,
        actorId: CANDIDATE_A,
        actorRole: "candidate",
        targetStatus: "superseded",
      }),
    ).rejects.toMatchObject({ status: 409, code: "CONFLICT" });

    await expect(
      atomicRepo.transitionStatus({
        proofId: MISSING_PROOF_ID,
        candidateId: CANDIDATE_B,
        actorId: CANDIDATE_B,
        actorRole: "candidate",
        targetStatus: "revoked",
      }),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    const rpcMock2 = vi.fn()
      .mockResolvedValueOnce({ data: null, error: { code: "42501", message: "CANDIDATE_OWNERSHIP_REQUIRED" } });
    const atomicRepo2 = new SupabaseAtomicProofRepository({ rpc: rpcMock2, from: fromMock } as never);
    await expect(
      atomicRepo2.transitionStatus({
        proofId: MISSING_PROOF_ID,
        candidateId: CANDIDATE_A,
        actorId: CANDIDATE_B,
        actorRole: "candidate",
        targetStatus: "revoked",
      }),
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    await expect(
      atomicRepo.transitionStatus({
        proofId: MISSING_PROOF_ID,
        candidateId: CANDIDATE_A,
        actorId: CANDIDATE_A,
        actorRole: "candidate",
        targetStatus: "superseded",
      }),
    ).rejects.toBeInstanceOf(ProofPersistenceError);
  });

  it("rejects malformed PATCH/DELETE inputs, enforces DELETE authorization/terminal conflicts, and conceals revoked proofs from employers", async () => {
    const { handlers } = createLifecycleTestHarness();
    const created = await createSampleProof(handlers, "770e8400-e29b-41d4-a716-446655440106");

    // Invalid UUID
    const badIdRes = await handlers.transitionProofStatus(
      new Request("http://localhost/api/proofs/not-a-uuid", {
        method: "PATCH",
        headers: { authorization: "Bearer cand-a", "content-type": "application/json" },
        body: JSON.stringify({ status: "revoked" }),
      }),
      "not-a-uuid",
    );
    expect(badIdRes.status).toBe(400);

    // Extra/unknown property rejected by strict schema
    const extraPropRes = await handlers.transitionProofStatus(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "PATCH",
        headers: { authorization: "Bearer cand-a", "content-type": "application/json" },
        body: JSON.stringify({ status: "revoked", candidateId: CANDIDATE_B }),
      }),
      created.id,
    );
    expect(extraPropRes.status).toBe(400);

    // Empty/whitespace reason rejected
    const blankReasonRes = await handlers.transitionProofStatus(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "PATCH",
        headers: { authorization: "Bearer cand-a", "content-type": "application/json" },
        body: JSON.stringify({ status: "revoked", reason: "   " }),
      }),
      created.id,
    );
    expect(blankReasonRes.status).toBe(400);

    // Invalid JSON rejected
    const badJsonRes = await handlers.transitionProofStatus(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "PATCH",
        headers: { authorization: "Bearer cand-a", "content-type": "application/json" },
        body: "{not-json",
      }),
      created.id,
    );
    expect(badJsonRes.status).toBe(400);

    // DELETE authorization checks: unauth -> 401, employer/reviewer -> 403, other candidate -> 404
    const delUnauth = await handlers.revokeProof(
      new Request(`http://localhost/api/proofs/${created.id}`, { method: "DELETE" }),
      created.id,
    );
    expect(delUnauth.status).toBe(401);

    for (const token of ["emp-1", "rev-1"]) {
      const delForbidden = await handlers.revokeProof(
        new Request(`http://localhost/api/proofs/${created.id}`, {
          method: "DELETE",
          headers: { authorization: `Bearer ${token}` },
        }),
        created.id,
      );
      expect(delForbidden.status).toBe(403);
    }

    const delOtherCand = await handlers.revokeProof(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "DELETE",
        headers: { authorization: "Bearer cand-b" },
      }),
      created.id,
    );
    expect(delOtherCand.status).toBe(404);

    // Candidate revokes via DELETE -> 200, second DELETE -> 409 CONFLICT
    const delOk = await handlers.revokeProof(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "DELETE",
        headers: { authorization: "Bearer cand-a" },
      }),
      created.id,
    );
    expect(delOk.status).toBe(200);

    const delAgain = await handlers.revokeProof(
      new Request(`http://localhost/api/proofs/${created.id}`, {
        method: "DELETE",
        headers: { authorization: "Bearer cand-a" },
      }),
      created.id,
    );
    expect(delAgain.status).toBe(409);

    // Employer list, get, and verify all conceal the revoked proof
    const empList = await handlers.listProofs(
      new Request(`http://localhost/api/proofs?disclosureId=${DISCLOSURE_ID}`, {
        headers: { authorization: "Bearer emp-1" },
      }),
    );
    expect(empList.status).toBe(200);
    expect(((await empList.json()) as { data: ProofArtifact[] }).data).toHaveLength(0);

    const empGet = await handlers.getProof(
      new Request(`http://localhost/api/proofs/${created.id}?disclosureId=${DISCLOSURE_ID}`, {
        headers: { authorization: "Bearer emp-1" },
      }),
      created.id,
    );
    expect(empGet.status).toBe(404);

    const empVerify = await handlers.verifyStoredProof(
      new Request(`http://localhost/api/proofs/${created.id}/verify`, {
        method: "POST",
        headers: { authorization: "Bearer emp-1", "content-type": "application/json" },
        body: JSON.stringify({ disclosureId: DISCLOSURE_ID }),
      }),
      created.id,
    );
    expect(empVerify.status).toBe(404);
  });
});
