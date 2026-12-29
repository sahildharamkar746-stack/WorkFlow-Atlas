-- ============================================================================
-- PROPOSED MIGRATION (NOT APPLIED TO LIVE DATABASE / PENDING MEMBER 3 REVIEW)
-- Target filename if promoted by Member 3:
--   supabase/migrations/20261229000000_atomic_proof_persistence.sql
--
-- Prerequisites:
--   1. public.evidence_events exists and has candidate_id uuid (from Member 3
--      ownership migration) before enforcing candidate_id ownership inside
--      public.create_evidence_proof_atomic.
--   2. Every table explicitly revokes default public ACL grants from anon and
--      authenticated and enables Row Level Security (RLS).
--
-- Idempotency & Concurrency Guarantees:
--   - Unique key (candidate_id, idempotency_key) prevents duplicate proof rows
--     for retries of the same request. Identical request_digest returns
--     idempotent_replay = true; differing request_digest raises SQLSTATE 23505
--     ('IDEMPOTENCY_CONFLICT').
--   - Partial unique index evidence_proofs_active_digest_uidx on
--     (candidate_id, key_id, request_digest) WHERE status = 'active' prevents
--     concurrent requests with different Idempotency-Keys from creating duplicate
--     active proofs for the same canonical payload and signing key.
--   - public.create_evidence_proof_atomic executes inside a single Postgres
--     transaction: any failure inserting evidence_proof_items or checking
--     evidence ownership automatically rolls back the evidence_proofs insert.
--
-- Rollback Guidance:
--   - Reversible additive DDL only if no dependent proof data must be retained:
--       drop function if exists public.create_evidence_proof_atomic(
--         uuid, uuid, integer, text, text, text, text, integer, uuid[],
--         text, text, text, text, uuid, text, boolean
--       );
--       drop table if exists public.proof_audit_events;
--       drop table if exists public.evidence_proof_items;
--       drop table if exists public.evidence_proofs;
--       drop table if exists public.evidence_disclosures;
--       drop table if exists public.crypto_signing_keys;
--   - If production proofs exist, follow Member 3's retention/export gate
--     before dropping tables; never drop tables with retained audit records.
-- ============================================================================

create table if not exists public.crypto_signing_keys (
  key_id text primary key check (key_id ~ '^[^\s[:cntrl:]]{1,256}$'),
  algorithm text not null check (algorithm = 'Ed25519'),
  public_key_format text not null check (public_key_format in ('spki-pem', 'spki-der-base64')),
  public_key_pem text,
  public_key_der_base64 text,
  status text not null check (status in ('active', 'rotated', 'expired', 'revoked')),
  not_before timestamptz not null,
  not_after timestamptz,
  rotated_at timestamptz,
  grace_until timestamptz,
  revoked_at timestamptz,
  revocation_reason text check (revocation_reason in ('compromise', 'superseded', 'cessation', 'unspecified')),
  created_at timestamptz not null default now(),
  check (
    (public_key_format = 'spki-pem' and public_key_pem is not null and public_key_der_base64 is null and public_key_pem !~* 'PRIVATE\s+KEY')
    or (public_key_format = 'spki-der-base64' and public_key_der_base64 is not null and public_key_pem is null)
  ),
  check (not_after is null or not_after >= not_before),
  check (rotated_at is null or rotated_at >= not_before),
  check (grace_until is null or (rotated_at is not null and grace_until >= rotated_at)),
  check (revoked_at is null or revoked_at >= not_before),
  check (status <> 'rotated' or rotated_at is not null),
  check (status <> 'active' or (rotated_at is null and grace_until is null and revoked_at is null and revocation_reason is null)),
  check (status = 'revoked' or (revoked_at is null and revocation_reason is null))
);

alter table public.crypto_signing_keys enable row level security;
revoke all on public.crypto_signing_keys from public, anon, authenticated;
grant select on public.crypto_signing_keys to authenticated;
grant all on public.crypto_signing_keys to service_role;

drop policy if exists crypto_signing_keys_read_authenticated on public.crypto_signing_keys;
create policy crypto_signing_keys_read_authenticated
  on public.crypto_signing_keys for select to authenticated
  using (true);

