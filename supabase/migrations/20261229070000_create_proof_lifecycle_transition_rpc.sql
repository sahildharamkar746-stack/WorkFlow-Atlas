-- WorkFlow-Atlas Cycle 004 — F05 Proof Lifecycle Transition RPC
-- Forward-only migration (local artifact; requires Member 1 authorization before remote execution).
-- Preserves F02 strict SELECT-only service_role privileges on public.evidence_proofs while
-- providing an audited, advisory-locked, SECURITY DEFINER boundary for permitted status transitions.

begin;

create or replace function public.transition_evidence_proof_status_atomic(
  p_proof_id uuid,
  p_candidate_id uuid,
  p_actor_id uuid,
  p_target_status text,
  p_reason text default null
)
returns table (
  id uuid,
  candidate_id uuid,
  actor_id uuid,
  crypto_schema_version integer,
  signature_algorithm text,
  canonicalization text,
  digest_algorithm text,
  key_id text,
  evidence_schema_version integer,
  evidence_ids uuid[],
  evidence_digest text,
  signed_message_digest text,
  proof_artifact_digest text,
  signature text,
  verified_at timestamptz,
  idempotency_key uuid,
  request_digest text,
  status text,
  previous_status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_proof public.evidence_proofs%rowtype;
  v_updated public.evidence_proofs%rowtype;
  v_event_type text;
  v_reason text;
  v_metadata jsonb;
begin
  -- 1. Input & candidate-only ownership validation (fail closed; no service-role actor spoofing)
  if p_proof_id is null or p_candidate_id is null or p_actor_id is null then
    raise exception using errcode = '22023', message = 'PROOF_TRANSITION_INPUT_REQUIRED';
  end if;

  if p_actor_id <> p_candidate_id then
    raise exception using errcode = '42501', message = 'CANDIDATE_OWNERSHIP_REQUIRED';
  end if;

  if p_target_status is null or p_target_status not in ('superseded', 'revoked') then
    raise exception using errcode = '22023', message = 'INVALID_PROOF_TARGET_STATUS';
  end if;

  -- 2. L1: Candidate-scoped proof-namespace advisory lock (serializes with create_evidence_proof_atomic)
  perform pg_advisory_xact_lock(hashtextextended('proof:' || p_candidate_id::text, 0));

  -- 3. Lock target proof row and verify existence + A2 candidate ownership without leaking existence
  select *
  into v_proof
  from public.evidence_proofs p
  where p.id = p_proof_id
  for update;

  if not found or v_proof.candidate_id <> p_candidate_id then
    raise exception using errcode = '42501', message = 'PROOF_OWNERSHIP_OR_EXISTENCE_FAILED';
  end if;

  -- 4. F05 lifecycle transition enforcement (defense-in-depth alongside evidence_proofs_mutation_guard)
  if v_proof.status = 'revoked' then
    raise exception using errcode = '42501', message = 'PROOF_REVOKED_TERMINAL';
  end if;

  if not (
    (v_proof.status = 'active' and p_target_status in ('superseded', 'revoked'))
    or (v_proof.status = 'superseded' and p_target_status = 'revoked')
  ) then
    raise exception using errcode = '42501', message = 'INVALID_PROOF_STATUS_TRANSITION';
  end if;

  -- 5. Single-column status update (all 18 immutable columns enforced by evidence_proofs_mutation_guard)
  update public.evidence_proofs
  set status = p_target_status
  where public.evidence_proofs.id = v_proof.id
  returning * into v_updated;

  -- 6. Atomic audit trail record in the same transaction
  v_event_type := case
    when v_updated.status = 'revoked' then 'PROOF_REVOKED'
    else 'PROOF_SUPERSEDED'
  end;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  v_metadata := jsonb_build_object(
    'operation', 'transitionProofStatus',
    'previousStatus', v_proof.status,
    'newStatus', v_updated.status
  );
  if v_reason is not null then
    v_metadata := v_metadata || jsonb_build_object('reason', left(v_reason, 256));
  end if;

  insert into public.proof_audit_events (
    event_type,
    actor_id,
    actor_role,
    proof_id,
    candidate_id,
    key_id,
    evidence_ids,
    evidence_digest,
    signed_message_digest,
    proof_artifact_digest,
    trusted_anchor_recorded_at,
    metadata
  ) values (
    v_event_type,
    p_actor_id,
    'candidate',
    v_updated.id,
    v_updated.candidate_id,
    v_updated.key_id,
    v_updated.evidence_ids,
    v_updated.evidence_digest,
    v_updated.signed_message_digest,
    v_updated.proof_artifact_digest,
    v_updated.verified_at,
    v_metadata
  );

  return query select
    v_updated.id,
    v_updated.candidate_id,
    v_updated.actor_id,
    v_updated.crypto_schema_version,
    v_updated.signature_algorithm,
    v_updated.canonicalization,
    v_updated.digest_algorithm,
    v_updated.key_id,
    v_updated.evidence_schema_version,
    v_updated.evidence_ids,
    v_updated.evidence_digest,
    v_updated.signed_message_digest,
    v_updated.proof_artifact_digest,
    v_updated.signature,
    v_updated.verified_at,
    v_updated.idempotency_key,
    v_updated.request_digest,
    v_updated.status,
    v_proof.status,
    v_updated.created_at;
end;
$$;

alter function public.transition_evidence_proof_status_atomic(
  uuid, uuid, uuid, text, text
) owner to postgres;

revoke all on function public.transition_evidence_proof_status_atomic(
  uuid, uuid, uuid, text, text
) from public, anon, authenticated, service_role;

grant execute on function public.transition_evidence_proof_status_atomic(
  uuid, uuid, uuid, text, text
) to service_role;

commit;
