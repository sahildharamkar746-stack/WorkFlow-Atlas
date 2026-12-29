import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { InMemoryAuditRepository } from "@/lib/audit/repository";
import { StaticKeyResolver } from "@/lib/crypto/key-registry";
import { createIsolatedEd25519SigningBoundary, createUnconfiguredSigningBoundary } from "@/lib/crypto/signing-boundary";
import { createDisclosureAuthorizationService, type DisclosureRepository } from "@/lib/disclosure/authorization";
import { createProofHandlers } from "@/lib/proof/handlers";
import { ProofOrchestrationService } from "@/lib/proof/orchestrator";
import { InMemoryProofRepository, type EvidenceReadPort } from "@/lib/proof/repository";
import type { RequestAuthenticator } from "@/types/auth";
import type { DisclosureGrant } from "@/types/disclosure";
import type { EvidenceEvent } from "@/types/evidence";

const CANDIDATE_ID = "11111111-1111-4111-8111-111111111111";
const EMPLOYER_ID = "33333333-3333-4333-8333-333333333333";
const EVT_ID = "550e8400-e29b-41d4-a716-446655440001";
const DISCLOSURE_ID = "99999999-9999-4999-8999-999999999991";

const SAMPLE_EVENT: EvidenceEvent = {
  id: EVT_ID,
  persona: "genuine",
  eventType: "task_completed",
  title: "API Contract Proof",
  description: "End-to-end HTTP proof lifecycle.",
  timestamp: "2026-12-28T10:00:00.000Z",
  durationMinutes: 20,
  source: "synthetic",
  evidenceReference: "pr-200",
};

