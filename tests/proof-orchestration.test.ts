import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { InMemoryAuditRepository } from "@/lib/audit/repository";
import {
  createRevokedKeyRecord,
  createRotatedKeyRecord,
} from "@/lib/crypto/key-registry";
import type { KeyRecord, KeyResolver } from "@/lib/crypto/key-resolver";
import { createIsolatedEd25519SigningBoundary } from "@/lib/crypto/signing-boundary";
import { createDisclosureAuthorizationService, type DisclosureRepository } from "@/lib/disclosure/authorization";
import { ProofOrchestrationError, ProofOrchestrationService } from "@/lib/proof/orchestrator";
import { InMemoryProofRepository, type EvidenceReadPort, type OwnedEvidenceRecord } from "@/lib/proof/repository";
import type { AuthenticatedActor } from "@/types/auth";
import type { DisclosureGrant } from "@/types/disclosure";
import { StaticKeyResolver } from "@/lib/crypto/key-registry";
import {
  normalizeReconciledEvidenceEvent,
  reconciledSubmissionEnvelopeSchema,
} from "@/lib/contracts/evidence-reconciliation";
import type { EvidenceEvent } from "@/types/evidence";
import { toLegacyProofRecord } from "@/types/proof";

const CANDIDATE_A = "11111111-1111-4111-8111-111111111111";
const CANDIDATE_B = "22222222-2222-4222-8222-222222222222";
const EMPLOYER_1 = "33333333-3333-4333-8333-333333333333";
const EMPLOYER_2 = "44444444-4444-4444-8444-444444444444";
const REVIEWER_1 = "55555555-5555-4555-8555-555555555555";

const EVT_1: EvidenceEvent = {
  id: "550e8400-e29b-41d4-a716-446655440001",
  persona: "genuine",
  eventType: "task_completed",
  title: "Built ingestion pipeline",
  description: "Delivered schema validation and canonical proof flow.",
  timestamp: "2026-12-28T09:00:00.000Z",
  durationMinutes: 60,
  source: "synthetic",
  evidenceReference: "pr-101",
};

const EVT_2: EvidenceEvent = {
  id: "550e8400-e29b-41d4-a716-446655440002",
  persona: "genuine",
  eventType: "artifact_produced",
  title: "Published architecture audit",
  description: "Documented trust boundaries and verification assertions.",
  timestamp: "2026-12-28T09:30:00.000Z",
  durationMinutes: 30,
  source: "rings",
  evidenceReference: "doc-102",
};

const EVT_UNOWNED: EvidenceEvent = {
  id: "550e8400-e29b-41d4-a716-446655440003",
  persona: "genuine",
  eventType: "bug_resolved",
  title: "Legacy evidence event",
  description: "Pre-migration row without assigned candidateId.",
  timestamp: "2026-12-27T08:00:00.000Z",
  durationMinutes: 15,
  source: "synthetic",
  evidenceReference: "legacy-1",
};

function makeKey(keyId: string, overrides: Partial<Omit<KeyRecord, "keyId" | "publicKey">> = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    keyId,
    privateKeyPem: privateKey.export({ format: "pem", type: "pkcs8" }).toString(),
    record: {
      keyId,
      algorithm: "Ed25519",
      publicKey: { format: "spki-pem" as const, key: publicKey.export({ format: "pem", type: "spki" }).toString() },
      status: "active" as const,
      notBefore: "2026-01-01T00:00:00.000Z",
      notAfter: "2027-12-31T00:00:00.000Z",
      ...overrides,
    },
  };
}

