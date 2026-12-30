begin;

-- 1. Public Key Registry (SPKI public keys only; never private keys)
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
alter table public.crypto_signing_keys no force row level security;
-- F02 + F01: zero direct PostgREST access for anon or authenticated; service_role cannot DELETE/TRUNCATE
revoke all on table public.crypto_signing_keys from public, anon, authenticated, service_role;
grant select, insert, update on table public.crypto_signing_keys to service_role;

-- F05: Protect immutable public key material & monotonic lifecycle transitions on crypto_signing_keys
create or replace function public.guard_crypto_signing_key_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = '42501', message = 'SIGNING_KEY_DELETE_FORBIDDEN';
  end if;

  if new.key_id <> old.key_id
     or new.algorithm <> old.algorithm
     or new.public_key_format <> old.public_key_format
     or new.public_key_pem is distinct from old.public_key_pem
     or new.public_key_der_base64 is distinct from old.public_key_der_base64
     or new.not_before <> old.not_before
     or new.created_at <> old.created_at then
    raise exception using errcode = '42501', message = 'SIGNING_KEY_IMMUTABLE_FIELDS';
  end if;

  if (old.not_after is not null and (new.not_after is null or new.not_after > old.not_after))
     or (old.rotated_at is not null and new.rotated_at is distinct from old.rotated_at)
     or (old.grace_until is not null and new.grace_until is distinct from old.grace_until)
     or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at) then
    raise exception using errcode = '42501', message = 'SIGNING_KEY_IMMUTABLE_LIFECYCLE_WINDOW';
  end if;

  if old.status = 'revoked' then
    raise exception using errcode = '42501', message = 'SIGNING_KEY_REVOKED_TERMINAL';
  end if;

  if (old.status = 'active' and new.status not in ('rotated', 'expired', 'revoked'))
     or (old.status = 'rotated' and new.status not in ('expired', 'revoked'))
     or (old.status = 'expired' and new.status <> 'revoked') then
    raise exception using errcode = '42501', message = 'INVALID_SIGNING_KEY_TRANSITION';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_crypto_signing_key_mutation() from public, anon, authenticated, service_role;

drop trigger if exists crypto_signing_keys_mutation_guard on public.crypto_signing_keys;
create trigger crypto_signing_keys_mutation_guard
  before update or delete on public.crypto_signing_keys
  for each row
  execute function public.guard_crypto_signing_key_mutation();

-- 2. Disclosures with lifecycle & self-share invariants (M1-REG-09)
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
  revoked_at timestamptz,
  constraint evidence_disclosures_distinct_parties_check check (candidate_id <> grantee_id),
  constraint evidence_disclosures_expiry_after_created_check check (expires_at is null or expires_at > created_at),
  constraint evidence_disclosures_revocation_parity_check check (
    (status = 'active' and revoked_at is null)
    or (status = 'revoked' and revoked_at is not null)
  )
);

create index if not exists evidence_disclosures_grantee_idx
  on public.evidence_disclosures (grantee_id, candidate_id, created_at desc);
create index if not exists evidence_disclosures_candidate_idx
  on public.evidence_disclosures (candidate_id, created_at desc);

alter table public.evidence_disclosures enable row level security;
alter table public.evidence_disclosures no force row level security;
revoke all on table public.evidence_disclosures from public, anon, authenticated, service_role;
grant select, insert, update on table public.evidence_disclosures to service_role;

create or replace function public.guard_evidence_disclosure_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_distinct_count integer;
  v_owned_count integer;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'active' or new.revoked_at is not null then
      raise exception using errcode = '22023', message = 'NEW_DISCLOSURE_MUST_BE_ACTIVE';
    end if;

    select count(distinct x) into v_distinct_count from unnest(new.evidence_ids) as x;
    if v_distinct_count <> cardinality(new.evidence_ids) then
      raise exception using errcode = '22023', message = 'DUPLICATE_DISCLOSURE_EVIDENCE_IDS';
    end if;

    select count(*) into v_owned_count
    from public.evidence_events e
    where e.id = any(new.evidence_ids)
      and e.candidate_id is not null
      and e.candidate_id = new.candidate_id
      and e.validation_id is not null;

    if v_owned_count <> cardinality(new.evidence_ids) then
      raise exception using errcode = '42501', message = 'DISCLOSURE_EVIDENCE_OWNERSHIP_FAILED';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    raise exception using errcode = '42501', message = 'DISCLOSURE_DELETE_FORBIDDEN';
  end if;

  if old.status <> 'active' or new.status <> 'revoked' or new.revoked_at is null
     or new.id <> old.id or new.candidate_id <> old.candidate_id or new.grantee_id <> old.grantee_id
     or new.evidence_ids <> old.evidence_ids or new.include_candidate_name <> old.include_candidate_name
     or new.include_organization <> old.include_organization or new.created_at <> old.created_at
     or new.expires_at is distinct from old.expires_at then
    raise exception using errcode = '42501', message = 'ONLY_ACTIVE_TO_REVOKED_TRANSITION_PERMITTED';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_evidence_disclosure_mutation() from public, anon, authenticated, service_role;