function createTestApi(options: { unconfiguredSigner?: boolean } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const keyRecord = {
    keyId: "key-http-1",
    algorithm: "Ed25519",
    publicKey: { format: "spki-pem" as const, key: publicKey.export({ format: "pem", type: "spki" }).toString() },
    status: "active" as const,
    notBefore: "2026-01-01T00:00:00.000Z",
    notAfter: "2027-12-31T00:00:00.000Z",
  };
  const clock = () => new Date("2026-12-28T12:00:00.000Z");
  const keyResolver = new StaticKeyResolver([keyRecord]);
  const signingBoundary = options.unconfiguredSigner
    ? createUnconfiguredSigningBoundary()
    : createIsolatedEd25519SigningBoundary({
        keyId: "key-http-1",
        privateKey: { format: "pkcs8-pem", key: privateKey.export({ format: "pem", type: "pkcs8" }).toString() },
        keyResolver,
        clock,
      });

  const authenticator: RequestAuthenticator = {
    async authenticate(request) {
      const auth = request.headers.get("authorization");
      if (auth === "Bearer cand-token") return { ok: true, actor: { userId: CANDIDATE_ID, role: "candidate" } };
      if (auth === "Bearer emp-token") return { ok: true, actor: { userId: EMPLOYER_ID, role: "employer" } };
      return { ok: false, status: 401, code: "UNAUTHORIZED", message: "Unauthorized" };
    },
  };

  const evidenceReader: EvidenceReadPort = {
    async getEventsByIds(ids) {
      return ids.includes(EVT_ID) ? [{ event: SAMPLE_EVENT, candidateId: CANDIDATE_ID }] : [];
    },
  };

  const disclosureRepo: DisclosureRepository = {
    async getById(id): Promise<DisclosureGrant | null> {
      if (id !== DISCLOSURE_ID) return null;
      return {
        id: DISCLOSURE_ID,
        candidateId: CANDIDATE_ID,
        granteeId: EMPLOYER_ID,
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
    auditRepository,
  };
}

describe("Proof & verification HTTP handlers", () => {
  it("enforces authentication, idempotency headers, validation, and 503 fail-closed signing errors", async () => {
    const { handlers } = createTestApi();

    const noAuth = await handlers.createProof(
      new Request("http://localhost/api/proofs", {
        method: "POST",
        headers: { "idempotency-key": "11111111-1111-4111-8111-111111111111" },
        body: JSON.stringify({ evidenceIds: [EVT_ID] }),
      }),
    );
    expect(noAuth.status).toBe(401);

    const badIdem = await handlers.createProof(
      new Request("http://localhost/api/proofs", {
        method: "POST",
        headers: { authorization: "Bearer cand-token", "idempotency-key": "not-a-uuid" },
        body: JSON.stringify({ evidenceIds: [EVT_ID] }),
      }),
    );
    expect(badIdem.status).toBe(400);

    const dupIds = await handlers.createProof(
      new Request("http://localhost/api/proofs", {
        method: "POST",
        headers: {
          authorization: "Bearer cand-token",
          "idempotency-key": "11111111-1111-4111-8111-111111111111",
        },
        body: JSON.stringify({ evidenceIds: [EVT_ID, EVT_ID] }),
      }),
    );
    expect(dupIds.status).toBe(400);

    const unconfigured = createTestApi({ unconfiguredSigner: true });
    const signerDown = await unconfigured.handlers.createProof(
      new Request("http://localhost/api/proofs", {
        method: "POST",
        headers: {
          authorization: "Bearer cand-token",
          "idempotency-key": "11111111-1111-4111-8111-111111111111",
        },
        body: JSON.stringify({ evidenceIds: [EVT_ID] }),
      }),
    );
    expect(signerDown.status).toBe(503);
    expect((await signerDown.json()).error.code).toBe("SIGNING_UNAVAILABLE");
  });

  it("supports create, idempotent replay, list, get, stored verify, standalone verify, and public key lookup", async () => {
    const { handlers } = createTestApi();
    const idem = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    const createRes = await handlers.createProof(
      new Request("http://localhost/api/proofs", {
        method: "POST",
        headers: { authorization: "Bearer cand-token", "idempotency-key": idem },
        body: JSON.stringify({ evidenceIds: [EVT_ID] }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    expect(createdBody.idempotentReplay).toBe(false);
    const proofId = createdBody.data.id;

    const replayRes = await handlers.createProof(
      new Request("http://localhost/api/proofs", {
        method: "POST",
        headers: { authorization: "Bearer cand-token", "idempotency-key": idem },
        body: JSON.stringify({ evidenceIds: [EVT_ID] }),
      }),
    );
    expect(replayRes.status).toBe(200);
    expect((await replayRes.json()).idempotentReplay).toBe(true);

    const listCand = await handlers.listProofs(
      new Request("http://localhost/api/proofs?limit=10&offset=0", {
        headers: { authorization: "Bearer cand-token" },
      }),
    );
    expect(listCand.status).toBe(200);
    expect((await listCand.json()).pagination.total).toBe(1);

    // Employer without disclosureId is rejected; with valid disclosureId succeeds
    const empDenied = await handlers.getProof(
      new Request(`http://localhost/api/proofs/${proofId}`, {
        headers: { authorization: "Bearer emp-token" },
      }),
      proofId,
    );
    expect(empDenied.status).toBe(403);

    const empVerify = await handlers.verifyStoredProof(
      new Request(`http://localhost/api/proofs/${proofId}/verify`, {
        method: "POST",
        headers: { authorization: "Bearer emp-token" },
        body: JSON.stringify({ disclosureId: DISCLOSURE_ID }),
      }),
      proofId,
    );
    expect(empVerify.status).toBe(200);
    const verifyJson = await empVerify.json();
    expect(verifyJson.data.cryptoResult.verified).toBe(true);
    expect(verifyJson.data.issuerTrust.status).toBe("not_assessed");

    const standalone = await handlers.verifyStandaloneProof(
      new Request("http://localhost/api/proofs/verify", {
        method: "POST",
        headers: { authorization: "Bearer emp-token" },
        body: JSON.stringify({
          cryptoSchemaVersion: 1,
          signatureAlgorithm: "Ed25519",
          canonicalization: "jcs-rfc8785-v1",
          digestAlgorithm: "sha-256",
          keyId: createdBody.data.keyId,
          evidenceSchemaVersion: 1,
          evidenceIds: [EVT_ID],
          events: [SAMPLE_EVENT],
          signature: createdBody.data.signature,
          disclosureId: DISCLOSURE_ID,
        }),
      }),
    );
    expect(standalone.status).toBe(200);
    expect((await standalone.json()).data.cryptoResult.verified).toBe(true);

    const keyRes = await handlers.getPublicKey("key-http-1");
    expect(keyRes.status).toBe(200);
    const keyJson = await keyRes.json();
    expect(keyJson.data.keyId).toBe("key-http-1");
    expect(JSON.stringify(keyJson)).not.toContain("PRIVATE KEY");

    const missingKeyRes = await handlers.getPublicKey("does-not-exist");
    expect(missingKeyRes.status).toBe(404);

    // Employer listing via valid disclosureId returns matching shared proofs
    const empListRes = await handlers.listProofs(
      new Request(`http://localhost/api/proofs?disclosureId=${DISCLOSURE_ID}`, {
        headers: { authorization: "Bearer emp-token" },
      }),
    );
    expect(empListRes.status).toBe(200);
    expect((await empListRes.json()).pagination.total).toBe(1);

    // Oversized body check returns 413 PAYLOAD_TOO_LARGE
    const hugeRes = await handlers.createProof(
      new Request("http://localhost/api/proofs", {
        method: "POST",
        headers: {
          authorization: "Bearer cand-token",
          "idempotency-key": "22222222-2222-4222-8222-222222222222",
          "content-length": String(256 * 1024),
        },
        body: JSON.stringify({ evidenceIds: [EVT_ID] }),
      }),
    );
    expect(hugeRes.status).toBe(413);
    expect((await hugeRes.json()).error.code).toBe("PAYLOAD_TOO_LARGE");

    // Bad verification option payload returns 400
    const badVerifyOpt = await handlers.verifyStoredProof(
      new Request(`http://localhost/api/proofs/${proofId}/verify`, {
        method: "POST",
        headers: { authorization: "Bearer cand-token" },
        body: JSON.stringify({ expectedEvidenceDigest: "not-hex" }),
      }),
      proofId,
    );
    expect(badVerifyOpt.status).toBe(400);

    // Mismatched expectedEvidenceDigest returns 200 failed verification report with trust boundary preserved
    const failedVerify = await handlers.verifyStoredProof(
      new Request(`http://localhost/api/proofs/${proofId}/verify`, {
        method: "POST",
        headers: { authorization: "Bearer cand-token" },
        body: JSON.stringify({ expectedEvidenceDigest: "0".repeat(64) }),
      }),
      proofId,
    );
    expect(failedVerify.status).toBe(200);
    const failedJson = await failedVerify.json();
    expect(failedJson.data.cryptoResult.verified).toBe(false);
    expect(failedJson.data.cryptoResult.errorCode).toBe("DIGEST_MISMATCH");
    expect(failedJson.data.viewSummary.overallStatus).toBe("failed");
    expect(failedJson.data.trustBoundary.establishesFactualTruth).toBe(false);
  });

  it("fails closed if mandatory audit persistence rejects", async () => {
    const { handlers, auditRepository } = createTestApi();
    auditRepository.record = async () => {
      throw new Error("Audit DB down");
    };
    const res = await handlers.createProof(
      new Request("http://localhost/api/proofs", {
        method: "POST",
        headers: {
          authorization: "Bearer cand-token",
          "idempotency-key": "33333333-3333-4333-8333-333333333333",
        },
        body: JSON.stringify({ evidenceIds: [EVT_ID] }),
      }),
    );
    expect(res.status).toBe(503);
  });
});