function setupHarness(initialClock = new Date("2026-12-28T10:00:00.000Z")) {
  let currentTime = initialClock;
  const clock = () => currentTime;
  const setClock = (next: string) => {
    currentTime = new Date(next);
  };

  const key1 = makeKey("key-1");
  const key2 = makeKey("key-2");
  let keyRecords = new Map<string, KeyRecord>([
    [key1.keyId, key1.record],
    [key2.keyId, key2.record],
  ]);

  const keyResolver: KeyResolver = {
    async resolveKey(keyId) {
      return keyRecords.get(keyId) ?? null;
    },
  };

  const evidenceStore = new Map<string, OwnedEvidenceRecord>([
    [EVT_1.id, { event: { ...EVT_1 }, candidateId: CANDIDATE_A }],
    [EVT_2.id, { event: { ...EVT_2 }, candidateId: CANDIDATE_A }],
    [EVT_UNOWNED.id, { event: { ...EVT_UNOWNED }, candidateId: null }],
  ]);

  const evidenceReader: EvidenceReadPort = {
    async getEventsByIds(ids) {
      return ids
        .map((id) => evidenceStore.get(id))
        .filter((item): item is OwnedEvidenceRecord => Boolean(item))
        .map((item) => ({ event: { ...item.event }, candidateId: item.candidateId }));
    },
  };

  const disclosures = new Map<string, DisclosureGrant>();
  const disclosureRepo: DisclosureRepository = {
    async getById(id) {
      return disclosures.get(id) ?? null;
    },
  };

  const proofRepository = new InMemoryProofRepository(clock);
  const auditRepository = new InMemoryAuditRepository(clock);
  const disclosureAuthorizer = createDisclosureAuthorizationService(disclosureRepo, clock);

  let activeSigningBoundary = createIsolatedEd25519SigningBoundary({
    keyId: key1.keyId,
    privateKey: { format: "pkcs8-pem", key: key1.privateKeyPem },
    keyResolver,
    clock,
  });

  const delegatingBoundary = {
    getActiveKeyMetadata: () => activeSigningBoundary.getActiveKeyMetadata(),
    signMessage: (params: { keyId: string; signedMessageBytes: Uint8Array }) =>
      activeSigningBoundary.signMessage(params),
  };

  const orchestrator = new ProofOrchestrationService({
    proofRepository,
    evidenceReader,
    keyResolver,
    signingBoundary: delegatingBoundary,
    auditRepository,
    disclosureAuthorizer,
    clock,
  });

  const candidateA: AuthenticatedActor = { userId: CANDIDATE_A, role: "candidate" };
  const candidateB: AuthenticatedActor = { userId: CANDIDATE_B, role: "candidate" };
  const employer1: AuthenticatedActor = { userId: EMPLOYER_1, role: "employer" };
  const employer2: AuthenticatedActor = { userId: EMPLOYER_2, role: "employer" };
  const reviewer1: AuthenticatedActor = { userId: REVIEWER_1, role: "reviewer" };

  return {
    key1,
    key2,
    keyRecords,
    setKeyRecords: (next: KeyRecord[]) => {
      keyRecords = new Map(next.map((k) => [k.keyId, k]));
    },
    switchSigningKey: (keyId: string, privateKeyPem: string) => {
      activeSigningBoundary = createIsolatedEd25519SigningBoundary({
        keyId,
        privateKey: { format: "pkcs8-pem", key: privateKeyPem },
        keyResolver,
        clock,
      });
    },
    evidenceStore,
    disclosures,
    proofRepository,
    auditRepository,
    orchestrator,
    setClock,
    candidateA,
    candidateB,
    employer1,
    employer2,
    reviewer1,
  };
}

