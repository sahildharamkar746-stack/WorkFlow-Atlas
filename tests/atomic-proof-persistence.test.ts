import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { InMemoryAuditRepository } from "@/lib/audit/repository";
import { StaticKeyResolver } from "@/lib/crypto/key-registry";
import { createIsolatedEd25519SigningBoundary } from "@/lib/crypto/signing-boundary";
import { createDenyAllDisclosureAuthorization } from "@/lib/disclosure/authorization";
import { ProofOrchestrationService } from "@/lib/proof/orchestrator";
import { ProofIdempotencyConflictError, ProofPersistenceError, type CreateProofArtifactInput } from "@/lib/proof/repository";
import { SupabaseAtomicProofRepository } from "@/lib/supabase/crypto-adapters";
import type { EvidenceEvent } from "@/types/evidence";

const CANDIDATE_ID = "11111111-1111-4111-8111-111111111111";
const PROOF_ID = "660e8400-e29b-41d4-a716-446655440099";
const IDEM_ID = "770e8400-e29b-41d4-a716-446655440099";
const EVT_1: EvidenceEvent = {
  id: "550e8400-e29b-41d4-a716-446655440011",
  persona: "genuine",
  eventType: "task_completed",
  title: "Atomic persistence task",
  description: "Single-transaction proof creation via Postgres RPC.",
  timestamp: "2026-12-28T10:00:00.000Z",
  durationMinutes: 30,
  source: "synthetic",
  evidenceReference: "pr-atomic-1",
};

function sampleCreateInput(): CreateProofArtifactInput {
  return {
    candidateId: CANDIDATE_ID,
    actorId: CANDIDATE_ID,
    cryptoSchemaVersion: 1,
    signatureAlgorithm: "Ed25519",
    canonicalization: "jcs-rfc8785-v1",
    digestAlgorithm: "sha-256",
    keyId: "key-atomic-1",
    evidenceSchemaVersion: 1,
    evidenceIds: [EVT_1.id],
    evidenceDigest: "a".repeat(64),
    signedMessageDigest: "b".repeat(64),
    proofArtifactDigest: "c".repeat(64),
    signature: "A".repeat(86),
    idempotencyKey: IDEM_ID,
    requestDigest: "d".repeat(64),
    status: "active",
  };
}

function sampleRpcRow(idempotentReplay: boolean) {
  return {
    id: PROOF_ID,
    candidate_id: CANDIDATE_ID,
    actor_id: CANDIDATE_ID,
    crypto_schema_version: 1,
    signature_algorithm: "Ed25519",
    canonicalization: "jcs-rfc8785-v1",
    digest_algorithm: "sha-256",
    key_id: "key-atomic-1",
    evidence_schema_version: 1,
    evidence_ids: [EVT_1.id],
    evidence_digest: "a".repeat(64),
    signed_message_digest: "b".repeat(64),
    proof_artifact_digest: "c".repeat(64),
    signature: "A".repeat(86),
    verified_at: "2026-12-28T12:00:00+00:00",
    idempotency_key: IDEM_ID,
    request_digest: "d".repeat(64),
    status: "active",
    created_at: "2026-12-28T12:00:00+00:00",
    idempotent_replay: idempotentReplay,
  };
}

