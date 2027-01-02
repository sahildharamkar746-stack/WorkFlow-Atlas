-- PROPOSED MIGRATION — NOT APPLIED TO PRODUCTION
-- Addresses Supabase Performance Advisor findings on project avpyrhawufdxgzbnqfhd:
--   1. 8 INFO: unindexed_foreign_keys -> adds covering B-tree indexes.
--   2. 10 WARN: auth_rls_initplan -> wraps auth.jwt() directly inside (select auth.jwt())
--      while preserving exact existing authorization semantics byte-for-byte.
--
-- Deferred intentionally (DO NOT modify):
--   - 10 INFO: unused_index (0 production users; no workload history yet).
--   - 4 WARN: multiple_permissive_policies (candidate/employer SELECT policies are
--     mutually exclusive by app_metadata.role and kept separate for auditability).
--
-- Rollback:
--   DROP INDEX IF EXISTS the 8 indexes below, and restore the original policy
--   expressions from migration 20261229040000_enable_f01_rls_policies.sql.

-- 1. Covering indexes for the 8 unindexed foreign keys
CREATE INDEX IF NOT EXISTS evidence_events_validation_id_idx
  ON public.evidence_events (validation_id);

CREATE INDEX IF NOT EXISTS evidence_proof_idempotency_aliases_proof_id_idx
  ON public.evidence_proof_idempotency_aliases (proof_id);

CREATE INDEX IF NOT EXISTS evidence_proof_items_evidence_id_idx
  ON public.evidence_proof_items (evidence_id);

CREATE INDEX IF NOT EXISTS evidence_proofs_actor_id_idx
  ON public.evidence_proofs (actor_id);

CREATE INDEX IF NOT EXISTS evidence_proofs_key_id_idx
  ON public.evidence_proofs (key_id);

CREATE INDEX IF NOT EXISTS evidence_validation_results_actor_id_idx
  ON public.evidence_validation_results (actor_id);

CREATE INDEX IF NOT EXISTS proof_audit_events_candidate_id_idx
  ON public.proof_audit_events (candidate_id);

CREATE INDEX IF NOT EXISTS proof_audit_events_disclosure_id_idx
  ON public.proof_audit_events (disclosure_id);

-- 2. InitPlan optimization for the 10 RLS policies flagged by auth_rls_initplan
--    Replaces (SELECT ((auth.jwt() -> 'app_metadata') ->> 'role')) with
--    (((SELECT auth.jwt()) -> 'app_metadata') ->> 'role').
--    Authorization predicates are completely unchanged.

