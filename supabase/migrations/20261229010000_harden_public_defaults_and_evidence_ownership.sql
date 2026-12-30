begin;

-- Abort if unexpected legacy rows exist without approved reconciliation (AD-06 / LV-07)
do $$
declare
  v_row_count bigint;
begin
  select count(*) into v_row_count from public.evidence_events;
  if v_row_count > 0 then
    raise exception 'PRECONDITION_FAILED: public.evidence_events contains % rows; reconciliation required', v_row_count;
  end if;
end $$;

-- 1. F02 Default-ACL & Schema Hardening (future objects only; existing objects handled explicitly below)
alter default privileges for role postgres in schema public
  revoke all on tables from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on functions from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from public, anon, authenticated, service_role;

do $$
begin
  execute 'alter default privileges for role supabase_admin in schema public revoke all on tables from public, anon, authenticated, service_role';
  execute 'alter default privileges for role supabase_admin in schema public revoke all on functions from public, anon, authenticated, service_role';
  execute 'alter default privileges for role supabase_admin in schema public revoke all on sequences from public, anon, authenticated, service_role';
exception
  when insufficient_privilege then
    raise notice 'supabase_admin pg_default_acl requires platform owner; per-object REVOKE ALL remains mandatory in every migration';
end $$;

do $$
begin
  execute 'revoke usage on schema public from public, anon';
  execute 'grant usage on schema public to authenticated, service_role';
exception
  when insufficient_privilege then
    raise notice 'schema public ACL managed by pg_database_owner; object-level REVOKE ALL + RLS remain mandatory';
end $$;

-- 2. F02 Existing-Object Revocation on public.evidence_events (zero TRUNCATE/DELETE/UPDATE on service_role; writes via Migration 2 RPC)
revoke all on table public.evidence_events from public, anon, authenticated, service_role;
grant select on table public.evidence_events to service_role;

-- 3. F04 Part A — Six Ownership, Attribution, Timestamp, Digest & Idempotency Columns (A2 + I1)
alter table public.evidence_events
  add column if not exists candidate_id uuid,
  add column if not exists actor_id uuid,
  add column if not exists inserted_at timestamptz not null default now(),
  add column if not exists payload_digest text,
  add column if not exists idempotency_key uuid,
  add column if not exists request_digest text;

alter table public.evidence_events
  drop constraint if exists evidence_events_candidate_id_fkey,
  add constraint evidence_events_candidate_id_fkey
    foreign key (candidate_id) references auth.users(id) on delete restrict,
  drop constraint if exists evidence_events_actor_id_fkey,
  add constraint evidence_events_actor_id_fkey
    foreign key (actor_id) references auth.users(id) on delete restrict,
  drop constraint if exists evidence_events_ownership_parity_check,
  add constraint evidence_events_ownership_parity_check
    check (
      (candidate_id is null and actor_id is null)
      or (candidate_id is not null and actor_id is not null)
    ),
  drop constraint if exists evidence_events_unowned_transitional_check,
  add constraint evidence_events_unowned_transitional_check
    check (
      candidate_id is not null
      or (
        actor_id is null
        and payload_digest is null
        and idempotency_key is null
        and request_digest is null
      )
    ),
  drop constraint if exists evidence_events_payload_digest_check,
  add constraint evidence_events_payload_digest_check
    check (payload_digest is null or payload_digest ~ '^[0-9a-f]{64}$'),
  drop constraint if exists evidence_events_request_digest_check,
  add constraint evidence_events_request_digest_check
    check (request_digest is null or request_digest ~ '^[0-9a-f]{64}$'),
  drop constraint if exists evidence_events_idempotency_digest_parity_check,
  add constraint evidence_events_idempotency_digest_parity_check
    check (
      (idempotency_key is null and request_digest is null)
      or (idempotency_key is not null and request_digest is not null)
    );

create index if not exists evidence_events_candidate_timestamp_id_idx
  on public.evidence_events (candidate_id, timestamp desc, id desc);
create index if not exists evidence_events_actor_id_idx
  on public.evidence_events (actor_id)
  where actor_id is not null;
-- I1: public.evidence_events is the sole uniqueness enforcer for 'ingest' idempotency
create unique index if not exists evidence_events_candidate_idempotency_uidx
  on public.evidence_events (candidate_id, idempotency_key)
  where candidate_id is not null and idempotency_key is not null;

-- 4. Default-deny RLS posture until Migration 4 (F01) installs authoritative policies & authenticated SELECT grant
alter table public.evidence_events enable row level security;
alter table public.evidence_events no force row level security;

-- 5. F05 Shared Append-Only Immutability Trigger Function & evidence_events Trigger
create or replace function public.prevent_immutable_row_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception using
    errcode = '42501',
    message = format('IMMUTABLE_RECORD: %I.%I does not permit %s', tg_table_schema, tg_table_name, tg_op);
end;
$$;

revoke all on function public.prevent_immutable_row_mutation() from public, anon, authenticated, service_role;

drop trigger if exists evidence_events_immutable_trigger on public.evidence_events;
create trigger evidence_events_immutable_trigger
  before update or delete on public.evidence_events
  for each row
  execute function public.prevent_immutable_row_mutation();

commit;
