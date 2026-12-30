begin;

-- 1. F07 Part A — Reconciled AD-02 Validation Results Table (A2 + I1)
create table if not exists public.evidence_validation_results (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references auth.users(id) on delete restrict,
  actor_id uuid not null references auth.users(id) on delete restrict,
  source_operation text not null default 'validate'
    check (source_operation in ('validate', 'ingest')),
  submitted_event_id text
    check (
      submitted_event_id is null
      or (char_length(submitted_event_id) between 1 and 256 and submitted_event_id = btrim(submitted_event_id))
    ),
  resolved_evidence_id uuid references public.evidence_events(id) on delete restrict,
  evidence_reference text
    check (
      evidence_reference is null
      or (char_length(evidence_reference) between 1 and 2048 and evidence_reference = btrim(evidence_reference))
    ),
  schema_version integer not null check (schema_version = 1),
  validator_version text not null check (char_length(validator_version) between 1 and 100),
  status text not null check (status in ('validated', 'needs_review')),
  issues jsonb not null default '[]'::jsonb
    check (jsonb_typeof(issues) = 'array'),
  payload_digest text
    check (payload_digest is null or payload_digest ~ '^[0-9a-f]{64}$'),
  request_digest text not null check (request_digest ~ '^[0-9a-f]{64}$'),
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  constraint evidence_validation_status_issues_parity_check check (
    (status = 'validated' and jsonb_array_length(issues) = 0 and payload_digest is not null and payload_digest ~ '^[0-9a-f]{64}$')
    or (status = 'needs_review' and jsonb_array_length(issues) > 0)
  )
);

-- I1: Validation idempotency only ('ingest' rows store idempotency_key/request_digest as provenance without duplicate unique index)
create unique index if not exists evidence_validation_candidate_validate_idempotency_uidx
  on public.evidence_validation_results (candidate_id, idempotency_key)
  where source_operation = 'validate';
create index if not exists evidence_validation_candidate_created_idx
  on public.evidence_validation_results (candidate_id, created_at desc, id desc);
create index if not exists evidence_validation_resolved_evidence_idx
  on public.evidence_validation_results (resolved_evidence_id)
  where resolved_evidence_id is not null;
create index if not exists evidence_validation_status_created_idx
  on public.evidence_validation_results (status, created_at desc);

-- F02 + F05 + Default-Deny RLS (authenticated SELECT granted in Migration 4 with F01 policies)
alter table public.evidence_validation_results enable row level security;
alter table public.evidence_validation_results no force row level security;
revoke all on table public.evidence_validation_results from public, anon, authenticated, service_role;
grant select on table public.evidence_validation_results to service_role;

drop trigger if exists evidence_validation_immutable_trigger on public.evidence_validation_results;
create trigger evidence_validation_immutable_trigger
  before update or delete on public.evidence_validation_results
  for each row
  execute function public.prevent_immutable_row_mutation();

-- 2. F04 Part B — Deferred AD-01 validation_id Link & Commit Verification Trigger on evidence_events
alter table public.evidence_events
  add column if not exists validation_id uuid;

alter table public.evidence_events
  drop constraint if exists evidence_events_validation_id_fkey,
  add constraint evidence_events_validation_id_fkey
    foreign key (validation_id) references public.evidence_validation_results(id)
    on delete restrict
    deferrable initially deferred;

alter table public.evidence_events
  drop constraint if exists evidence_events_validated_ingest_check,
  add constraint evidence_events_validated_ingest_check
    check (
      candidate_id is null
      or (validation_id is not null and actor_id is not null and payload_digest is not null and payload_digest ~ '^[0-9a-f]{64}$')
    );

create or replace function public.verify_evidence_ingest_validation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_val public.evidence_validation_results%rowtype;
begin
  if new.candidate_id is null or new.actor_id is null or new.validation_id is null or new.payload_digest is null then
    raise exception using errcode = '42501', message = 'CANDIDATE_OWNERSHIP_REQUIRED';
  end if;

  select * into v_val
  from public.evidence_validation_results v
  where v.id = new.validation_id;

  if not found
     or v_val.source_operation is distinct from 'ingest'
     or v_val.candidate_id is distinct from new.candidate_id
     or v_val.actor_id is distinct from new.actor_id
     or v_val.status is distinct from 'validated'
     or v_val.resolved_evidence_id is null
     or v_val.resolved_evidence_id is distinct from new.id
     or v_val.payload_digest is null
     or v_val.payload_digest is distinct from new.payload_digest then
    raise exception using errcode = '42501', message = 'EVIDENCE_VALIDATION_BINDING_FAILED';
  end if;

  return new;
end;
$$;

revoke all on function public.verify_evidence_ingest_validation() from public, anon, authenticated, service_role;

drop trigger if exists evidence_events_verify_validation_trigger on public.evidence_events;
create constraint trigger evidence_events_verify_validation_trigger
  after insert on public.evidence_events
  deferrable initially deferred
  for each row
  execute function public.verify_evidence_ingest_validation();