create table if not exists public.evidence_proofs (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references auth.users(id) on delete restrict,
  actor_id uuid not null references auth.users(id) on delete restrict,
  crypto_schema_version integer not null check (crypto_schema_version = 1),
  signature_algorithm text not null check (signature_algorithm = 'Ed25519'),
  canonicalization text not null check (canonicalization = 'jcs-rfc8785-v1'),
  digest_algorithm text not null check (digest_algorithm = 'sha-256'),
  key_id text not null references public.crypto_signing_keys(key_id) on delete restrict,
  evidence_schema_version integer not null check (evidence_schema_version = 1),
  evidence_ids uuid[] not null check (cardinality(evidence_ids) between 1 and 1000),
  evidence_digest text not null check (evidence_digest ~ '^[0-9a-f]{64}$'),
  signed_message_digest text not null check (signed_message_digest ~ '^[0-9a-f]{64}$'),
  proof_artifact_digest text not null check (proof_artifact_digest ~ '^[0-9a-f]{64}$'),
  signature text not null check (signature ~ '^[A-Za-z0-9_-]{86}$'),
  verified_at timestamptz not null default now(),
  idempotency_key uuid not null,
  request_digest text not null check (request_digest ~ '^[0-9a-f]{64}$'),
  status text not null check (status in ('active', 'superseded', 'revoked')) default 'active',
  created_at timestamptz not null default now(),
  unique (candidate_id, idempotency_key)
);

create index if not exists evidence_proofs_candidate_created_idx
  on public.evidence_proofs (candidate_id, created_at desc, id desc);
create index if not exists evidence_proofs_evidence_ids_gin_idx
  on public.evidence_proofs using gin (evidence_ids);
create unique index if not exists evidence_proofs_active_digest_uidx
  on public.evidence_proofs (candidate_id, key_id, request_digest)
  where status = 'active';

create table if not exists public.evidence_proof_items (
  proof_id uuid not null references public.evidence_proofs(id) on delete cascade,
  evidence_id uuid not null references public.evidence_events(id) on delete restrict,
  position integer not null check (position >= 0),
  primary key (proof_id, position),
  unique (proof_id, evidence_id)
);

create table if not exists public.evidence_disclosures (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references auth.users(id) on delete restrict,
  grantee_id uuid not null references auth.users(id) on delete restrict,
  evidence_ids uuid[] not null check (cardinality(evidence_ids) between 1 and 1000),
  include_candidate_name boolean not null default false,
  include_organization boolean not null default false,
  status text not null check (status in ('active', 'revoked')) default 'active',
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz
);

create index if not exists evidence_disclosures_grantee_idx
  on public.evidence_disclosures (grantee_id, candidate_id, created_at desc);

alter table public.evidence_proofs enable row level security;
alter table public.evidence_proof_items enable row level security;
alter table public.evidence_disclosures enable row level security;

revoke all on public.evidence_proofs from public, anon, authenticated;
revoke all on public.evidence_proof_items from public, anon, authenticated;
revoke all on public.evidence_disclosures from public, anon, authenticated;

grant select on public.evidence_proofs to authenticated;
grant select on public.evidence_proof_items to authenticated;
grant select on public.evidence_disclosures to authenticated;
grant all on public.evidence_proofs to service_role;
grant all on public.evidence_proof_items to service_role;
grant all on public.evidence_disclosures to service_role;

drop policy if exists evidence_proofs_select_own on public.evidence_proofs;
create policy evidence_proofs_select_own
  on public.evidence_proofs for select to authenticated
  using (candidate_id = (select auth.uid()));

drop policy if exists evidence_proofs_select_disclosed on public.evidence_proofs;
create policy evidence_proofs_select_disclosed
  on public.evidence_proofs for select to authenticated
  using (
    exists (
      select 1
      from public.evidence_disclosures d
      where d.candidate_id = evidence_proofs.candidate_id
        and d.grantee_id = (select auth.uid())
        and d.status = 'active'
        and d.revoked_at is null
        and (d.expires_at is null or d.expires_at > now())
        and evidence_proofs.evidence_ids <@ d.evidence_ids
    )
  );

