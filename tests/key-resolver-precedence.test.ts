import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { InMemoryAuditRepository } from "@/lib/audit/repository";
import { KeyRegistryError, createRevokedKeyRecord, createRotatedKeyRecord } from "@/lib/crypto/key-registry";
import type { KeyRecord } from "@/lib/crypto/key-resolver";
import { SigningBoundaryError, createIsolatedEd25519SigningBoundary } from "@/lib/crypto/signing-boundary";
import { buildSignedEvidenceMessageV1, verifyEvidenceProof } from "@/lib/crypto/verify";
import { createDenyAllDisclosureAuthorization } from "@/lib/disclosure/authorization";
import { createProofHandlers } from "@/lib/proof/handlers";
import { ProofOrchestrationService } from "@/lib/proof/orchestrator";
import { InMemoryProofRepository, type EvidenceReadPort } from "@/lib/proof/repository";
import { buildRuntimeKeyResolver } from "@/lib/proof/runtime";
import { AuthoritativeKeyResolver, SupabaseKeyResolver } from "@/lib/supabase/crypto-adapters";
import type { RequestAuthenticator } from "@/types/auth";
import type { EvidenceEvent } from "@/types/evidence";

const SAMPLE_EVENT: EvidenceEvent = {
  id: "550e8400-e29b-41d4-a716-446655440010",
  persona: "genuine",
  eventType: "task_completed",
  title: "Authoritative key test event",
  description: "Verifies DB-controlled key lifecycle precedence.",
  timestamp: "2026-12-28T09:00:00.000Z",
  durationMinutes: 25,
  source: "synthetic",
  evidenceReference: "ref-key-precedence",
};

function generateKeyMaterial(keyId: string) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicPem = publicKey.export({ format: "pem", type: "spki" }).toString();
  const privatePem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const record: KeyRecord = {
    keyId,
    algorithm: "Ed25519",
    publicKey: { format: "spki-pem", key: publicPem },
    status: "active",
    notBefore: "2026-01-01T00:00:00.000Z",
    notAfter: "2027-06-01T00:00:00.000Z",
  };
  return { keyId, publicPem, privatePem, privateKey, record };
}

function makeSupabaseKeyClient(handler: (keyId: string) => Promise<{ data: unknown; error: unknown }>) {
  return {
    from: () => {
      let requestedKeyId = "";
      const query = {
        select: () => query,
        eq: (_col: string, val: string) => {
          requestedKeyId = val;
          return query;
        },
        maybeSingle: () => handler(requestedKeyId),
      };
      return query;
    },
  };
}

function toDbRow(record: KeyRecord) {
  return {
    key_id: record.keyId,
    algorithm: record.algorithm,
    public_key_format: "spki-pem" as const,
    public_key_pem: record.publicKey.format === "spki-pem" ? record.publicKey.key : null,
    public_key_der_base64: null,
    status: record.status,
    not_before: record.notBefore,
    not_after: record.notAfter ?? null,
    rotated_at: record.rotatedAt ?? null,
    grace_until: record.graceUntil ?? null,
    revoked_at: record.revokedAt ?? null,
    revocation_reason: record.revocationReason ?? null,
  };
}

function signSample(keyId: string, privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"]) {
  const built = buildSignedEvidenceMessageV1({
    keyId,
    evidenceIds: [SAMPLE_EVENT.id],
    events: [SAMPLE_EVENT],
  });
  const sig = cryptoSign(null, built.signedMessageBytes, privateKey).toString("base64url");
  return {
    cryptoSchemaVersion: 1 as const,
    signatureAlgorithm: "Ed25519" as const,
    canonicalization: "jcs-rfc8785-v1" as const,
    digestAlgorithm: "sha-256" as const,
    keyId,
    evidenceSchemaVersion: 1 as const,
    evidenceIds: [SAMPLE_EVENT.id],
    events: [SAMPLE_EVENT],
    expectedEvidenceDigest: built.evidenceDigest,
    signature: sig,
  };
}

