import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { GET as getPublicKeyRoute } from "@/app/api/crypto/keys/[keyId]/route";
import { SupabaseBearerAuthenticator } from "@/lib/auth/authenticator";
import { StaticKeyResolver } from "@/lib/crypto/key-registry";
import { createRuntimeProofHandlers } from "@/lib/proof/runtime";
import { ProofIdempotencyConflictError } from "@/lib/proof/repository";
import {
  CompositeKeyResolver,
  SupabaseAuditRepository,
  SupabaseDisclosureRepository,
  SupabaseEvidenceReadAdapter,
  SupabaseKeyResolver,
  SupabaseProofRepository,
} from "@/lib/supabase/crypto-adapters";

const CANDIDATE_UUID = "11111111-1111-4111-8111-111111111111";
const EMPLOYER_UUID = "33333333-3333-4333-8333-333333333333";
const EVT_UUID = "550e8400-e29b-41d4-a716-446655440001";
const PROOF_UUID = "660e8400-e29b-41d4-a716-446655440001";
const IDEM_UUID = "770e8400-e29b-41d4-a716-446655440001";

describe("Supabase auth and cryptographic adapters", () => {
  it("authenticates Bearer JWTs and trusts only server app_metadata roles", async () => {
    const auth = new SupabaseBearerAuthenticator(
      "https://example.supabase.co",
      "anon-key",
      async (_input, init) => {
        const token = new Headers(init?.headers).get("authorization");
        if (token === "Bearer spoofed-user-meta") {
          return Response.json({
            id: CANDIDATE_UUID,
            user_metadata: { role: "employer" },
            app_metadata: {},
          });
        }
        if (token === "Bearer real-employer") {
          return Response.json({
            id: EMPLOYER_UUID,
            app_metadata: { role: "employer", principal_id: "org-99" },
          });
        }
        return new Response("{}", { status: 401 });
      },
    );

    const spoofRes = await auth.authenticate(
      new Request("http://localhost/api/proofs", { headers: { authorization: "Bearer spoofed-user-meta" } }),
    );
    expect(spoofRes).toEqual({ ok: true, actor: { userId: CANDIDATE_UUID, role: "candidate", principalId: undefined } });

    const empRes = await auth.authenticate(
      new Request("http://localhost/api/proofs", { headers: { authorization: "Bearer real-employer" } }),
    );
    expect(empRes).toEqual({ ok: true, actor: { userId: EMPLOYER_UUID, role: "employer", principalId: "org-99" } });

    const denied = await auth.authenticate(
      new Request("http://localhost/api/proofs", { headers: { authorization: "Bearer invalid" } }),
    );
    expect(denied).toMatchObject({ ok: false, status: 401, code: "UNAUTHORIZED" });
  });

  it("maps public signing keys from SupabaseKeyResolver without exposing private keys", async () => {
    const { publicKey } = generateKeyPairSync("ed25519");
    const publicPem = publicKey.export({ format: "pem", type: "spki" }).toString();

    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValueOnce({
        data: {
          key_id: "key-db-1",
          algorithm: "Ed25519",
          public_key_format: "spki-pem",
          public_key_pem: publicPem,
          public_key_der_base64: null,
          status: "active",
          not_before: "2026-01-01T00:00:00+00:00",
          not_after: null,
          rotated_at: null,
          grace_until: null,
          revoked_at: null,
          revocation_reason: null,
        },
        error: null,
      }).mockResolvedValueOnce({ data: null, error: null }),
    };

    const resolver = new SupabaseKeyResolver({ from: () => query } as never);
    const resolved = await resolver.resolveKey("key-db-1");
    expect(resolved?.keyId).toBe("key-db-1");
    expect(resolved?.notBefore).toBe("2026-01-01T00:00:00.000Z");
    expect(await resolver.resolveKey("missing")).toBeNull();
  });

  it("maps nullable candidate_id safely in SupabaseEvidenceReadAdapter", async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockResolvedValue({
        data: [
          {
            id: EVT_UUID,
            persona: "genuine",
            event_type: "task_completed",
            title: "Task",
            description: "Desc",
            timestamp: "2026-12-28T10:00:00+00:00",
            duration_minutes: 10,
            source: "synthetic",
            evidence_reference: "ref-1",
          },
        ],
        error: null,
      }),
    };

    const adapter = new SupabaseEvidenceReadAdapter({ from: () => query } as never);
    const rows = await adapter.getEventsByIds([EVT_UUID]);
    expect(rows).toHaveLength(1);
    expect(rows[0].candidateId).toBeNull();
  });

  it("handles idempotency conflicts and compensating deletes in SupabaseProofRepository", async () => {
    const proofRow = {
      id: PROOF_UUID,
      candidate_id: CANDIDATE_UUID,
      actor_id: CANDIDATE_UUID,
      crypto_schema_version: 1 as const,
      signature_algorithm: "Ed25519" as const,
      canonicalization: "jcs-rfc8785-v1" as const,
      digest_algorithm: "sha-256" as const,
      key_id: "key-1",
      evidence_schema_version: 1 as const,
      evidence_ids: [EVT_UUID],
      evidence_digest: "a".repeat(64),
      signed_message_digest: "b".repeat(64),
      proof_artifact_digest: "c".repeat(64),
      signature: "A".repeat(86),
      verified_at: "2026-12-28T12:00:00+00:00",
      idempotency_key: IDEM_UUID,
      request_digest: "d".repeat(64),
      status: "active" as const,
      created_at: "2026-12-28T12:00:00+00:00",
    };

    const insertInput = {
      candidateId: CANDIDATE_UUID,
      actorId: CANDIDATE_UUID,
      cryptoSchemaVersion: 1 as const,
      signatureAlgorithm: "Ed25519" as const,
      canonicalization: "jcs-rfc8785-v1" as const,
      digestAlgorithm: "sha-256" as const,
      keyId: "key-1",
      evidenceSchemaVersion: 1 as const,
      evidenceIds: [EVT_UUID],
      evidenceDigest: "a".repeat(64),
      signedMessageDigest: "b".repeat(64),
      proofArtifactDigest: "c".repeat(64),
      signature: "A".repeat(86),
      idempotencyKey: IDEM_UUID,
      requestDigest: "e".repeat(64), // differs from existing proofRow.request_digest
      status: "active" as const,
    };

    // Unique violation -> re-fetch finds different request_digest -> ProofIdempotencyConflictError
    const conflictProofQuery = {
      insert: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: null, error: { code: "23505" } }),
    };
    const lookupQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: proofRow, error: null }),
    };
    const clientConflict = {
      from: vi.fn()
        .mockReturnValueOnce(conflictProofQuery)
        .mockReturnValueOnce(lookupQuery),
    };
    const repoConflict = new SupabaseProofRepository(clientConflict as never);
    await expect(repoConflict.createProof(insertInput)).rejects.toBeInstanceOf(ProofIdempotencyConflictError);

    // Failure on evidence_proof_items insert triggers compensating delete on evidence_proofs
    const insertOkQuery = {
      insert: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: proofRow, error: null }),
    };
    const itemsFailQuery = {
      insert: vi.fn().mockResolvedValue({ error: { code: "OTHER" } }),
    };
    const deleteEq = vi.fn().mockResolvedValue({ error: null });
    const deleteQuery = {
      delete: vi.fn().mockReturnValue({ eq: deleteEq }),
    };
    const clientRollback = {
      from: vi.fn()
        .mockReturnValueOnce(insertOkQuery)
        .mockReturnValueOnce(itemsFailQuery)
        .mockReturnValueOnce(deleteQuery),
    };
    const repoRollback = new SupabaseProofRepository(clientRollback as never);
    await expect(
      repoRollback.createProof({ ...insertInput, requestDigest: proofRow.request_digest }),
    ).rejects.toThrow("Proof item linkage persistence failed");
    expect(deleteEq).toHaveBeenCalledWith("id", PROOF_UUID);
  });

  it("maps disclosure grants, redacts forbidden audit metadata, and fails closed when env is unconfigured", async () => {
    const disclosureQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          id: "99999999-9999-4999-8999-999999999991",
          candidate_id: CANDIDATE_UUID,
          grantee_id: EMPLOYER_UUID,
          evidence_ids: [EVT_UUID],
          include_candidate_name: true,
          include_organization: false,
          status: "active",
          created_at: "2026-12-28T11:00:00+00:00",
          expires_at: null,
          revoked_at: null,
        },
        error: null,
      }),
    };
    const disclosureRepo = new SupabaseDisclosureRepository({ from: () => disclosureQuery } as never);
    const grant = await disclosureRepo.getById("99999999-9999-4999-8999-999999999991");
    expect(grant?.granteeId).toBe(EMPLOYER_UUID);

    const insertedAudit: Record<string, unknown>[] = [];
    const auditRepo = new SupabaseAuditRepository({
      from: () => ({
        insert: vi.fn(async (row: Record<string, unknown>) => {
          insertedAudit.push(row);
          return { error: null };
        }),
      }),
    } as never);

    await auditRepo.record({
      eventType: "PROOF_VERIFIED",
      actorId: EMPLOYER_UUID,
      actorRole: "employer",
      evidenceIds: [EVT_UUID],
      metadata: {
        privateKey: "MUST_BE_STRIPPED",
        note: "-----BEGIN PRIVATE KEY----- leaked",
        safeFlag: true,
      },
    });
    expect(insertedAudit[0].metadata).toEqual({ note: "[REDACTED]", safeFlag: true });

    const unconfiguredRuntime = createRuntimeProofHandlers({});
    const res = await unconfiguredRuntime.createProof(new Request("http://localhost/api/proofs", { method: "POST" }));
    expect(res.status).toBe(503);

    // CompositeKeyResolver resolves across env + db layers
    const { publicKey } = generateKeyPairSync("ed25519");
    const pem = publicKey.export({ format: "pem", type: "spki" }).toString();
    const composite = new CompositeKeyResolver([
      new StaticKeyResolver([
        {
          keyId: "key-env-only",
          algorithm: "Ed25519",
          publicKey: { format: "spki-pem", key: pem },
          status: "active",
          notBefore: "2026-01-01T00:00:00.000Z",
        },
      ]),
      new StaticKeyResolver([]),
    ]);
    expect((await composite.resolveKey("key-env-only"))?.keyId).toBe("key-env-only");
    expect(await composite.resolveKey("missing-key")).toBeNull();

    // App Router key endpoint serves public SPKI key from env config even when Supabase is absent
    const prevEnv = { ...process.env };
    try {
      delete process.env.SUPABASE_URL;
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      process.env.WORKFLOW_ATLAS_PUBLIC_KEYS_JSON = JSON.stringify([
        {
          keyId: "key-route-pub",
          algorithm: "Ed25519",
          format: "spki-pem",
          publicKey: pem,
          status: "active",
          notBefore: "2026-01-01T00:00:00.000Z",
        },
      ]);
      const routeRes = await getPublicKeyRoute(
        new Request("http://localhost/api/crypto/keys/key-route-pub"),
        { params: Promise.resolve({ keyId: "key-route-pub" }) },
      );
      expect(routeRes.status).toBe(200);
      expect((await routeRes.json()).data.keyId).toBe("key-route-pub");
    } finally {
      for (const key of Object.keys(process.env)) {
        if (!(key in prevEnv)) delete process.env[key];
      }
      Object.assign(process.env, prevEnv);
    }
  });

  it("handles PGRST103 pagination fallback in SupabaseProofRepository", async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      containedBy: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: null, count: null, error: { code: "PGRST103" } }),
    };
    const countQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ count: 2, error: null }),
    };
    const repo = new SupabaseProofRepository({
      from: vi.fn().mockReturnValueOnce(query).mockReturnValueOnce(countQuery),
    } as never);
    expect(await repo.listByCandidate({ candidateId: CANDIDATE_UUID, limit: 10, offset: 20 })).toEqual({
      data: [],
      total: 2,
    });
  });
});