drop policy if exists evidence_proof_items_select_via_proof on public.evidence_proof_items;
create policy evidence_proof_items_select_via_proof
  on public.evidence_proof_items for select to authenticated
  using (
    exists (
      select 1
      from public.evidence_proofs p
      where p.id = evidence_proof_items.proof_id
        and (
          p.candidate_id = (select auth.uid())
          or exists (
            select 1
            from public.evidence_disclosures d
            where d.candidate_id = p.candidate_id
              and d.grantee_id = (select auth.uid())
              and d.status = 'active'
              and d.revoked_at is null
              and (d.expires_at is null or d.expires_at > now())
              and p.evidence_ids <@ d.evidence_ids
          )
        )
    )
  );

drop policy if exists evidence_disclosures_select_party on public.evidence_disclosures;
create policy evidence_disclosures_select_party
  on public.evidence_disclosures for select to authenticated
  using (candidate_id = (select auth.uid()) or grantee_id = (select auth.uid()));

create table if not exists public.proof_audit_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  actor_id uuid not null references auth.users(id) on delete restrict,
  actor_role text not null check (actor_role in ('candidate', 'employer', 'reviewer', 'service')),
  proof_id uuid references public.evidence_proofs(id) on delete restrict,
  candidate_id uuid references auth.users(id) on delete restrict,
  disclosure_id uuid references public.evidence_disclosures(id) on delete restrict,
  key_id text,
  verification_context text check (verification_context in ('ingestion', 'historical_audit')),
  verification_status text check (verification_status in ('verified', 'invalid', 'unknown_or_untrusted', 'not_assessed', 'verification_error')),
  error_code text,
  evidence_ids uuid[] not null default '{}',
  evidence_digest text,
  signed_message_digest text,
  proof_artifact_digest text,
  trusted_anchor_recorded_at timestamptz,
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object')
);

create index if not exists proof_audit_events_proof_occurred_idx
  on public.proof_audit_events (proof_id, occurred_at desc);
create index if not exists proof_audit_events_actor_occurred_idx
  on public.proof_audit_events (actor_id, occurred_at desc);

alter table public.proof_audit_events enable row level security;
revoke all on public.proof_audit_events from public, anon, authenticated;
grant select on public.proof_audit_events to authenticated;
grant all on public.proof_audit_events to service_role;

drop policy if exists proof_audit_events_select_actor_or_owner on public.proof_audit_events;
create policy proof_audit_events_select_actor_or_owner
  on public.proof_audit_events for select to authenticated
  using (actor_id = (select auth.uid()) or candidate_id = (select auth.uid()));