DROP POLICY IF EXISTS evidence_events_select_own ON public.evidence_events;
CREATE POLICY evidence_events_select_own ON public.evidence_events
  FOR SELECT TO authenticated
  USING (
    ((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'candidate'::text)
    AND (candidate_id IS NOT NULL)
    AND (candidate_id = (SELECT auth.uid() AS uid))
  );

DROP POLICY IF EXISTS evidence_events_select_disclosed ON public.evidence_events;
CREATE POLICY evidence_events_select_disclosed ON public.evidence_events
  FOR SELECT TO authenticated
  USING (
    ((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'employer'::text)
    AND (candidate_id IS NOT NULL)
    AND (EXISTS (
      SELECT 1 FROM public.evidence_disclosures d
      WHERE d.candidate_id = evidence_events.candidate_id
        AND d.grantee_id = (SELECT auth.uid() AS uid)
        AND d.status = 'active'::text
        AND d.revoked_at IS NULL
        AND (d.expires_at IS NULL OR d.expires_at > now())
        AND evidence_events.id = ANY (d.evidence_ids)
    ))
  );

DROP POLICY IF EXISTS evidence_validation_select_own ON public.evidence_validation_results;
CREATE POLICY evidence_validation_select_own ON public.evidence_validation_results
  FOR SELECT TO authenticated
  USING (
    ((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'candidate'::text)
    AND (candidate_id IS NOT NULL)
    AND (candidate_id = (SELECT auth.uid() AS uid))
  );

DROP POLICY IF EXISTS evidence_disclosures_select_candidate ON public.evidence_disclosures;
CREATE POLICY evidence_disclosures_select_candidate ON public.evidence_disclosures
  FOR SELECT TO authenticated
  USING (
    ((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'candidate'::text)
    AND (candidate_id IS NOT NULL)
    AND (candidate_id = (SELECT auth.uid() AS uid))
  );

DROP POLICY IF EXISTS evidence_disclosures_select_employer ON public.evidence_disclosures;
CREATE POLICY evidence_disclosures_select_employer ON public.evidence_disclosures
  FOR SELECT TO authenticated
  USING (
    ((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'employer'::text)
    AND (grantee_id IS NOT NULL)
    AND (grantee_id = (SELECT auth.uid() AS uid))
    AND (status = 'active'::text)
    AND (revoked_at IS NULL)
    AND ((expires_at IS NULL) OR (expires_at > now()))
  );

DROP POLICY IF EXISTS evidence_proofs_select_own ON public.evidence_proofs;
CREATE POLICY evidence_proofs_select_own ON public.evidence_proofs
  FOR SELECT TO authenticated
  USING (
    ((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'candidate'::text)
    AND (candidate_id IS NOT NULL)
    AND (candidate_id = (SELECT auth.uid() AS uid))
  );

DROP POLICY IF EXISTS evidence_proofs_select_disclosed ON public.evidence_proofs;
CREATE POLICY evidence_proofs_select_disclosed ON public.evidence_proofs
  FOR SELECT TO authenticated
  USING (
    ((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'employer'::text)
    AND (candidate_id IS NOT NULL)
    AND (status = 'active'::text)
    AND (cardinality(evidence_ids) >= 1)
    AND (EXISTS (
      SELECT 1 FROM public.evidence_disclosures d
      WHERE d.candidate_id = evidence_proofs.candidate_id
        AND d.grantee_id = (SELECT auth.uid() AS uid)
        AND d.status = 'active'::text
        AND d.revoked_at IS NULL
        AND (d.expires_at IS NULL OR d.expires_at > now())
        AND cardinality(d.evidence_ids) >= 1
        AND evidence_proofs.evidence_ids <@ d.evidence_ids
    ))
  );

DROP POLICY IF EXISTS evidence_proof_items_select_via_proof ON public.evidence_proof_items;
CREATE POLICY evidence_proof_items_select_via_proof ON public.evidence_proof_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.evidence_proofs p
      WHERE p.id = evidence_proof_items.proof_id
        AND p.candidate_id IS NOT NULL
        AND evidence_proof_items.evidence_id = ANY (p.evidence_ids)
        AND (
          (((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'candidate'::text)
            AND p.candidate_id = (SELECT auth.uid() AS uid))
          OR
          (((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'employer'::text)
            AND p.status = 'active'::text
            AND cardinality(p.evidence_ids) >= 1
            AND EXISTS (
              SELECT 1 FROM public.evidence_disclosures d
              WHERE d.candidate_id = p.candidate_id
                AND d.grantee_id = (SELECT auth.uid() AS uid)
                AND d.status = 'active'::text
                AND d.revoked_at IS NULL
                AND (d.expires_at IS NULL OR d.expires_at > now())
                AND cardinality(d.evidence_ids) >= 1
                AND p.evidence_ids <@ d.evidence_ids
                AND evidence_proof_items.evidence_id = ANY (d.evidence_ids)
            ))
        )
    )
  );

DROP POLICY IF EXISTS proof_audit_events_select_candidate ON public.proof_audit_events;
CREATE POLICY proof_audit_events_select_candidate ON public.proof_audit_events
  FOR SELECT TO authenticated
  USING (
    ((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'candidate'::text)
    AND (event_type <> 'PROOF_ACCESS_DENIED'::text)
    AND (
      ((candidate_id IS NOT NULL) AND (candidate_id = (SELECT auth.uid() AS uid)))
      OR ((candidate_id IS NULL) AND (actor_id = (SELECT auth.uid() AS uid)) AND (actor_role = 'candidate'::text))
    )
  );

DROP POLICY IF EXISTS proof_audit_events_select_employer ON public.proof_audit_events;
CREATE POLICY proof_audit_events_select_employer ON public.proof_audit_events
  FOR SELECT TO authenticated
  USING (
    ((((SELECT auth.jwt()) -> 'app_metadata'::text) ->> 'role'::text) = 'employer'::text)
    AND (event_type <> 'PROOF_ACCESS_DENIED'::text)
    AND (actor_id = (SELECT auth.uid() AS uid))
    AND (actor_role = 'employer'::text)
    AND (
      ((disclosure_id IS NULL) AND (proof_id IS NULL) AND (candidate_id IS NULL))
      OR ((disclosure_id IS NOT NULL) AND (EXISTS (
        SELECT 1 FROM public.evidence_disclosures d
        WHERE d.id = proof_audit_events.disclosure_id
          AND d.grantee_id = (SELECT auth.uid() AS uid)
          AND d.status = 'active'::text
          AND d.revoked_at IS NULL
          AND (d.expires_at IS NULL OR d.expires_at > now())
      )))
    )
  );