describe("Atomic proof persistence RPC adapter and proposed SQL migration", () => {
  it("persists proof and items atomically via create_evidence_proof_atomic RPC and handles replays", async () => {
    const rpcMock = vi.fn()
      .mockResolvedValueOnce({ data: [sampleRpcRow(false)], error: null })
      .mockResolvedValueOnce({ data: [sampleRpcRow(true)], error: null });
    const fromMock = vi.fn();
    const repo = new SupabaseAtomicProofRepository({ rpc: rpcMock, from: fromMock } as never);

    const created = await repo.createProof(sampleCreateInput());
    expect(created.idempotentReplay).toBe(false);
    expect(created.artifact.id).toBe(PROOF_ID);
    expect(created.artifact.verifiedAt).toBe("2026-12-28T12:00:00.000Z");
    expect(rpcMock).toHaveBeenCalledWith(
      "create_evidence_proof_atomic",
      expect.objectContaining({
        p_candidate_id: CANDIDATE_ID,
        p_idempotency_key: IDEM_ID,
        p_evidence_ids: [EVT_1.id],
        p_reuse_active_by_digest: true,
      }),
    );
    // Must not issue separate partial table inserts during createProof
    expect(fromMock).not.toHaveBeenCalled();

    const replayed = await repo.createProof(sampleCreateInput());
    expect(replayed.idempotentReplay).toBe(true);
    expect(replayed.artifact.id).toBe(PROOF_ID);
  });

  it("maps RPC SQLSTATEs (23505/42501/22023/55000) cleanly without masking errors", async () => {
    const rpcMock = vi.fn()
      .mockResolvedValueOnce({
        data: null,
        error: { code: "23505", message: "IDEMPOTENCY_CONFLICT" },
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "42501", message: "EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED" },
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "22023", message: "EVIDENCE_NOT_VALIDATED" },
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "55000", message: "SIGNING_KEY_NOT_ACTIVE" },
      })
      .mockResolvedValueOnce({
        data: null,
        error: { code: "23505", message: "unrelated_unique_violation" },
      })
      .mockResolvedValueOnce({
        data: [{ id: PROOF_ID }], // missing idempotent_replay flag
        error: null,
      });

    const repo = new SupabaseAtomicProofRepository({ rpc: rpcMock, from: vi.fn() } as never);

    await expect(repo.createProof(sampleCreateInput())).rejects.toBeInstanceOf(
      ProofIdempotencyConflictError,
    );
    await expect(repo.createProof(sampleCreateInput())).rejects.toMatchObject({
      name: "ProofPersistenceError",
      status: 404,
      code: "NOT_FOUND",
    });
    await expect(repo.createProof(sampleCreateInput())).rejects.toMatchObject({
      name: "ProofPersistenceError",
      status: 422,
      code: "VALIDATION_FAILED",
    });
    await expect(repo.createProof(sampleCreateInput())).rejects.toMatchObject({
      name: "ProofPersistenceError",
      status: 503,
      code: "SIGNING_UNAVAILABLE",
    });
    // Unrelated 23505 must fail closed without spoofing ProofIdempotencyConflictError
    await expect(repo.createProof(sampleCreateInput())).rejects.toThrow("Atomic proof persistence failed");
    await expect(repo.createProof(sampleCreateInput())).rejects.toThrow(
      "Atomic proof persistence omitted idempotency status",
    );
  });

  it("integrates cleanly with ProofOrchestrationService end-to-end", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const clock = () => new Date("2026-12-28T12:00:00.000Z");
    const keyResolver = new StaticKeyResolver([
      {
        keyId: "key-atomic-orch",
        algorithm: "Ed25519",
        publicKey: { format: "spki-pem", key: publicKey.export({ format: "pem", type: "spki" }).toString() },
        status: "active",
        notBefore: "2026-01-01T00:00:00.000Z",
        notAfter: "2027-06-01T00:00:00.000Z",
      },
    ]);

    const storedProofs = new Map<string, ReturnType<typeof sampleRpcRow>>();
    const rpcClient = {
      from: (table: string) => {
        if (table === "evidence_proofs") {
          let idemFilter = "";
          const q = {
            select: () => q,
            eq: (col: string, val: string) => {
              if (col === "idempotency_key") idemFilter = val;
              if (col === "id") idemFilter = val;
              return q;
            },
            limit: () => q,
            maybeSingle: async () => {
              for (const row of storedProofs.values()) {
                if (row.id === idemFilter || row.idempotency_key === idemFilter) {
                  return { data: row, error: null };
                }
              }
              return { data: null, error: null };
            },
          };
          return q;
        }
        throw new Error(`Unexpected table ${table}`);
      },
      rpc: async (_fn: string, args: Record<string, unknown>) => {
        const key = `${args.p_candidate_id}:${args.p_idempotency_key}`;
        const existing = storedProofs.get(key);
        if (existing) {
          if (existing.request_digest !== args.p_request_digest) {
            return { data: null, error: { code: "23505", message: "IDEMPOTENCY_CONFLICT" } };
          }
          return { data: [{ ...existing, idempotent_replay: true }], error: null };
        }
        const row = {
          id: PROOF_ID,
          candidate_id: String(args.p_candidate_id),
          actor_id: String(args.p_actor_id),
          crypto_schema_version: 1,
          signature_algorithm: "Ed25519",
          canonicalization: "jcs-rfc8785-v1",
          digest_algorithm: "sha-256",
          key_id: String(args.p_key_id),
          evidence_schema_version: 1,
          evidence_ids: args.p_evidence_ids as string[],
          evidence_digest: String(args.p_evidence_digest),
          signed_message_digest: String(args.p_signed_message_digest),
          proof_artifact_digest: String(args.p_proof_artifact_digest),
          signature: String(args.p_signature),
          verified_at: clock().toISOString(),
          idempotency_key: String(args.p_idempotency_key),
          request_digest: String(args.p_request_digest),
          status: "active",
          created_at: clock().toISOString(),
          idempotent_replay: false,
        };
        storedProofs.set(key, row);
        return { data: [row], error: null };
      },
    };

    const orchestrator = new ProofOrchestrationService({
      proofRepository: new SupabaseAtomicProofRepository(rpcClient as never),
      evidenceReader: { getEventsByIds: async () => [{ event: EVT_1, candidateId: CANDIDATE_ID }] },
      keyResolver,
      signingBoundary: createIsolatedEd25519SigningBoundary({
        keyId: "key-atomic-orch",
        privateKey: { format: "pkcs8-pem", key: privateKey.export({ format: "pem", type: "pkcs8" }).toString() },
        keyResolver,
        clock,
      }),
      auditRepository: new InMemoryAuditRepository(clock),
      disclosureAuthorizer: createDenyAllDisclosureAuthorization(),
      clock,
    });

    const created = await orchestrator.createProof({
      actor: { userId: CANDIDATE_ID, role: "candidate" },
      idempotencyKey: IDEM_ID,
      request: { evidenceIds: [EVT_1.id] },
    });
    expect(created.idempotentReplay).toBe(false);

    const verified = await orchestrator.verifyStoredProof({
      actor: { userId: CANDIDATE_ID, role: "candidate" },
      proofId: created.artifact.id,
    });
    expect(verified.cryptoResult.verified).toBe(true);
  });

  it("verifies security and atomicity invariants in proposed atomic migration SQL", () => {
    const sqlPath = resolve(
      process.cwd(),
      "docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql",
    );
    const sql = readFileSync(sqlPath, "utf8");

    expect(sql).toContain("PROPOSED MIGRATION (NOT APPLIED TO LIVE DATABASE");
    expect(sql).toContain("create unique index if not exists evidence_proofs_active_digest_uidx");
    expect(sql).toContain("create or replace function public.create_evidence_proof_atomic");
    expect(sql).toContain("security definer");
    expect(sql).toContain("set search_path = pg_catalog, public");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("e.candidate_id is not null");
    expect(sql).toContain("IDEMPOTENCY_CONFLICT");
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("revoke all on public.evidence_proofs from public, anon, authenticated");
    expect(sql).toContain("revoke all on function public.create_evidence_proof_atomic");
    expect(sql).toContain("Rollback Guidance");
  });
});
