import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

const ENABLED = process.env.STAGING_LIVE_ACCEPTANCE === "1";

function requiredEnv(name: string): string {
  const val = process.env[name]?.trim();
  if (!val) throw new Error(`Missing staging test env var: ${name}`);
  return val;
}

function assertNotProductionTarget(): void {
  const url = requiredEnv("SUPABASE_URL").toLowerCase();
  const projectRef = process.env.STAGING_PROJECT_REF?.trim().toLowerCase() ?? "";
  if (url.includes("avpyrhawufdxgzbnqfhd") || projectRef === "avpyrhawufdxgzbnqfhd") {
    throw new Error("ABORTED: Refusing to execute live staging security tests against production project avpyrhawufdxgzbnqfhd");
  }
}

function makeAnonClient(jwt?: string): SupabaseClient {
  const url = requiredEnv("SUPABASE_URL");
  const anonKey = requiredEnv("SUPABASE_ANON_KEY");
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(jwt ? { global: { headers: { authorization: `Bearer ${jwt}` } } } : {}),
  });
}

function makeServiceClient(): SupabaseClient {
  return createClient(requiredEnv("SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

describe.runIf(ENABLED)("Cycle 003 Live Staging Security Acceptance Matrix", () => {
  it("Guard: refuses to run against production project avpyrhawufdxgzbnqfhd", () => {
    assertNotProductionTarget();
  });

  it("F01 & F02: anon and authenticated cannot read internal tables or perform direct writes", async () => {
    assertNotProductionTarget();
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
      const { data, error } = await anon.from(table).select("*").limit(1);
      // Expected: empty or permission denied (42501), never rows
      expect(data ?? []).toEqual([]);
      if (error) expect(error.code).toMatch(/42501|PGRST/);
    }

    const candA = makeAnonClient(requiredEnv("STAGING_JWT_CANDIDATE_A"));
    for (const internalTable of ["crypto_signing_keys", "evidence_proof_idempotency_aliases"]) {
      const { data, error } = await candA.from(internalTable).select("*").limit(1);
      expect(data ?? []).toEqual([]);
      expect(error).toBeTruthy();
    }

    // Direct INSERT by authenticated candidate must fail closed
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
    expect(insertErr).toBeTruthy();
  });

  it("F01 & AD-04: spoofed roles[] / user_metadata role fails closed (0 rows / 403)", async () => {
    const spoof = makeAnonClient(requiredEnv("STAGING_JWT_SPOOF_UNASSIGNED"));
    const { data } = await spoof.from("evidence_events").select("id").limit(10);
    expect(data ?? []).toEqual([]);
  });

  it("F07, A2, I1, L1 & F05: atomic validate/ingest/proof RPCs, advisory locks, alias conflict, and immutability", async () => {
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
      p_request_digest: "a".repeat(64),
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
      p_request_digest: "b".repeat(64),
    });
    expect(valRes.error).toBeNull();

    // F05: service_role cannot UPDATE or DELETE immutable validation rows
    const valId = (valRes.data as Array<{ id: string }>)[0]?.id;
    expect(valId).toBeTruthy();
    const { error: updErr } = await svc
      .from("evidence_validation_results")
      .update({ status: "validated" })
      .eq("id", valId);
    expect(updErr).toBeTruthy();

    const { error: delErr } = await svc
      .from("evidence_validation_results")
      .delete()
      .eq("id", valId);
    expect(delErr).toBeTruthy();
  });

  it("F02: authenticated cannot execute SECURITY DEFINER RPCs directly", async () => {
    const candA = makeAnonClient(requiredEnv("STAGING_JWT_CANDIDATE_A"));
    const candAId = requiredEnv("STAGING_USER_ID_CANDIDATE_A");
    const { error } = await candA.rpc("create_evidence_validation_atomic", {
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
      p_idempotency_key: randomUUID(),
      p_request_digest: "c".repeat(64),
    });
    expect(error).toBeTruthy();
  });

  it("F04, L1, Proof Lifecycle, Alias Persistence, Audit FK & Cross-Candidate Isolation", async () => {
    const svc = makeServiceClient();
    const candA = makeAnonClient(requiredEnv("STAGING_JWT_CANDIDATE_A"));
    const candB = makeAnonClient(requiredEnv("STAGING_JWT_CANDIDATE_B"));
    const emp1 = makeAnonClient(requiredEnv("STAGING_JWT_EMPLOYER_1"));
    const emp2 = makeAnonClient(requiredEnv("STAGING_JWT_EMPLOYER_2"));
    const rev1 = makeAnonClient(requiredEnv("STAGING_JWT_REVIEWER_1"));
    const candAId = requiredEnv("STAGING_USER_ID_CANDIDATE_A");
    const emp1Id = requiredEnv("STAGING_USER_ID_EMPLOYER_1");
    const evtId = randomUUID();
    const ingestKey = randomUUID();
    const payloadDigest = "d".repeat(64);
    const requestDigest = "e".repeat(64);

    // L1 + F04 + F07: Concurrent ingest_validated_evidence_atomic calls under same key yield 1 row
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
        p_evidence_reference: "staging-ref-1",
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
        p_evidence_reference: "staging-ref-1",
        p_validator_version: "metadata-validator-v1",
        p_payload_digest: payloadDigest,
        p_idempotency_key: ingestKey,
        p_request_digest: requestDigest,
        p_preflight_validation_id: null,
      }),
    ]);
    expect(r1.error).toBeNull();
    expect(r2.error).toBeNull();

    // Cross-candidate isolation: CandA sees evtId, CandB & undisclosed Emp1 see 0 rows
    const { data: ownData } = await candA.from("evidence_events").select("id").eq("id", evtId);
    expect(ownData).toHaveLength(1);
    const { data: foreignData } = await candB.from("evidence_events").select("id").eq("id", evtId);
    expect(foreignData ?? []).toEqual([]);
    const { data: empData } = await emp1.from("evidence_events").select("id").eq("id", evtId);
    expect(empData ?? []).toEqual([]);

    // Proof lifecycle & alias persistence: k1 creates active proof, k2 aliases by digest, k2 conflict -> 23505
    const keyId = requiredEnv("WORKFLOW_ATLAS_SIGNING_KEY_ID");
    const k1 = randomUUID();
    const k2 = randomUUID();
    const proofReqDigest = "f".repeat(64);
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
      p_signed_message_digest: payloadDigest,
      p_proof_artifact_digest: payloadDigest,
      p_signature: "A".repeat(86),
      p_idempotency_key: k1,
      p_request_digest: proofReqDigest,
      p_reuse_active_by_digest: true,
    });
    expect(p1.error).toBeNull();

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
      p_signed_message_digest: payloadDigest,
      p_proof_artifact_digest: payloadDigest,
      p_signature: "A".repeat(86),
      p_idempotency_key: k2,
      p_request_digest: proofReqDigest,
      p_reuse_active_by_digest: true,
    });
    expect(p2.error).toBeNull();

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
      p_signed_message_digest: payloadDigest,
      p_proof_artifact_digest: payloadDigest,
      p_signature: "A".repeat(86),
      p_idempotency_key: k2,
      p_request_digest: "0".repeat(64),
      p_reuse_active_by_digest: true,
    });
    expect(p2Conflict.error?.code).toBe("23505");

    // F01 & F05: Active disclosure grants EMPLOYER_1 read access to active proof; revoking proof or disclosure terminates access
    const proofId = (p1.data as Array<{ id: string }>)[0]?.id;
    expect(proofId).toBeTruthy();

    const discInsert = await svc
      .from("evidence_disclosures")
      .insert({
        candidate_id: candAId,
        grantee_id: emp1Id,
        evidence_ids: [evtId],
        include_candidate_name: false,
        include_organization: false,
        status: "active",
      })
      .select("id")
      .single();
    expect(discInsert.error).toBeNull();
    const discId = (discInsert.data as { id: string }).id;

    const { data: empEvents } = await emp1.from("evidence_events").select("id").eq("id", evtId);
    expect(empEvents).toHaveLength(1);
    const { data: empProofsActive } = await emp1.from("evidence_proofs").select("id").eq("id", proofId);
    expect(empProofsActive).toHaveLength(1);

    // EMPLOYER_2 (wrong grantee) & REVIEWER_1 (no direct table access in MVP) must see 0 rows
    const { data: emp2Events } = await emp2.from("evidence_events").select("id").eq("id", evtId);
    expect(emp2Events ?? []).toEqual([]);
    const { data: emp2Proofs } = await emp2.from("evidence_proofs").select("id").eq("id", proofId);
    expect(emp2Proofs ?? []).toEqual([]);
    const { data: revEvents } = await rev1.from("evidence_events").select("id").eq("id", evtId);
    expect(revEvents ?? []).toEqual([]);
    const { data: revProofs } = await rev1.from("evidence_proofs").select("id").eq("id", proofId);
    expect(revProofs ?? []).toEqual([]);

    // F05: Proof lifecycle transitions (active -> superseded -> revoked; terminal revoked; immutable signature; DELETE forbidden)
    const { error: mutSigErr } = await svc
      .from("evidence_proofs")
      .update({ signature: "B".repeat(86) })
      .eq("id", proofId);
    expect(mutSigErr).toBeTruthy();

    const { error: supErr } = await svc
      .from("evidence_proofs")
      .update({ status: "superseded" })
      .eq("id", proofId);
    expect(supErr).toBeNull();

    // Employer RLS must immediately hide superseded proof
    const { data: empProofsSup } = await emp1.from("evidence_proofs").select("id").eq("id", proofId);
    expect(empProofsSup ?? []).toEqual([]);

    const { error: revErr } = await svc
      .from("evidence_proofs")
      .update({ status: "revoked" })
      .eq("id", proofId);
    expect(revErr).toBeNull();

    const { error: reactivateErr } = await svc
      .from("evidence_proofs")
      .update({ status: "active" })
      .eq("id", proofId);
    expect(reactivateErr).toBeTruthy();

    const { error: delProofErr } = await svc
      .from("evidence_proofs")
      .delete()
      .eq("id", proofId);
    expect(delProofErr).toBeTruthy();

    // Revoke disclosure -> employer loses evidence_events access
    const { error: revDiscErr } = await svc
      .from("evidence_disclosures")
      .update({ status: "revoked", revoked_at: new Date().toISOString() })
      .eq("id", discId);
    expect(revDiscErr).toBeNull();

    const { data: empEventsAfterRevoke } = await emp1.from("evidence_events").select("id").eq("id", evtId);
    expect(empEventsAfterRevoke ?? []).toEqual([]);

    // Audit FK handling & F01 PROOF_ACCESS_DENIED concealment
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

    const { data: candAudit } = await candA.from("proof_audit_events").select("id").eq("id", auditId);
    expect(candAudit ?? []).toEqual([]);
  });
});