describe("Proof generation, verification, trust boundary, and audit orchestration", () => {
  it("runs the full candidate proof creation, persistence, independent verification, and audit flow", async () => {
    const h = setupHarness();
    const idemKey = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    const created = await h.orchestrator.createProof({
      actor: h.candidateA,
      idempotencyKey: idemKey,
      request: { evidenceIds: [EVT_1.id, EVT_2.id] },
    });

    expect(created.idempotentReplay).toBe(false);
    expect(created.artifact.candidateId).toBe(CANDIDATE_A);
    expect(created.artifact.keyId).toBe("key-1");
    expect(created.artifact.verifiedAt).toBe("2026-12-28T10:00:00.000Z");

    const report = await h.orchestrator.verifyStoredProof({
      actor: h.candidateA,
      proofId: created.artifact.id,
    });

    expect(report.cryptoResult.verified).toBe(true);
    expect(report.cryptographicValidity).toBe("verified");
    expect(report.cryptoResult.verificationContext).toBe("historical_audit");
    expect(report.cryptoResult.trustedAnchorRecordedAt).toBe("2026-12-28T10:00:00.000Z");

    // Critical requirement: cryptographic validity MUST remain separate from issuer identity & factual truth
    expect(report.issuerTrust.status).toBe("not_assessed");
    expect(report.issuerTrust.signerIdentity).toBe("not_assessed");
    expect(report.issuerTrust.signerAuthorization).toBe("not_assessed");
    expect(report.issuerTrust.timestampAuthenticity).toBe("not_assessed");
    expect(report.issuerTrust.evidenceProvenance).toBe("not_assessed");
    expect(report.trustBoundary.establishesRealWorldIdentity).toBe(false);
    expect(report.trustBoundary.establishesFactualTruth).toBe(false);
    expect(report.viewSummary.overallStatus).toBe("verified");
    expect(report.viewSummary.integrityStatus).toBe("verified");
    expect(report.viewSummary.signatureStatus).toBe("verified");

    const auditEvents = await h.auditRepository.listByProofId(created.artifact.id);
    expect(auditEvents.map((e) => e.eventType)).toEqual(["PROOF_GENERATED", "PROOF_VERIFIED"]);
    expect(JSON.stringify(auditEvents)).not.toContain("PRIVATE KEY");
  });

  it("enforces idempotency replay, key-rotation replay stability, and idempotency conflicts", async () => {
    const h = setupHarness();
    const idemKey = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    const first = await h.orchestrator.createProof({
      actor: h.candidateA,
      idempotencyKey: idemKey,
      request: { evidenceIds: [EVT_1.id] },
    });

    // Rotate active key after initial creation; exact idempotent retry must still return first proof
    h.setClock("2026-12-28T11:00:00.000Z");
    h.setKeyRecords([
      createRotatedKeyRecord(h.key1.record, "2026-12-28T10:30:00.000Z"),
      h.key2.record,
    ]);
    h.switchSigningKey(h.key2.keyId, h.key2.privateKeyPem);

    const replay = await h.orchestrator.createProof({
      actor: h.candidateA,
      idempotencyKey: idemKey,
      request: { evidenceIds: [EVT_1.id] },
    });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.artifact.id).toBe(first.artifact.id);
    expect(replay.artifact.keyId).toBe("key-1");

    // Reusing same idempotency key with different evidenceIds must fail with 409 CONFLICT
    await expect(
      h.orchestrator.createProof({
        actor: h.candidateA,
        idempotencyKey: idemKey,
        request: { evidenceIds: [EVT_1.id, EVT_2.id] },
      }),
    ).rejects.toMatchObject({ status: 409, code: "CONFLICT" });
  });

  it("handles key rotation, compromise revocation, cessation policy, and unknown keys fail-closed", async () => {
    const h = setupHarness(new Date("2026-12-28T10:00:00.000Z"));
    const created = await h.orchestrator.createProof({
      actor: h.candidateA,
      idempotencyKey: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      request: { evidenceIds: [EVT_1.id] },
    });

    // Advance time & rotate key-1 AFTER proof verifiedAt (10:00Z < rotatedAt 11:00Z) -> historical verification succeeds
    h.setClock("2026-12-28T12:00:00.000Z");
    h.setKeyRecords([
      createRotatedKeyRecord(h.key1.record, "2026-12-28T11:00:00.000Z"),
      h.key2.record,
    ]);
    const rotatedVerify = await h.orchestrator.verifyStoredProof({
      actor: h.candidateA,
      proofId: created.artifact.id,
    });
    expect(rotatedVerify.cryptoResult.verified).toBe(true);
    expect(rotatedVerify.cryptoResult.keyStateObserved).toBe("rotated");

    // Compromise revocation at 11:30Z retroactively invalidates historical proofs
    h.setKeyRecords([
      createRevokedKeyRecord(h.key1.record, "2026-12-28T11:30:00.000Z", "compromise"),
      h.key2.record,
    ]);
    const compromisedVerify = await h.orchestrator.verifyStoredProof({
      actor: h.candidateA,
      proofId: created.artifact.id,
    });
    expect(compromisedVerify.cryptoResult.verified).toBe(false);
    expect(compromisedVerify.cryptoResult.errorCode).toBe("KEY_REVOKED");
    expect(compromisedVerify.viewSummary.overallStatus).toBe("failed");
    expect(compromisedVerify.viewSummary.signatureStatus).toBe("verified");
    expect(compromisedVerify.viewSummary.keyTrustStatus).toBe("untrusted");

    // Cessation revocation denies by default, succeeds only when policy flag is explicitly enabled
    h.setKeyRecords([
      createRevokedKeyRecord(h.key1.record, "2026-12-28T11:30:00.000Z", "cessation"),
      h.key2.record,
    ]);
    const cessDefault = await h.orchestrator.verifyStoredProof({
      actor: h.candidateA,
      proofId: created.artifact.id,
    });
    expect(cessDefault.cryptoResult.verified).toBe(false);
    expect(cessDefault.cryptoResult.errorCode).toBe("KEY_REVOKED");

    const cessAllowed = await h.orchestrator.verifyStoredProof({
      actor: h.candidateA,
      proofId: created.artifact.id,
      options: { allowHistoricalPreRevocationForNonCompromise: true },
    });
    expect(cessAllowed.cryptoResult.verified).toBe(true);

    // Unknown key fails closed
    h.setKeyRecords([h.key2.record]);
    const unknownRes = await h.orchestrator.verifyStoredProof({
      actor: h.candidateA,
      proofId: created.artifact.id,
    });
    expect(unknownRes.cryptoResult.verified).toBe(false);
    expect(unknownRes.cryptoResult.status).toBe("unknown_or_untrusted");
    expect(unknownRes.cryptoResult.errorCode).toBe("KEY_NOT_FOUND");
  });

  it("detects post-signing evidence tampering and missing records", async () => {
    const h = setupHarness();
    const created = await h.orchestrator.createProof({
      actor: h.candidateA,
      idempotencyKey: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      request: { evidenceIds: [EVT_1.id] },
    });

    // Tamper stored evidence title in persistence
    h.evidenceStore.set(EVT_1.id, {
      event: { ...EVT_1, title: "Tampered title" },
      candidateId: CANDIDATE_A,
    });

    const tamperedReport = await h.orchestrator.verifyStoredProof({
      actor: h.candidateA,
      proofId: created.artifact.id,
    });
    expect(tamperedReport.cryptoResult.verified).toBe(false);
    expect(tamperedReport.cryptoResult.errorCode).toBe("DIGEST_MISMATCH");
    expect(tamperedReport.viewSummary.overallStatus).toBe("failed");

    // Delete evidence record from persistence -> REFERENCE_MISMATCH
    h.evidenceStore.delete(EVT_1.id);
    const missingReport = await h.orchestrator.verifyStoredProof({
      actor: h.candidateA,
      proofId: created.artifact.id,
    });
    expect(missingReport.cryptoResult.verified).toBe(false);
    expect(missingReport.cryptoResult.errorCode).toBe("REFERENCE_MISMATCH");
  });

  it("enforces candidate ownership and explicit employer disclosure boundaries", async () => {
    const h = setupHarness();
    const created = await h.orchestrator.createProof({
      actor: h.candidateA,
      idempotencyKey: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      request: { evidenceIds: [EVT_1.id, EVT_2.id] },
    });

    // Candidate cannot sign unowned legacy evidence or another candidate's evidence (AD-05 non-enumerating 404)
    await expect(
      h.orchestrator.createProof({
        actor: h.candidateA,
        idempotencyKey: "ffffffff-ffff-4fff-8fff-ffffffffffff",
        request: { evidenceIds: [EVT_UNOWNED.id] },
      }),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    await expect(
      h.orchestrator.createProof({
        actor: h.candidateB,
        idempotencyKey: "12121212-1212-4121-8121-121212121212",
        request: { evidenceIds: [EVT_1.id] },
      }),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    // Cross-candidate returns 404 (AD-05), ungranted reviewer returns 403 (AD-04) without existence leak
    await expect(
      h.orchestrator.verifyStoredProof({ actor: h.candidateB, proofId: created.artifact.id }),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
    await expect(
      h.orchestrator.verifyStoredProof({ actor: h.reviewer1, proofId: created.artifact.id }),
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    await expect(
      h.orchestrator.verifyStoredProof({
        actor: h.reviewer1,
        proofId: "99999999-9999-4999-8999-999999999999",
      }),
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    // Employer without disclosure -> 403 FORBIDDEN (caller policy rejection without existence leak)
    await expect(
      h.orchestrator.verifyStoredProof({ actor: h.employer1, proofId: created.artifact.id }),
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    await expect(
      h.orchestrator.verifyStoredProof({
        actor: h.employer1,
        proofId: "99999999-9999-4999-8999-999999999999",
      }),
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    // Partial disclosure covering ONLY EVT_1 -> MUST deny proof covering [EVT_1, EVT_2] with 404 (AD-05)
    const partialDisclosureId = "99999999-9999-4999-8999-999999999991";
    h.disclosures.set(partialDisclosureId, {
      id: partialDisclosureId,
      candidateId: CANDIDATE_A,
      granteeId: EMPLOYER_1,
      evidenceIds: [EVT_1.id],
      includeCandidateName: true,
      includeOrganization: false,
      status: "active",
      createdAt: "2026-12-28T09:55:00.000Z",
    });

    await expect(
      h.orchestrator.verifyStoredProof({
        actor: h.employer1,
        proofId: created.artifact.id,
        options: { disclosureId: partialDisclosureId },
      }),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    const empListPartial = await h.orchestrator.listProofs({
      actor: h.employer1,
      limit: 50,
      offset: 0,
      disclosureId: partialDisclosureId,
    });
    expect(empListPartial.data).toEqual([]);

    // Full active disclosure covering [EVT_1, EVT_2] -> employer1 can list, get, and verify; employer2 still denied
    const fullDisclosureId = "99999999-9999-4999-8999-999999999992";
    h.disclosures.set(fullDisclosureId, {
      id: fullDisclosureId,
      candidateId: CANDIDATE_A,
      granteeId: EMPLOYER_1,
      evidenceIds: [EVT_1.id, EVT_2.id],
      includeCandidateName: true,
      includeOrganization: false,
      status: "active",
      createdAt: "2026-12-28T09:55:00.000Z",
      expiresAt: "2026-12-29T00:00:00.000Z",
    });

    const empListFull = await h.orchestrator.listProofs({
      actor: h.employer1,
      limit: 50,
      offset: 0,
      disclosureId: fullDisclosureId,
    });
    expect(empListFull.total).toBe(1);

    const empVerified = await h.orchestrator.verifyStoredProof({
      actor: h.employer1,
      proofId: created.artifact.id,
      options: { disclosureId: fullDisclosureId },
    });
    expect(empVerified.cryptoResult.verified).toBe(true);

    await expect(
      h.orchestrator.verifyStoredProof({
        actor: h.employer2,
        proofId: created.artifact.id,
        options: { disclosureId: fullDisclosureId },
      }),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    // Expired disclosure denies access with 404 (AD-05)
    h.setClock("2026-12-30T00:00:00.000Z");
    await expect(
      h.orchestrator.verifyStoredProof({
        actor: h.employer1,
        proofId: created.artifact.id,
        options: { disclosureId: fullDisclosureId },
      }),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });

  it("verifies standalone portable proofs independently without relying on DB proof rows", async () => {
    const h = setupHarness();
    const created = await h.orchestrator.createProof({
      actor: h.candidateA,
      idempotencyKey: "13131313-1313-4131-8131-131313131313",
      request: { evidenceIds: [EVT_1.id] },
    });

    const standaloneOk = await h.orchestrator.verifyStandaloneProof({
      actor: h.employer1,
      request: {
        cryptoSchemaVersion: 1,
        signatureAlgorithm: "Ed25519",
        canonicalization: "jcs-rfc8785-v1",
        digestAlgorithm: "sha-256",
        keyId: created.artifact.keyId,
        evidenceSchemaVersion: 1,
        evidenceIds: [EVT_1.id],
        events: [EVT_1],
        expectedEvidenceDigest: created.artifact.evidenceDigest,
        signature: created.artifact.signature,
      },
    });
    expect(standaloneOk.cryptoResult.verified).toBe(true);
    expect(standaloneOk.trustBoundary.establishesRealWorldIdentity).toBe(false);

    const downgrade = await h.orchestrator.verifyStandaloneProof({
      actor: h.employer1,
      request: {
        cryptoSchemaVersion: 1,
        signatureAlgorithm: "RS256",
        canonicalization: "jcs-rfc8785-v1",
        digestAlgorithm: "sha-256",
        keyId: created.artifact.keyId,
        evidenceSchemaVersion: 1,
        evidenceIds: [EVT_1.id],
        events: [EVT_1],
        signature: created.artifact.signature,
      },
    });
    expect(downgrade.cryptoResult.verified).toBe(false);
    expect(downgrade.cryptoResult.errorCode).toBe("UNSUPPORTED_ALGORITHM");

    // Verify reconciled cross-branch contract and legacy ProofRecord projection
    const reconciled = reconciledSubmissionEnvelopeSchema.parse({
      schemaVersion: 1,
      candidateId: CANDIDATE_A,
      event: { ...EVT_1, timestamp: "2026-12-28T11:00:00+02:00" },
    });
    expect(normalizeReconciledEvidenceEvent(reconciled.event).timestamp).toBe("2026-12-28T09:00:00.000Z");

    const keyMeta = await new StaticKeyResolver([h.key1.record]).resolveKey("key-1");
    const legacy = toLegacyProofRecord(
      created.artifact,
      keyMeta?.publicKey.format === "spki-pem" ? keyMeta.publicKey.key : "",
    );
    expect(legacy).toMatchObject({
      id: created.artifact.id,
      evidenceIds: [EVT_1.id],
      evidenceHash: created.artifact.evidenceDigest,
      signature: created.artifact.signature,
      createdAt: created.artifact.verifiedAt,
    });
  });
});