function envJsonFor(record: KeyRecord): string {
  return JSON.stringify([
    {
      keyId: record.keyId,
      algorithm: "Ed25519",
      format: "spki-pem",
      publicKey: record.publicKey.format === "spki-pem" ? record.publicKey.key : "",
      status: record.status,
      notBefore: record.notBefore,
      ...(record.notAfter ? { notAfter: record.notAfter } : {}),
      ...(record.rotatedAt ? { rotatedAt: record.rotatedAt } : {}),
      ...(record.graceUntil ? { graceUntil: record.graceUntil } : {}),
      ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}),
      ...(record.revocationReason ? { revocationReason: record.revocationReason } : {}),
    },
  ]);
}

describe("Authoritative database key resolver precedence", () => {
  const now = new Date("2026-12-28T12:00:00.000Z");

  it("verifies and signs when database key is active even if env key has stale rotated/revoked state", async () => {
    const mat = generateKeyMaterial("key-db-active");
    const staleRevokedInEnv = createRevokedKeyRecord(mat.record, "2026-12-20T00:00:00.000Z", "superseded");
    const dbClient = makeSupabaseKeyClient(async (keyId) => ({
      data: keyId === mat.keyId ? toDbRow(mat.record) : null,
      error: null,
    }));

    const resolver = buildRuntimeKeyResolver({
      dbResolver: new SupabaseKeyResolver(dbClient as never),
      env: { WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: envJsonFor(staleRevokedInEnv) },
    });

    const verification = await verifyEvidenceProof(signSample(mat.keyId, mat.privateKey), {
      keyResolver: resolver,
      context: "ingestion",
      clock: () => now,
    });
    expect(verification.verified).toBe(true);
    expect(verification.keyStateObserved).toBe("active");

    const boundary = createIsolatedEd25519SigningBoundary({
      keyId: mat.keyId,
      privateKey: { format: "pkcs8-pem", key: mat.privatePem },
      keyResolver: resolver,
      clock: () => now,
    });
    expect(await boundary.getActiveKeyMetadata()).toEqual({ keyId: mat.keyId, algorithm: "Ed25519" });
  });

  it("never lets a stale active environment key override a revoked database key", async () => {
    const mat = generateKeyMaterial("key-db-revoked");
    const revokedDbRecord = createRevokedKeyRecord(mat.record, "2026-12-20T00:00:00.000Z", "compromise");
    const dbClient = makeSupabaseKeyClient(async (keyId) => ({
      data: keyId === mat.keyId ? toDbRow(revokedDbRecord) : null,
      error: null,
    }));

    const resolver = buildRuntimeKeyResolver({
      dbResolver: new SupabaseKeyResolver(dbClient as never),
      env: { WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: envJsonFor(mat.record) }, // stale active in env!
    });

    const ingestion = await verifyEvidenceProof(signSample(mat.keyId, mat.privateKey), {
      keyResolver: resolver,
      context: "ingestion",
      clock: () => now,
    });
    expect(ingestion.verified).toBe(false);
    expect(ingestion.status).toBe("unknown_or_untrusted");
    expect(ingestion.errorCode).toBe("KEY_REVOKED");

    const historical = await verifyEvidenceProof(signSample(mat.keyId, mat.privateKey), {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2026-12-10T00:00:00.000Z" },
    });
    expect(historical.verified).toBe(false);
    expect(historical.errorCode).toBe("KEY_REVOKED");

    const boundary = createIsolatedEd25519SigningBoundary({
      keyId: mat.keyId,
      privateKey: { format: "pkcs8-pem", key: mat.privatePem },
      keyResolver: resolver,
      clock: () => now,
    });
    await expect(boundary.getActiveKeyMetadata()).rejects.toMatchObject({ code: "KEY_REVOKED" });
  });

  it("uses rotated database key status over stale active env and preserves historical verification semantics", async () => {
    const mat = generateKeyMaterial("key-db-rotated");
    const rotatedDbRecord = createRotatedKeyRecord(
      mat.record,
      "2026-12-25T00:00:00.000Z",
      "2026-12-26T00:00:00.000Z",
    );
    const dbClient = makeSupabaseKeyClient(async (keyId) => ({
      data: keyId === mat.keyId ? toDbRow(rotatedDbRecord) : null,
      error: null,
    }));

    const resolver = buildRuntimeKeyResolver({
      dbResolver: new SupabaseKeyResolver(dbClient as never),
      env: { WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: envJsonFor(mat.record) }, // stale active in env!
    });

    const signed = signSample(mat.keyId, mat.privateKey);

    // Ingestion after graceUntil fails KEY_ROTATED despite stale active env entry
    const ingestion = await verifyEvidenceProof(signed, {
      keyResolver: resolver,
      context: "ingestion",
      clock: () => now,
      allowRotatedDuringGrace: true,
    });
    expect(ingestion.verified).toBe(false);
    expect(ingestion.errorCode).toBe("KEY_ROTATED");

    // Historical proof persisted within grace window remains verifiable
    const historicalWithinGrace = await verifyEvidenceProof(signed, {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2026-12-25T12:00:00.000Z" },
    });
    expect(historicalWithinGrace.verified).toBe(true);
    expect(historicalWithinGrace.keyStateObserved).toBe("rotated");

    // Historical proof anchored after graceUntil fails KEY_ROTATED
    const historicalAfterGrace = await verifyEvidenceProof(signed, {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2026-12-27T00:00:00.000Z" },
    });
    expect(historicalAfterGrace.verified).toBe(false);
    expect(historicalAfterGrace.errorCode).toBe("KEY_ROTATED");

    // Rotated key cannot sign new proofs
    const boundary = createIsolatedEd25519SigningBoundary({
      keyId: mat.keyId,
      privateKey: { format: "pkcs8-pem", key: mat.privatePem },
      keyResolver: resolver,
      clock: () => now,
    });
    await expect(boundary.getActiveKeyMetadata()).rejects.toBeInstanceOf(SigningBoundaryError);
  });

  it("fails closed on expired database keys even when stale active env key exists", async () => {
    const mat = generateKeyMaterial("key-db-expired");
    const expiredDbRecord: KeyRecord = {
      ...mat.record,
      status: "expired",
      notAfter: "2026-12-20T00:00:00.000Z",
    };
    const dbClient = makeSupabaseKeyClient(async (keyId) => ({
      data: keyId === mat.keyId ? toDbRow(expiredDbRecord) : null,
      error: null,
    }));

    const resolver = buildRuntimeKeyResolver({
      dbResolver: new SupabaseKeyResolver(dbClient as never),
      env: { WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: envJsonFor(mat.record) },
    });

    const ingestion = await verifyEvidenceProof(signSample(mat.keyId, mat.privateKey), {
      keyResolver: resolver,
      context: "ingestion",
      clock: () => now,
    });
    expect(ingestion.verified).toBe(false);
    expect(ingestion.errorCode).toBe("KEY_EXPIRED");

    const historicalValid = await verifyEvidenceProof(signSample(mat.keyId, mat.privateKey), {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2026-12-10T00:00:00.000Z" },
    });
    expect(historicalValid.verified).toBe(true);
    expect(historicalValid.keyStateObserved).toBe("expired");
  });

  it("rejects unknown database keys and prevents deleted/unregistered stale env keys from verifying", async () => {
    const mat = generateKeyMaterial("key-missing-in-db");
    const dbClient = makeSupabaseKeyClient(async () => ({ data: null, error: null }));

    const resolver = buildRuntimeKeyResolver({
      dbResolver: new SupabaseKeyResolver(dbClient as never),
      env: { WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: envJsonFor(mat.record) }, // stale key absent from DB!
    });

    const res = await verifyEvidenceProof(signSample(mat.keyId, mat.privateKey), {
      keyResolver: resolver,
      context: "ingestion",
      clock: () => now,
    });
    expect(res.verified).toBe(false);
    expect(res.status).toBe("unknown_or_untrusted");
    expect(res.errorCode).toBe("KEY_NOT_FOUND");
  });

  it("fails closed on database lookup failures and never falls back to stale environment keys", async () => {
    const mat = generateKeyMaterial("key-db-outage");
    const dbClient = makeSupabaseKeyClient(async () => ({
      data: null,
      error: { code: "PGRST205", message: "relation does not exist" },
    }));

    const resolver = buildRuntimeKeyResolver({
      dbResolver: new SupabaseKeyResolver(dbClient as never),
      env: { WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: envJsonFor(mat.record) },
    });

    const verifyRes = await verifyEvidenceProof(signSample(mat.keyId, mat.privateKey), {
      keyResolver: resolver,
      context: "ingestion",
      clock: () => now,
    });
    expect(verifyRes.verified).toBe(false);
    expect(verifyRes.status).toBe("verification_error");
    expect(verifyRes.errorCode).toBe("INTERNAL_CRYPTO_ERROR");

    const boundary = createIsolatedEd25519SigningBoundary({
      keyId: mat.keyId,
      privateKey: { format: "pkcs8-pem", key: mat.privatePem },
      keyResolver: resolver,
      clock: () => now,
    });
    await expect(boundary.getActiveKeyMetadata()).rejects.toThrow(/Key registry lookup failed/);

    const handlers = createProofHandlers({
      authenticator: {
        authenticate: vi.fn(async () => ({
          ok: true as const,
          actor: { userId: "11111111-1111-4111-8111-111111111111", role: "candidate" as const },
        })),
      } satisfies RequestAuthenticator,
      orchestrator: new ProofOrchestrationService({
        proofRepository: new InMemoryProofRepository(() => now),
        evidenceReader: { getEventsByIds: async () => [] } satisfies EvidenceReadPort,
        keyResolver: resolver,
        signingBoundary: boundary,
        auditRepository: new InMemoryAuditRepository(() => now),
        disclosureAuthorizer: createDenyAllDisclosureAuthorization(),
      }),
      keyResolver: resolver,
    });

    const pubRes = await handlers.getPublicKey(mat.keyId);
    expect(pubRes.status).toBe(503);
  });

  it("rejects mismatched keyId returned from database resolver", async () => {
    const mat = generateKeyMaterial("key-requested");
    const dbClient = makeSupabaseKeyClient(async () => ({
      data: toDbRow({ ...mat.record, keyId: "key-different" }),
      error: null,
    }));

    const dbResolver = new SupabaseKeyResolver(dbClient as never);
    await expect(dbResolver.resolveKey("key-requested")).rejects.toBeInstanceOf(KeyRegistryError);

    const authResolver = new AuthoritativeKeyResolver({
      primary: { resolveKey: async () => ({ ...mat.record, keyId: "key-different" }) },
    });
    await expect(authResolver.resolveKey("key-requested")).rejects.toBeInstanceOf(KeyRegistryError);
  });

  it("buildRuntimeKeyResolver resolves authoritatively from DB for absent, empty, and [] env overrides, and fails closed on malformed env", async () => {
    const mat = generateKeyMaterial("key-runtime-db");
    const dbClient = makeSupabaseKeyClient(async (requested) => ({
      data: requested === mat.keyId ? toDbRow(mat.record) : null,
      error: null,
    }));
    const dbResolver = new SupabaseKeyResolver(dbClient as never);

    for (const env of [{}, { WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: "" }, { WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: "[]" }]) {
      const resolver = buildRuntimeKeyResolver({ dbResolver, env });
      const resolved = await resolver.resolveKey(mat.keyId);
      expect(resolved?.keyId).toBe(mat.keyId);
      expect(resolved?.status).toBe("active");
    }

    const failClosed = buildRuntimeKeyResolver({
      dbResolver,
      env: { WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: "{malformed" },
    });
    await expect(failClosed.resolveKey(mat.keyId)).rejects.toThrow(/invalid/i);
  });
});