-- 3. F07 RPC 1 — Atomic Validation RPC (A2 + I1 + L1)
create or replace function public.create_evidence_validation_atomic(
  p_candidate_id uuid,
  p_actor_id uuid,
  p_submitted_event_id text,
  p_resolved_evidence_id uuid,
  p_evidence_reference text,
  p_schema_version integer,
  p_validator_version text,
  p_status text,
  p_issues jsonb,
  p_payload_digest text,
  p_idempotency_key uuid,
  p_request_digest text
)
returns table (
  id uuid,
  candidate_id uuid,
  actor_id uuid,
  submitted_event_id text,
  resolved_evidence_id uuid,
  evidence_reference text,
  schema_version integer,
  validator_version text,
  status text,
  issues jsonb,
  payload_digest text,
  request_digest text,
  idempotency_key uuid,
  created_at timestamptz,
  idempotent_replay boolean
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_existing public.evidence_validation_results%rowtype;
  v_created public.evidence_validation_results%rowtype;
  v_resolved uuid;
  v_event_owner uuid;
  v_lookup_id uuid;
begin
  -- A2: MVP self-submission enforced in API handlers & SECURITY DEFINER RPC
  if p_candidate_id is null or p_actor_id is null or p_candidate_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'CANDIDATE_OWNERSHIP_REQUIRED';
  end if;

  if p_idempotency_key is null or p_request_digest is null or p_request_digest !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'INVALID_VALIDATION_IDEMPOTENCY_INPUT';
  end if;

  -- L1: Domain-namespaced advisory lock
  perform pg_advisory_xact_lock(hashtextextended('validate:' || p_candidate_id::text, 0));

  -- I1: Scoped to (candidate_id, idempotency_key) WHERE source_operation = 'validate'
  select * into v_existing
  from public.evidence_validation_results v
  where v.candidate_id = p_candidate_id
    and v.source_operation = 'validate'
    and v.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.request_digest is distinct from p_request_digest then
      raise exception using errcode = '23505', message = 'IDEMPOTENCY_CONFLICT';
    end if;
    return query select
      v_existing.id, v_existing.candidate_id, v_existing.actor_id,
      v_existing.submitted_event_id, v_existing.resolved_evidence_id,
      v_existing.evidence_reference, v_existing.schema_version,
      v_existing.validator_version, v_existing.status, v_existing.issues,
      v_existing.payload_digest, v_existing.request_digest,
      v_existing.idempotency_key, v_existing.created_at, true;
    return;
  end if;

  -- Enforce AD-01/AD-05 non-enumeration on existing UUID probes
  v_resolved := p_resolved_evidence_id;
  if v_resolved is null and p_submitted_event_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    v_lookup_id := p_submitted_event_id::uuid;
    select e.candidate_id into v_event_owner from public.evidence_events e where e.id = v_lookup_id;
    if found then
      if v_event_owner is null or v_event_owner <> p_candidate_id then
        raise exception using errcode = '42501', message = 'EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED';
      end if;
      v_resolved := v_lookup_id;
    end if;
  elsif v_resolved is not null then
    select e.candidate_id into v_event_owner from public.evidence_events e where e.id = v_resolved;
    if not found or v_event_owner is null or v_event_owner <> p_candidate_id then
      raise exception using errcode = '42501', message = 'EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED';
    end if;
  end if;

  insert into public.evidence_validation_results (
    candidate_id, actor_id, source_operation, submitted_event_id,
    resolved_evidence_id, evidence_reference, schema_version,
    validator_version, status, issues, payload_digest,
    request_digest, idempotency_key
  ) values (
    p_candidate_id, p_actor_id, 'validate', p_submitted_event_id,
    v_resolved, p_evidence_reference, p_schema_version,
    p_validator_version, p_status, p_issues, p_payload_digest,
    p_request_digest, p_idempotency_key
  )
  returning * into v_created;

  return query select
    v_created.id, v_created.candidate_id, v_created.actor_id,
    v_created.submitted_event_id, v_created.resolved_evidence_id,
    v_created.evidence_reference, v_created.schema_version,
    v_created.validator_version, v_created.status, v_created.issues,
    v_created.payload_digest, v_created.request_digest,
    v_created.idempotency_key, v_created.created_at, false;
end;
$$;

revoke all on function public.create_evidence_validation_atomic(
  uuid, uuid, text, uuid, text, integer, text, text, jsonb, text, uuid, text
) from public, anon, authenticated, service_role;
grant execute on function public.create_evidence_validation_atomic(
  uuid, uuid, text, uuid, text, integer, text, text, jsonb, text, uuid, text
) to service_role;

-- 4. F07 RPC 2 — Atomic Evidence Ingestion RPC (A2 + I1 + L1 + AD-01)
create or replace function public.ingest_validated_evidence_atomic(
  p_candidate_id uuid,
  p_actor_id uuid,
  p_event_id uuid,
  p_persona text,
  p_event_type text,
  p_title text,
  p_description text,
  p_timestamp timestamptz,
  p_duration_minutes integer,
  p_source text,
  p_evidence_reference text,
  p_validator_version text,
  p_payload_digest text,
  p_idempotency_key uuid,
  p_request_digest text,
  p_preflight_validation_id uuid default null
)
returns table (
  id uuid,
  persona text,
  event_type text,
  title text,
  description text,
  "timestamp" timestamptz,
  duration_minutes integer,
  source text,
  evidence_reference text,
  candidate_id uuid,
  actor_id uuid,
  payload_digest text,
  validation_id uuid,
  inserted_at timestamptz,
  idempotent_replay boolean
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_existing public.evidence_events%rowtype;
  v_created public.evidence_events%rowtype;
  v_event_id uuid;
  v_existing_owner uuid;
  v_validation_id uuid;
  v_preflight public.evidence_validation_results%rowtype;
begin
  -- A2: MVP self-submission
  if p_candidate_id is null or p_actor_id is null or p_candidate_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'CANDIDATE_OWNERSHIP_REQUIRED';
  end if;

  if p_idempotency_key is null
     or p_payload_digest is null
     or p_payload_digest !~ '^[0-9a-f]{64}$'
     or p_request_digest is null
     or p_request_digest !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'INVALID_INGESTION_BINDING';
  end if;

  -- L1: Domain-namespaced advisory lock
  perform pg_advisory_xact_lock(hashtextextended('ingest:' || p_candidate_id::text, 0));

  -- I1: evidence_events is the sole uniqueness enforcer for 'ingest' idempotency
  select * into v_existing
  from public.evidence_events e
  where e.candidate_id = p_candidate_id
    and e.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.request_digest is distinct from p_request_digest then
      raise exception using errcode = '23505', message = 'IDEMPOTENCY_CONFLICT';
    end if;
    return query select
      v_existing.id, v_existing.persona, v_existing.event_type,
      v_existing.title, v_existing.description, v_existing."timestamp",
      v_existing.duration_minutes, v_existing.source, v_existing.evidence_reference,
      v_existing.candidate_id, v_existing.actor_id, v_existing.payload_digest,
      v_existing.validation_id, v_existing.inserted_at, true;
    return;
  end if;

  v_event_id := coalesce(p_event_id, gen_random_uuid());

  if p_preflight_validation_id is not null then
    select * into v_preflight
    from public.evidence_validation_results v
    where v.id = p_preflight_validation_id
      and v.candidate_id = p_candidate_id;

    if not found then
      raise exception using errcode = '42501', message = 'PREFLIGHT_VALIDATION_NOT_FOUND';
    end if;
    if v_preflight.source_operation is distinct from 'validate'
       or v_preflight.status is distinct from 'validated'
       or v_preflight.payload_digest is distinct from p_payload_digest
       or lower(coalesce(v_preflight.submitted_event_id, '')) is distinct from v_event_id::text then
      raise exception using errcode = '22023', message = 'PREFLIGHT_VALIDATION_MISMATCH';
    end if;
  end if;

  select e.candidate_id into v_existing_owner from public.evidence_events e where e.id = v_event_id;
  if found then
    if v_existing_owner is null or v_existing_owner <> p_candidate_id then
      raise exception using errcode = '42501', message = 'EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED';
    end if;
    raise exception using errcode = '23505', message = 'EVENT_ID_CONFLICT';
  end if;

  v_validation_id := gen_random_uuid();

  insert into public.evidence_events (
    id, persona, event_type, title, description, "timestamp",
    duration_minutes, source, evidence_reference,
    candidate_id, actor_id, payload_digest, validation_id,
    idempotency_key, request_digest
  ) values (
    v_event_id, p_persona, p_event_type, p_title, p_description, p_timestamp,
    p_duration_minutes, p_source, p_evidence_reference,
    p_candidate_id, p_actor_id, p_payload_digest, v_validation_id,
    p_idempotency_key, p_request_digest
  )
  returning * into v_created;

  insert into public.evidence_validation_results (
    id, candidate_id, actor_id, source_operation,
    submitted_event_id, resolved_evidence_id, evidence_reference,
    schema_version, validator_version, status, issues,
    payload_digest, request_digest, idempotency_key
  ) values (
    v_validation_id, p_candidate_id, p_actor_id, 'ingest',
    v_event_id::text, v_event_id, p_evidence_reference,
    1, p_validator_version, 'validated', '[]'::jsonb,
    p_payload_digest, p_request_digest, p_idempotency_key
  );

  return query select
    v_created.id, v_created.persona, v_created.event_type,
    v_created.title, v_created.description, v_created."timestamp",
    v_created.duration_minutes, v_created.source, v_created.evidence_reference,
    v_created.candidate_id, v_created.actor_id, v_created.payload_digest,
    v_created.validation_id, v_created.inserted_at, false;
end;
$$;

revoke all on function public.ingest_validated_evidence_atomic(
  uuid, uuid, uuid, text, text, text, text, timestamptz, integer, text, text, text, text, uuid, text, uuid
) from public, anon, authenticated, service_role;
grant execute on function public.ingest_validated_evidence_atomic(
  uuid, uuid, uuid, text, text, text, text, timestamptz, integer, text, text, text, text, uuid, text, uuid
) to service_role;

commit;
