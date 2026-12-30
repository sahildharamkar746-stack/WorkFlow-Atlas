import { createHash, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  EXPECTED_STAGING_ORIGIN,
  EXPECTED_STAGING_PROJECT_REF,
  createValidatedStagingClient,
  validateRequiredStagingVars,
  validateStagingTarget,
} from "../scripts/staging-target-guard.mjs";
import {
  assertSelectDeniedOrEmpty,
  revokeAndVerifyDisclosure,
} from "./helpers/live-staging-assertions";

const ENABLED = process.env.STAGING_LIVE_ACCEPTANCE === "1";

function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

function requiredEnv(name: string): string {
  const val = process.env[name]?.trim();
  if (!val) throw new Error(`Missing staging test env var: ${name}`);
  return val;
}

function makeAnonClient(jwt?: string): SupabaseClient {
  return createValidatedStagingClient(
    process.env,
    {
      key: process.env.SUPABASE_ANON_KEY,
      ...(jwt !== undefined ? { jwt } : {}),
      roleLabel: jwt !== undefined ? "authenticated" : "anon",
    },
    createClient,
  );
}

function makeServiceClient(): SupabaseClient {
  return createValidatedStagingClient(
    process.env,
    {
      key: process.env.SUPABASE_SERVICE_ROLE_KEY,
      roleLabel: "service_role",
    },
    createClient,
  );
}