drop trigger if exists evidence_disclosures_mutation_guard on public.evidence_disclosures;
create trigger evidence_disclosures_mutation_guard
  before insert or update or delete on public.evidence_disclosures
  for each row
  execute function public.guard_evidence_disclosure_mutation();

-- 3. Proofs, Secondary Alias Idempotency, and Proof Items (A2 + I1 + F05 + ON DELETE RESTRICT)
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

alter table public.evidence_proofs enable row level security;
alter table public.evidence_proofs no force row level security;
-- F02: inserts exclusively via create_evidence_proof_atomic (postgres owner); service_role retains SELECT + guarded status UPDATE
revoke all on table public.evidence_proofs from public, anon, authenticated, service_role;
grant select, update on table public.evidence_proofs to service_role;

-- F05: Protect all 18 immutable proof columns & enforce monotonic lifecycle status transitions
create or replace function public.guard_evidence_proof_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception using errcode = '42501', message = 'PROOF_DELETE_FORBIDDEN';
  end if;

  if new.id <> old.id
     or new.candidate_id <> old.candidate_id
     or new.actor_id <> old.actor_id
     or new.crypto_schema_version <> old.crypto_schema_version
     or new.signature_algorithm <> old.signature_algorithm
     or new.canonicalization <> old.canonicalization
     or new.digest_algorithm <> old.digest_algorithm
     or new.key_id <> old.key_id
     or new.evidence_schema_version <> old.evidence_schema_version
     or new.evidence_ids <> old.evidence_ids
     or new.evidence_digest <> old.evidence_digest
     or new.signed_message_digest <> old.signed_message_digest
     or new.proof_artifact_digest <> old.proof_artifact_digest
     or new.signature <> old.signature
     or new.verified_at <> old.verified_at
     or new.idempotency_key <> old.idempotency_key
     or new.request_digest <> old.request_digest
     or new.created_at <> old.created_at then
    raise exception using errcode = '42501', message = 'PROOF_IMMUTABLE_FIELDS';
  end if;

  if old.status = 'revoked' then
    raise exception using errcode = '42501', message = 'PROOF_REVOKED_TERMINAL';
  end if;

  if (old.status = 'active' and new.status not in ('superseded', 'revoked'))
     or (old.status = 'superseded' and new.status <> 'revoked') then
    raise exception using errcode = '42501', message = 'INVALID_PROOF_STATUS_TRANSITION';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_evidence_proof_mutation() from public, anon, authenticated, service_role;

drop trigger if exists evidence_proofs_mutation_guard on public.evidence_proofs;
create trigger evidence_proofs_mutation_guard
  before update or delete on public.evidence_proofs
  for each row
  execute function public.guard_evidence_proof_mutation();