create or replace function public.create_evidence_proof_atomic(
  p_candidate_id uuid,
  p_actor_id uuid,
  p_crypto_schema_version integer,
  p_signature_algorithm text,
  p_canonicalization text,
  p_digest_algorithm text,
  p_key_id text,
  p_evidence_schema_version integer,
  p_evidence_ids uuid[],
  p_evidence_digest text,
  p_signed_message_digest text,
  p_proof_artifact_digest text,
  p_signature text,
  p_idempotency_key uuid,
  p_request_digest text,
  p_reuse_active_by_digest boolean default true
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
  created_at timestamptz,
  idempotent_replay boolean
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_existing public.evidence_proofs%rowtype;
  v_created public.evidence_proofs%rowtype;
  v_distinct_count integer;
  v_owned_count integer;
begin
  if p_candidate_id is null or p_actor_id is null or p_candidate_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'CANDIDATE_OWNERSHIP_REQUIRED';
  end if;

  if p_evidence_ids is null or cardinality(p_evidence_ids) < 1 or cardinality(p_evidence_ids) > 1000 then
    raise exception using errcode = '22023', message = 'INVALID_EVIDENCE_IDS_LENGTH';
  end if;

  select count(distinct item) into v_distinct_count from unnest(p_evidence_ids) as item;
  if v_distinct_count <> cardinality(p_evidence_ids) then
    raise exception using errcode = '22023', message = 'DUPLICATE_EVIDENCE_IDS';
  end if;

  -- Serialize concurrent idempotency / active-digest creation for the same candidate
  perform pg_advisory_xact_lock(hashtextextended(p_candidate_id::text, 0));

  -- 1. Check prior record for (candidate_id, idempotency_key)
  select * into v_existing
  from public.evidence_proofs p
  where p.candidate_id = p_candidate_id
    and p.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.request_digest <> p_request_digest then
      raise exception using errcode = '23505', message = 'IDEMPOTENCY_CONFLICT';
    end if;
    return query select
      v_existing.id, v_existing.candidate_id, v_existing.actor_id,
      v_existing.crypto_schema_version, v_existing.signature_algorithm,
      v_existing.canonicalization, v_existing.digest_algorithm,
      v_existing.key_id, v_existing.evidence_schema_version,
      v_existing.evidence_ids, v_existing.evidence_digest,
      v_existing.signed_message_digest, v_existing.proof_artifact_digest,
      v_existing.signature, v_existing.verified_at,
      v_existing.idempotency_key, v_existing.request_digest,
      v_existing.status, v_existing.created_at, true;
    return;
  end if;

  -- 2. Verify all evidence events exist and belong to p_candidate_id
  --    Requires Member 3's candidate_id column on public.evidence_events;
  --    legacy rows with candidate_id IS NULL fail closed.
  select count(*) into v_owned_count
  from public.evidence_events e
  where e.id = any(p_evidence_ids)
    and e.candidate_id is not null
    and e.candidate_id = p_candidate_id;

  if v_owned_count <> cardinality(p_evidence_ids) then
    raise exception using errcode = '42501', message = 'EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED';
  end if;

  if not exists (
    select 1
    from public.crypto_signing_keys k
    where k.key_id = p_key_id
      and k.status = 'active'
  ) then
    raise exception using errcode = '42501', message = 'SIGNING_KEY_NOT_ACTIVE';
  end if;

  -- 3. Optional deduplication by active canonical digest & key
  if p_reuse_active_by_digest then
    select * into v_existing
    from public.evidence_proofs p
    where p.candidate_id = p_candidate_id
      and p.key_id = p_key_id
      and p.request_digest = p_request_digest
      and p.status = 'active'
    limit 1;

    if found then
      return query select
        v_existing.id, v_existing.candidate_id, v_existing.actor_id,
        v_existing.crypto_schema_version, v_existing.signature_algorithm,
        v_existing.canonicalization, v_existing.digest_algorithm,
        v_existing.key_id, v_existing.evidence_schema_version,
        v_existing.evidence_ids, v_existing.evidence_digest,
        v_existing.signed_message_digest, v_existing.proof_artifact_digest,
        v_existing.signature, v_existing.verified_at,
        v_existing.idempotency_key, v_existing.request_digest,
        v_existing.status, v_existing.created_at, true;
      return;
    end if;
  end if;

  -- 4. Insert proof artifact + ordered evidence_proof_items atomically
  insert into public.evidence_proofs (
    candidate_id, actor_id, crypto_schema_version, signature_algorithm,
    canonicalization, digest_algorithm, key_id, evidence_schema_version,
    evidence_ids, evidence_digest, signed_message_digest, proof_artifact_digest,
    signature, idempotency_key, request_digest, status
  ) values (
    p_candidate_id, p_actor_id, p_crypto_schema_version, p_signature_algorithm,
    p_canonicalization, p_digest_algorithm, p_key_id, p_evidence_schema_version,
    p_evidence_ids, p_evidence_digest, p_signed_message_digest, p_proof_artifact_digest,
    p_signature, p_idempotency_key, p_request_digest, 'active'
  )
  returning * into v_created;

  insert into public.evidence_proof_items (proof_id, evidence_id, position)
  select v_created.id, t.evidence_id, (t.ord - 1)::integer
  from unnest(p_evidence_ids) with ordinality as t(evidence_id, ord);

  return query select
    v_created.id, v_created.candidate_id, v_created.actor_id,
    v_created.crypto_schema_version, v_created.signature_algorithm,
    v_created.canonicalization, v_created.digest_algorithm,
    v_created.key_id, v_created.evidence_schema_version,
    v_created.evidence_ids, v_created.evidence_digest,
    v_created.signed_message_digest, v_created.proof_artifact_digest,
    v_created.signature, v_created.verified_at,
    v_created.idempotency_key, v_created.request_digest,
    v_created.status, v_created.created_at, false;
end;
$$;

revoke all on function public.create_evidence_proof_atomic(
  uuid, uuid, integer, text, text, text, text, integer, uuid[],
  text, text, text, text, uuid, text, boolean
) from public, anon, authenticated;

grant execute on function public.create_evidence_proof_atomic(
  uuid, uuid, integer, text, text, text, text, integer, uuid[],
  text, text, text, text, uuid, text, boolean
) to service_role;