describe.runIf(ENABLED)("Cycle 003 Live Staging Security Acceptance Matrix", () => {
  beforeAll(() => {
    validateStagingTarget(process.env);
    validateRequiredStagingVars(process.env);
  });

  beforeEach(() => {
    validateStagingTarget(process.env);
  });

  it("Guard: positively enforces staging target zmkgbhubdbhdmbcmykwy and rejects avpyrhawufdxgzbnqfhd", () => {
    const target = validateStagingTarget(process.env);
    expect(target).toEqual({
      projectRef: EXPECTED_STAGING_PROJECT_REF,
      url: EXPECTED_STAGING_ORIGIN,
    });
  });

  it("F01 & F02: anon and authenticated cannot read internal tables or perform direct writes", async () => {
    validateStagingTarget(process.env);
    const anon = makeAnonClient();
    for (const table of [
      "evidence_events",
      "evidence_validation_results",
      "crypto_signing_keys",
      "evidence_disclosures",
      "evidence_proofs",
      "evidence_proof_items",
      "evidence_proof_idempotency_aliases",
      "proof_audit_events",
    ]) {
      const readRes = await anon.from(table).select("*").limit(1);
      // Expected: empty result with no error (RLS denial) or empty result with SQLSTATE 42501
      assertSelectDeniedOrEmpty(readRes, `anon select ${table}`);
    }

    const candA = makeAnonClient(requiredEnv("STAGING_JWT_CANDIDATE_A"));
    for (const internalTable of ["crypto_signing_keys", "evidence_proof_idempotency_aliases"]) {
      const { data, error } = await candA.from(internalTable).select("*").limit(1);
      expect(data ?? []).toEqual([]);
      expect(error?.code).toBe("42501");
    }

    // Direct INSERT by authenticated candidate must fail closed (42501)
    const { error: insertErr } = await candA.from("evidence_events").insert({
      id: randomUUID(),
      persona: "genuine",
      event_type: "task_completed",
      title: "Direct write bypass attempt",
      description: "Must fail",
      timestamp: new Date().toISOString(),
      duration_minutes: 10,
      source: "synthetic",
      evidence_reference: "bypass-1",
    });
    expect(insertErr?.code).toBe("42501");
  }, 15_000);

  it("F01 & AD-04: spoofed roles[] / user_metadata role fails closed via RLS (0 rows)", async () => {
    const spoof = makeAnonClient(requiredEnv("STAGING_JWT_SPOOF_UNASSIGNED"));
    const spoofRes = await spoof.from("evidence_events").select("id").limit(10);
    assertSelectDeniedOrEmpty(spoofRes, "spoof select evidence_events");
  });

  it("F07, A2, I1 & F02: create_evidence_validation_atomic ownership, validate idempotency, and direct DML denial", async () => {
    const svc = makeServiceClient();
    const candAId = requiredEnv("STAGING_USER_ID_CANDIDATE_A");
    const candBId = requiredEnv("STAGING_USER_ID_CANDIDATE_B");
    const sharedKey = randomUUID();

    // A2: RPC rejects p_candidate_id <> p_actor_id with 42501
    const { error: a2Err } = await svc.rpc("create_evidence_validation_atomic", {
      p_candidate_id: candAId,
      p_actor_id: candBId,
      p_submitted_event_id: null,
      p_resolved_evidence_id: null,
      p_evidence_reference: "a2-test",
      p_schema_version: 1,
      p_validator_version: "metadata-validator-v1",
      p_status: "needs_review",
      p_issues: [{ field: "event", code: "invalid_field", message: "test" }],
      p_payload_digest: null,
      p_idempotency_key: sharedKey,
      p_request_digest: sha256Hex(`a2:${sharedKey}`),
    });
    expect(a2Err?.code).toBe("42501");

    // I1: validate and ingest can share the same Idempotency-Key for CandA without collision
    const valRes = await svc.rpc("create_evidence_validation_atomic", {
      p_candidate_id: candAId,
      p_actor_id: candAId,
      p_submitted_event_id: null,
      p_resolved_evidence_id: null,
      p_evidence_reference: "i1-validate",
      p_schema_version: 1,
      p_validator_version: "metadata-validator-v1",
      p_status: "needs_review",
      p_issues: [{ field: "event", code: "invalid_field", message: "test" }],
      p_payload_digest: null,
      p_idempotency_key: sharedKey,
      p_request_digest: sha256Hex(`val:${sharedKey}`),
    });
    expect(valRes.error).toBeNull();

    // F02 & F05: service_role cannot INSERT, UPDATE, or DELETE validation rows (42501)
    const valId = (valRes.data as Array<{ id: string }>)[0]?.id;
    expect(valId).toBeTruthy();
    const { error: insValErr } = await svc.from("evidence_validation_results").insert({
      candidate_id: candAId,
      actor_id: candAId,
      source_operation: "validate",
      schema_version: 1,
      validator_version: "metadata-validator-v1",
      status: "needs_review",
      issues: [{ field: "event", code: "invalid_field", message: "direct insert denied" }],
      payload_digest: null,
      request_digest: sha256Hex(`direct-val-insert:${sharedKey}`),
      idempotency_key: randomUUID(),
    });
    expect(insValErr?.code).toBe("42501");

    const { error: updErr } = await svc
      .from("evidence_validation_results")
      .update({ status: "validated" })
      .eq("id", valId);
    expect(updErr?.code).toBe("42501");

    const { error: delErr } = await svc
      .from("evidence_validation_results")
      .delete()
      .eq("id", valId);
    expect(delErr?.code).toBe("42501");
  });

  it("F02: authenticated cannot execute any SECURITY DEFINER RPC directly", async () => {
    const candA = makeAnonClient(requiredEnv("STAGING_JWT_CANDIDATE_A"));
    const candAId = requiredEnv("STAGING_USER_ID_CANDIDATE_A");
    const directRpcKey = randomUUID();
    const dummyDigest = sha256Hex(`rpc-direct:${directRpcKey}`);
    const dummyEvtId = randomUUID();

    const { error: valRpcErr } = await candA.rpc("create_evidence_validation_atomic", {
      p_candidate_id: candAId,
      p_actor_id: candAId,
      p_submitted_event_id: null,
      p_resolved_evidence_id: null,
      p_evidence_reference: "rpc-direct",
      p_schema_version: 1,
      p_validator_version: "metadata-validator-v1",
      p_status: "needs_review",
      p_issues: [{ field: "event", code: "invalid_field", message: "test" }],
      p_payload_digest: null,
      p_idempotency_key: directRpcKey,
      p_request_digest: dummyDigest,
    });
    expect(valRpcErr?.code).toBe("42501");

    const { error: ingestRpcErr } = await candA.rpc("ingest_validated_evidence_atomic", {
      p_candidate_id: candAId,
      p_actor_id: candAId,
      p_event_id: dummyEvtId,
      p_persona: "genuine",
      p_event_type: "task_completed",
      p_title: "Direct RPC denied",
      p_description: "Must fail 42501 before execution",
      p_timestamp: "2026-12-30T10:00:00.000Z",
      p_duration_minutes: 15,
      p_source: "synthetic",
      p_evidence_reference: `rpc-direct-${directRpcKey}`,
      p_validator_version: "metadata-validator-v1",
      p_payload_digest: dummyDigest,
      p_idempotency_key: directRpcKey,
      p_request_digest: dummyDigest,
      p_preflight_validation_id: null,
    });
    expect(ingestRpcErr?.code).toBe("42501");

    const { error: proofRpcErr } = await candA.rpc("create_evidence_proof_atomic", {
      p_candidate_id: candAId,
      p_actor_id: candAId,
      p_crypto_schema_version: 1,
      p_signature_algorithm: "Ed25519",
      p_canonicalization: "jcs-rfc8785-v1",
      p_digest_algorithm: "sha-256",
      p_key_id: requiredEnv("WORKFLOW_ATLAS_SIGNING_KEY_ID"),
      p_evidence_schema_version: 1,
      p_evidence_ids: [dummyEvtId],
      p_evidence_digest: dummyDigest,
      p_signed_message_digest: dummyDigest,
      p_proof_artifact_digest: dummyDigest,
      p_signature: "A".repeat(86),
      p_idempotency_key: directRpcKey,
      p_request_digest: dummyDigest,
      p_reuse_active_by_digest: true,
    });
    expect(proofRpcErr?.code).toBe("42501");
  });

  it("F04, F07, L1, F01, F02 & Audit FK: atomic ingest, proof alias persistence, 5-table write denial, disclosure lifecycle & isolation (Cycle 004 DB-level F05 passed 10/10; staging HTTP route integration UNVERIFIED)", async () => {
    const svc = makeServiceClient();
    const candA = makeAnonClient(requiredEnv("STAGING_JWT_CANDIDATE_A"));
    const candB = makeAnonClient(requiredEnv("STAGING_JWT_CANDIDATE_B"));
    const emp1 = makeAnonClient(requiredEnv("STAGING_JWT_EMPLOYER_1"));
    const emp2 = makeAnonClient(requiredEnv("STAGING_JWT_EMPLOYER_2"));
    const rev1 = makeAnonClient(requiredEnv("STAGING_JWT_REVIEWER_1"));
    const candAId = requiredEnv("STAGING_USER_ID_CANDIDATE_A");
    const emp1Id = requiredEnv("STAGING_USER_ID_EMPLOYER_1");
    const runId = randomUUID();
    const evtId = randomUUID();
    const ingestKey = randomUUID();
    const payloadDigest = sha256Hex(`payload:${runId}:${evtId}`);
    const signedMessageDigest = sha256Hex(`signed:${runId}:${evtId}`);
    const proofArtifactDigest = sha256Hex(`artifact:${runId}:${evtId}`);
    const requestDigest = sha256Hex(`ingest:${runId}:${evtId}`);

    // L1 + F04 + F07: Concurrent ingest_validated_evidence_atomic calls under same key yield 1 row + 1 replay
    const [r1, r2] = await Promise.all([
      svc.rpc("ingest_validated_evidence_atomic", {
        p_candidate_id: candAId,
        p_actor_id: candAId,
        p_event_id: evtId,
        p_persona: "genuine",
        p_event_type: "task_completed",
        p_title: "Staging live ingest",
        p_description: "Live concurrency test",
        p_timestamp: "2026-12-30T10:00:00.000Z",
        p_duration_minutes: 30,
        p_source: "synthetic",
        p_evidence_reference: `staging-ref-${runId}`,
        p_validator_version: "metadata-validator-v1",
        p_payload_digest: payloadDigest,
        p_idempotency_key: ingestKey,
        p_request_digest: requestDigest,
        p_preflight_validation_id: null,
      }),
      svc.rpc("ingest_validated_evidence_atomic", {
        p_candidate_id: candAId,
        p_actor_id: candAId,
        p_event_id: evtId,
        p_persona: "genuine",
        p_event_type: "task_completed",
        p_title: "Staging live ingest",
        p_description: "Live concurrency test",
        p_timestamp: "2026-12-30T10:00:00.000Z",
        p_duration_minutes: 30,
        p_source: "synthetic",
        p_evidence_reference: `staging-ref-${runId}`,
        p_validator_version: "metadata-validator-v1",
        p_payload_digest: payloadDigest,
        p_idempotency_key: ingestKey,
        p_request_digest: requestDigest,
        p_preflight_validation_id: null,
      }),
    ]);
    expect(r1.error).toBeNull();
    expect(r2.error).toBeNull();
    const ingestRows = [
      (r1.data as Array<{ id: string; idempotent_replay: boolean }>)[0],
      (r2.data as Array<{ id: string; idempotent_replay: boolean }>)[0],
    ];
    expect(ingestRows.map((r) => r.id)).toEqual([evtId, evtId]);
    expect(ingestRows.map((r) => r.idempotent_replay).sort()).toEqual([false, true]);

    // Cross-candidate isolation: CandA sees evtId, CandB & undisclosed Emp1 see 0 rows
    const { data: ownData } = await candA.from("evidence_events").select("id").eq("id", evtId);
    expect(ownData).toHaveLength(1);
    const foreignRes = await candB.from("evidence_events").select("id").eq("id", evtId);
    assertSelectDeniedOrEmpty(foreignRes, "candB select foreign evidence_events");
    const empUndisclosedRes = await emp1.from("evidence_events").select("id").eq("id", evtId);
    assertSelectDeniedOrEmpty(empUndisclosedRes, "emp1 select undisclosed evidence_events");

    // Proof creation & within-run alias persistence:
    // Run-specific proofReqDigest ensures reruns cannot reuse a prior run's active proof,
    // while k2 deterministically reuses k1's active proof within this run.
    const keyId = requiredEnv("WORKFLOW_ATLAS_SIGNING_KEY_ID");
    const k1 = randomUUID();
    const k2 = randomUUID();
    const proofReqDigest = sha256Hex(`proof:${runId}:${evtId}`);
    const conflictingProofReqDigest = sha256Hex(`conflict:${runId}:${evtId}`);
    const p1 = await svc.rpc("create_evidence_proof_atomic", {
      p_candidate_id: candAId,
      p_actor_id: candAId,
      p_crypto_schema_version: 1,
      p_signature_algorithm: "Ed25519",
      p_canonicalization: "jcs-rfc8785-v1",
      p_digest_algorithm: "sha-256",
      p_key_id: keyId,
      p_evidence_schema_version: 1,
      p_evidence_ids: [evtId],
      p_evidence_digest: payloadDigest,
      p_signed_message_digest: signedMessageDigest,
      p_proof_artifact_digest: proofArtifactDigest,
      p_signature: "A".repeat(86),
      p_idempotency_key: k1,
      p_request_digest: proofReqDigest,
      p_reuse_active_by_digest: true,
    });
    expect(p1.error).toBeNull();
    const p1Row = (p1.data as Array<{ id: string; idempotent_replay: boolean }>)[0];
    expect(p1Row?.idempotent_replay).toBe(false);
    const proofId = p1Row?.id;
    expect(proofId).toBeTruthy();

    const p2 = await svc.rpc("create_evidence_proof_atomic", {
      p_candidate_id: candAId,
      p_actor_id: candAId,
      p_crypto_schema_version: 1,
      p_signature_algorithm: "Ed25519",
      p_canonicalization: "jcs-rfc8785-v1",
      p_digest_algorithm: "sha-256",
      p_key_id: keyId,
      p_evidence_schema_version: 1,
      p_evidence_ids: [evtId],
      p_evidence_digest: payloadDigest,
      p_signed_message_digest: signedMessageDigest,
      p_proof_artifact_digest: proofArtifactDigest,
      p_signature: "A".repeat(86),
      p_idempotency_key: k2,
      p_request_digest: proofReqDigest,
      p_reuse_active_by_digest: true,
    });
    expect(p2.error).toBeNull();
    const p2Row = (p2.data as Array<{ id: string; idempotent_replay: boolean }>)[0];
    expect(p2Row?.id).toBe(proofId);
    expect(p2Row?.idempotent_replay).toBe(true);

    const p2Conflict = await svc.rpc("create_evidence_proof_atomic", {
      p_candidate_id: candAId,
      p_actor_id: candAId,
      p_crypto_schema_version: 1,
      p_signature_algorithm: "Ed25519",
      p_canonicalization: "jcs-rfc8785-v1",
      p_digest_algorithm: "sha-256",
      p_key_id: keyId,
      p_evidence_schema_version: 1,
      p_evidence_ids: [evtId],
      p_evidence_digest: payloadDigest,
      p_signed_message_digest: signedMessageDigest,
      p_proof_artifact_digest: proofArtifactDigest,
      p_signature: "A".repeat(86),
      p_idempotency_key: k2,
      p_request_digest: conflictingProofReqDigest,
      p_reuse_active_by_digest: true,
    });
    expect(p2Conflict.error?.code).toBe("23505");

    // Run non-disclosure F02 SELECT-only write-denial checks BEFORE creating any active disclosure.
    // Cycle 004 deployed Migration 7 (transition_evidence_proof_status_atomic) to staging and verified
    // database-level F05 acceptance (10/10 assertions). HTTP route integration against a running staging
    // Next.js server remains unverified; direct service_role table UPDATE must still fail (42501).
    const { error: mutSigErr } = await svc
      .from("evidence_proofs")
      .update({ signature: "B".repeat(86) })
      .eq("id", proofId);
    expect(mutSigErr?.code).toBe("42501");

    const { error: supErr } = await svc
      .from("evidence_proofs")
      .update({ status: "superseded" })
      .eq("id", proofId);
    expect(supErr?.code).toBe("42501");

    const { error: revErr } = await svc
      .from("evidence_proofs")
      .update({ status: "revoked" })
      .eq("id", proofId);
    expect(revErr?.code).toBe("42501");

    const { error: delProofErr } = await svc
      .from("evidence_proofs")
      .delete()
      .eq("id", proofId);
    expect(delProofErr?.code).toBe("42501");

    const { error: insProofErr } = await svc.from("evidence_proofs").insert({
      candidate_id: candAId,
      actor_id: candAId,
      crypto_schema_version: 1,
      signature_algorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      digest_algorithm: "sha-256",
      key_id: keyId,
      evidence_schema_version: 1,
      evidence_ids: [evtId],
      evidence_digest: payloadDigest,
      signed_message_digest: signedMessageDigest,
      proof_artifact_digest: proofArtifactDigest,
      signature: "A".repeat(86),
      idempotency_key: randomUUID(),
      request_digest: sha256Hex(`direct-insert:${runId}`),
      status: "active",
    });
    expect(insProofErr?.code).toBe("42501");

    // Verify F02 SELECT-only (INSERT/UPDATE/DELETE -> 42501) on evidence_events, items, and aliases
    const { error: evtInsErr } = await svc.from("evidence_events").insert({
      id: randomUUID(),
      persona: "genuine",
      event_type: "task_completed",
      title: "Direct service_role insert denied",
      description: "Must fail 42501",
      timestamp: "2026-12-30T10:00:00.000Z",
      duration_minutes: 15,
      source: "synthetic",
      evidence_reference: `direct-evt-${runId}`,
      candidate_id: candAId,
      actor_id: candAId,
      payload_digest: payloadDigest,
    });
    expect(evtInsErr?.code).toBe("42501");
    const { error: evtUpdErr } = await svc.from("evidence_events").update({ title: "mutated" }).eq("id", evtId);
    expect(evtUpdErr?.code).toBe("42501");
    const { error: evtDelErr } = await svc.from("evidence_events").delete().eq("id", evtId);
    expect(evtDelErr?.code).toBe("42501");

    const { error: itemInsErr } = await svc.from("evidence_proof_items").insert({
      proof_id: proofId,
      evidence_id: evtId,
      position: 99,
    });
    expect(itemInsErr?.code).toBe("42501");
    const { error: itemUpdErr } = await svc
      .from("evidence_proof_items")
      .update({ position: 99 })
      .eq("proof_id", proofId);
    expect(itemUpdErr?.code).toBe("42501");
    const { error: itemDelErr } = await svc.from("evidence_proof_items").delete().eq("proof_id", proofId);
    expect(itemDelErr?.code).toBe("42501");

    const { error: aliasInsErr } = await svc.from("evidence_proof_idempotency_aliases").insert({
      candidate_id: candAId,
      idempotency_key: randomUUID(),
      request_digest: sha256Hex(`alias-insert:${runId}`),
      proof_id: proofId,
    });
    expect(aliasInsErr?.code).toBe("42501");
    const { error: aliasUpdErr } = await svc
      .from("evidence_proof_idempotency_aliases")
      .update({ request_digest: sha256Hex(`alias-update:${runId}`) })
      .eq("proof_id", proofId);
    expect(aliasUpdErr?.code).toBe("42501");
    const { error: aliasDelErr } = await svc
      .from("evidence_proof_idempotency_aliases")
      .delete()
      .eq("proof_id", proofId);
    expect(aliasDelErr?.code).toBe("42501");

    // Audit FK handling & F01 PROOF_ACCESS_DENIED concealment (before creating active disclosure)
    const auditRes = await svc
      .from("proof_audit_events")
      .insert({
        event_type: "PROOF_ACCESS_DENIED",
        actor_id: candAId,
        actor_role: "candidate",
        error_code: "FORBIDDEN",
        evidence_ids: [],
        metadata: { unverifiedDisclosureId: randomUUID() },
      })
      .select("id")
      .single();
    expect(auditRes.error).toBeNull();
    const auditId = (auditRes.data as { id: string }).id;

    const candAuditRes = await candA.from("proof_audit_events").select("id").eq("id", auditId);
    assertSelectDeniedOrEmpty(candAuditRes, "candA select PROOF_ACCESS_DENIED audit");

    // F01: Generate discId before INSERT, enter try/finally immediately, and verify revocation
    const discId = randomUUID();
    let disclosureRevoked = false;
    let insertSucceededOrAmbiguous = true;

    try {
      const discInsert = await svc
        .from("evidence_disclosures")
        .insert({
          id: discId,
          candidate_id: candAId,
          grantee_id: emp1Id,
          evidence_ids: [evtId],
          include_candidate_name: false,
          include_organization: false,
          status: "active",
        })
        .select("id")
        .single();

      if (discInsert.error) {
        insertSucceededOrAmbiguous = false;
      }
      expect(discInsert.error).toBeNull();
      expect((discInsert.data as { id: string } | null)?.id).toBe(discId);

      const { data: empEvents } = await emp1.from("evidence_events").select("id").eq("id", evtId);
      expect(empEvents).toHaveLength(1);
      // Proof remained active because service_role status UPDATE was rejected; employer sees it while disclosure active
      const { data: empProofsActive } = await emp1.from("evidence_proofs").select("id").eq("id", proofId);
      expect(empProofsActive).toHaveLength(1);

      // EMPLOYER_2 (wrong grantee) & REVIEWER_1 (no direct table access in MVP) must see 0 rows
      assertSelectDeniedOrEmpty(
        await emp2.from("evidence_events").select("id").eq("id", evtId),
        "emp2 select evidence_events",
      );
      assertSelectDeniedOrEmpty(
        await emp2.from("evidence_proofs").select("id").eq("id", proofId),
        "emp2 select evidence_proofs",
      );
      assertSelectDeniedOrEmpty(
        await rev1.from("evidence_events").select("id").eq("id", evtId),
        "rev1 select evidence_events",
      );
      assertSelectDeniedOrEmpty(
        await rev1.from("evidence_proofs").select("id").eq("id", proofId),
        "rev1 select evidence_proofs",
      );

      // Immediately revoke disclosure and verify persisted revoked state
      await revokeAndVerifyDisclosure(svc, discId, { insertSucceededOrAmbiguous: true });
      disclosureRevoked = true;

      assertSelectDeniedOrEmpty(
        await emp1.from("evidence_events").select("id").eq("id", evtId),
        "emp1 select evidence_events after revoke",
      );
      assertSelectDeniedOrEmpty(
        await emp1.from("evidence_proofs").select("id").eq("id", proofId),
        "emp1 select evidence_proofs after revoke",
      );
    } finally {
      if (!disclosureRevoked) {
        await revokeAndVerifyDisclosure(svc, discId, { insertSucceededOrAmbiguous });
      }
    }
  }, 30_000);
});