create table if not exists public.evidence_proof_idempotency_aliases (
  candidate_id uuid not null references auth.users(id) on delete restrict,
  idempotency_key uuid not null,
  request_digest text not null check (request_digest ~ '^[0-9a-f]{64}$'),
  proof_id uuid not null references public.evidence_proofs(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (candidate_id, idempotency_key)
);

alter table public.evidence_proof_idempotency_aliases enable row level security;
alter table public.evidence_proof_idempotency_aliases no force row level security;
revoke all on table public.evidence_proof_idempotency_aliases from public, anon, authenticated, service_role;
grant select on table public.evidence_proof_idempotency_aliases to service_role;

drop trigger if exists evidence_proof_aliases_immutable_trigger on public.evidence_proof_idempotency_aliases;
create trigger evidence_proof_aliases_immutable_trigger
  before update or delete on public.evidence_proof_idempotency_aliases
  for each row
  execute function public.prevent_immutable_row_mutation();

create table if not exists public.evidence_proof_items (
  proof_id uuid not null references public.evidence_proofs(id) on delete restrict,
  evidence_id uuid not null references public.evidence_events(id) on delete restrict,
  position integer not null check (position >= 0),
  primary key (proof_id, position),
  unique (proof_id, evidence_id)
);

alter table public.evidence_proof_items enable row level security;
alter table public.evidence_proof_items no force row level security;
revoke all on table public.evidence_proof_items from public, anon, authenticated, service_role;
grant select on table public.evidence_proof_items to service_role;

drop trigger if exists evidence_proof_items_immutable_trigger on public.evidence_proof_items;
create trigger evidence_proof_items_immutable_trigger
  before update or delete on public.evidence_proof_items
  for each row
  execute function public.prevent_immutable_row_mutation();

-- 4. Strictly Append-Only Proof & Verification Audit Log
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
alter table public.proof_audit_events no force row level security;
revoke all on table public.proof_audit_events from public, anon, authenticated, service_role;
grant select, insert on table public.proof_audit_events to service_role;

drop trigger if exists proof_audit_events_immutable_trigger on public.proof_audit_events;
create trigger proof_audit_events_immutable_trigger
  before update or delete on public.proof_audit_events
  for each row
  execute function public.prevent_immutable_row_mutation();

-- 5. F07 RPC 3 — Hardened Atomic Proof Persistence RPC (A2 + I1 + L1 + AD-01 + Key Window)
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
  v_alias public.evidence_proof_idempotency_aliases%rowtype;
  v_created public.evidence_proofs%rowtype;
  v_distinct_count integer;
  v_owned_count integer;
  v_validated_count integer;
begin
  -- A2: MVP self-submission
  if p_candidate_id is null or p_actor_id is null or p_candidate_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'CANDIDATE_OWNERSHIP_REQUIRED';
  end if;

  if p_idempotency_key is null or p_request_digest is null or p_request_digest !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'INVALID_PROOF_IDEMPOTENCY_INPUT';
  end if;

  if p_evidence_ids is null or cardinality(p_evidence_ids) < 1 or cardinality(p_evidence_ids) > 1000 then
    raise exception using errcode = '22023', message = 'INVALID_EVIDENCE_IDS_LENGTH';
  end if;

  select count(distinct item) into v_distinct_count from unnest(p_evidence_ids) as item;
  if v_distinct_count <> cardinality(p_evidence_ids) then
    raise exception using errcode = '22023', message = 'DUPLICATE_EVIDENCE_IDS';
  end if;

  -- L1: Domain-namespaced advisory lock
  perform pg_advisory_xact_lock(hashtextextended('proof:' || p_candidate_id::text, 0));

  -- 1a. Primary idempotency lookup
  select * into v_existing
  from public.evidence_proofs p
  where p.candidate_id = p_candidate_id
    and p.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.request_digest is distinct from p_request_digest then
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

  -- 1b. Secondary alias idempotency lookup
  select * into v_alias
  from public.evidence_proof_idempotency_aliases a
  where a.candidate_id = p_candidate_id
    and a.idempotency_key = p_idempotency_key;

  if found then
    if v_alias.request_digest is distinct from p_request_digest then
      raise exception using errcode = '23505', message = 'IDEMPOTENCY_CONFLICT';
    end if;
    select * into v_existing
    from public.evidence_proofs p
    where p.id = v_alias.proof_id
      and p.candidate_id = p_candidate_id;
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

  -- 2a. Verify non-NULL evidence ownership (42501 -> 404 AD-05)
  select count(*) into v_owned_count
  from public.evidence_events e
  where e.id = any(p_evidence_ids)
    and e.candidate_id is not null
    and e.candidate_id = p_candidate_id;

  if v_owned_count <> cardinality(p_evidence_ids) then
    raise exception using errcode = '42501', message = 'EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED';
  end if;

  -- 2b. Verify AD-01 validation binding cleanly (22023 -> 422)
  select count(*) into v_validated_count
  from public.evidence_events e
  join public.evidence_validation_results v on v.id = e.validation_id
  where e.id = any(p_evidence_ids)
    and e.candidate_id = p_candidate_id
    and v.candidate_id = p_candidate_id
    and v.source_operation = 'ingest'
    and v.status = 'validated'
    and v.resolved_evidence_id = e.id
    and v.payload_digest is not null
    and v.payload_digest = e.payload_digest;

  if v_validated_count <> cardinality(p_evidence_ids) then
    raise exception using errcode = '22023', message = 'EVIDENCE_NOT_VALIDATED';
  end if;

  -- 3. Verify signing key active status & validity window (55000 -> 503 SIGNING_UNAVAILABLE)
  if not exists (
    select 1
    from public.crypto_signing_keys k
    where k.key_id = p_key_id
      and k.status = 'active'
      and k.not_before <= now()
      and (k.not_after is null or k.not_after >= now())
  ) then
    raise exception using errcode = '55000', message = 'SIGNING_KEY_NOT_ACTIVE';
  end if;

  -- 4. Optional active-digest reuse + append-only alias persistence
  if p_reuse_active_by_digest then
    select * into v_existing
    from public.evidence_proofs p
    where p.candidate_id = p_candidate_id
      and p.key_id = p_key_id
      and p.request_digest = p_request_digest
      and p.status = 'active'
    limit 1;

    if found then
      insert into public.evidence_proof_idempotency_aliases (
        candidate_id, idempotency_key, request_digest, proof_id
      ) values (
        p_candidate_id, p_idempotency_key, p_request_digest, v_existing.id
      );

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
  elsif exists (
    select 1
    from public.evidence_proofs p
    where p.candidate_id = p_candidate_id
      and p.key_id = p_key_id
      and p.request_digest = p_request_digest
      and p.status = 'active'
  ) then
    raise exception using errcode = '23505', message = 'ACTIVE_PROOF_ALREADY_EXISTS';
  end if;

  -- 5. Atomic proof + ordered items insert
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
) from public, anon, authenticated, service_role;
grant execute on function public.create_evidence_proof_atomic(
  uuid, uuid, integer, text, text, text, text, integer, uuid[],
  text, text, text, text, uuid, text, boolean
) to service_role;

commit;
