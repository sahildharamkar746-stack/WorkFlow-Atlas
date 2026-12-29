# AVRL Cycle 002 — Dependency-Ordered Staging Migration Design

**Cycle:** `Cycle 002`  
**Status:** **`DESIGN ONLY — NO MIGRATIONS EXECUTED OR PLACED IN supabase/migrations/`**  
**Authority:** Member 1 (Technical Lead & Final Acceptance Authority)  
**Contract Baseline:** [`docs/member-1-final-architecture-decisions.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-final-architecture-decisions.md) (`AD-01`–`AD-07`)  
**Target Execution Sequence:** `Staging` ([`staging-environment-plan.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-environment-plan.md)) FIRST -> Full Independent Verification -> Authorized Target Cutover

---

## 1. Dependency DAG & Ordering Correction

Because finalized `AD-01` requires `create_evidence_proof_atomic` to verify validation status and `payload_digest` parity against `public.evidence_validation_results`, the dependency order forms an acyclic graph:

1. **Baseline (`20261227181308_create_evidence_events.sql`, already applied on `avpyrhawufdxgzbnqfhd`):** Creates base `public.evidence_events` (applied first on staging for exact parity).
2. **Migration 1 (`20261229010000_harden_public_defaults_and_evidence_ownership.sql`):** Revokes excessive `PUBLIC`/`anon`/`authenticated` grants and `pg_default_acl`, adds ownership/digest columns on `evidence_events`, enables RLS (`SELECT` own), and enforces `evidence_events` append-only immutability.
3. **Migration 2 (`20261229020000_create_validation_and_ingest_atomic.sql`):** Creates `public.evidence_validation_results` (immutability + RLS + grants), adds `evidence_events.validation_id` deferred FK + ingest integrity `CHECK`, and deploys `public.create_evidence_validation_atomic` + `public.ingest_validated_evidence_atomic` (`AD-01`, `AD-02`, `AD-03`).
4. **Migration 3 (`20261229030000_create_crypto_proof_disclosure_audit_and_rpc.sql`):** Creates `crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_proof_idempotency_aliases`, `evidence_disclosures` (with invariants & `guard_evidence_disclosure_mutation()` trigger), `proof_audit_events` (with immutability trigger & anti-enumeration RLS), `evidence_events_select_disclosed` RLS policy, and hardened `create_evidence_proof_atomic` (`AD-01`, `AD-03`, `AD-05`, `LV-09`).

*(All MVP Storage/file tables `evidence_files` / `file_removal_jobs` and CDC slots remain deferred under finalized `AD-06`.)*

---

## 2. Migration 1 — Default ACL Hardening, Evidence Ownership, RLS & Immutability

*Proposed filename upon Wave 1 authorization:* `supabase/migrations/20261229010000_harden_public_defaults_and_evidence_ownership.sql`

### 2.1 Preconditions
1. Pre-migration write barrier active and read-only check confirms `SELECT count(*) = 0 FROM public.evidence_events` and `pg_replication_slots` is empty (`AD-06` conditional CDC waiver; halt immediately if `count(*) > 0` without approved legacy reconciliation).
2. Existing migration `20261227181308` verified in `supabase_migrations.schema_migrations`.

### 2.2 SQL Design
```sql
begin;

-- Abort if unexpected legacy rows exist without explicit reconciliation approval (AD-06 / LV-07)
do $$
declare
  v_row_count bigint;
begin
  select count(*) into v_row_count from public.evidence_events;
  if v_row_count > 0 then
    raise exception 'PRECONDITION_FAILED: public.evidence_events contains % rows; backfill reconciliation required before DDL cutover', v_row_count;
  end if;
end $$;

-- 1. Harden default ACLs in public so newly created objects never auto-expose to anon/authenticated
alter default privileges for role postgres in schema public
  revoke all on tables from public, anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on functions from public, anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from public, anon, authenticated;

do $$
begin
  execute 'alter default privileges for role supabase_admin in schema public revoke all on tables from public, anon, authenticated';
  execute 'alter default privileges for role supabase_admin in schema public revoke all on functions from public, anon, authenticated';
  execute 'alter default privileges for role supabase_admin in schema public revoke all on sequences from public, anon, authenticated';
exception
  when insufficient_privilege then
    raise notice 'supabase_admin default ACL requires platform owner; explicit per-object REVOKE remains mandatory';
end $$;

-- Restrict public schema usage from PUBLIC & anon if role permits (authenticated/service_role retain USAGE)
do $$
begin
  execute 'revoke usage on schema public from public, anon';
  execute 'grant usage on schema public to authenticated, service_role';
exception
  when insufficient_privilege then
    raise notice 'schema public ACL managed by pg_database_owner; object-level REVOKE ALL enforced';
end $$;

-- 2. Revoke ALL direct privileges (including TRUNCATE/UPDATE/DELETE from service_role) before granting minimal SELECT/INSERT
revoke all on table public.evidence_events from public, anon, authenticated, service_role;

alter table public.evidence_events
  add column if not exists candidate_id uuid references auth.users(id) on delete restrict,
  add column if not exists actor_id uuid references auth.users(id) on delete restrict,
  add column if not exists payload_digest text,
  add column if not exists idempotency_key uuid,
  add column if not exists request_digest text,
  add column if not exists inserted_at timestamptz not null default now();

alter table public.evidence_events
  drop constraint if exists evidence_events_ownership_parity_check,
  add constraint evidence_events_ownership_parity_check
    check (
      (candidate_id is null and actor_id is null)
      or (candidate_id is not null and actor_id is not null and actor_id = candidate_id)
    ),
  drop constraint if exists evidence_events_payload_digest_check,
  add constraint evidence_events_payload_digest_check
    check (payload_digest is null or payload_digest ~ '^[0-9a-f]{64}$'),
  drop constraint if exists evidence_events_request_digest_check,
  add constraint evidence_events_request_digest_check
    check (request_digest is null or request_digest ~ '^[0-9a-f]{64}$');

create index if not exists evidence_events_candidate_timestamp_id_idx
  on public.evidence_events (candidate_id, timestamp desc, id desc);

create unique index if not exists evidence_events_candidate_idempotency_uidx
  on public.evidence_events (candidate_id, idempotency_key)
  where candidate_id is not null and idempotency_key is not null;

-- 3. Enable RLS: authenticated candidates SELECT own non-NULL rows only; direct INSERT/UPDATE/DELETE revoked (writes via RPC in Migration 2)
alter table public.evidence_events enable row level security;
grant select on table public.evidence_events to authenticated;
grant select, insert on table public.evidence_events to service_role;

drop policy if exists evidence_events_select_own on public.evidence_events;
create policy evidence_events_select_own
  on public.evidence_events
  for select
  to authenticated
  using (
    candidate_id is not null
    and candidate_id = (select auth.uid())
    and actor_id = (select auth.uid())
  );

-- 4. Shared append-only immutability trigger function (enforced even for service_role)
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

revoke all on function public.prevent_immutable_row_mutation() from public, anon, authenticated;

drop trigger if exists evidence_events_immutable_trigger on public.evidence_events;
create trigger evidence_events_immutable_trigger
  before update or delete on public.evidence_events
  for each row
  execute function public.prevent_immutable_row_mutation();

commit;
```

### 2.3 Security Reasoning
- Immediately eliminates live critical security findings `AVRL-F01` (`0013_rls_disabled_in_public`), `AVRL-F02` (excess `anon`/`authenticated` `ALL` grants & `postgres` `pg_default_acl`), and `AVRL-F04`/`AVRL-F05` (`candidate_id`/`actor_id`, `ON DELETE RESTRICT`, `BEFORE UPDATE OR DELETE` trigger).
- Revoking `INSERT` from `authenticated` ensures PostgREST JWT holders cannot bypass `AD-01` validation-before-ingestion.
- `candidate_id IS NOT NULL AND candidate_id = (select auth.uid())` excludes legacy `NULL` rows under every read policy.

### 2.4 Existing-Data Implications
- Live `public.evidence_events` currently holds `0` rows (`LV-07`), guarded at runtime by the leading `v_row_count > 0` abort check. Legacy nullable constraint structure (`evidence_events_ownership_parity_check`) safely keeps any hypothetical test/reconciliation `NULL` fixture isolated until explicitly hardened.

### 2.5 Rollback Plan
- Reversible **only** on staging / pre-data environments where `evidence_events` has no retained records:
  - Drop trigger `evidence_events_immutable_trigger`, function `prevent_immutable_row_mutation()`, policy `evidence_events_select_own`, indexes `evidence_events_candidate_idempotency_uidx` & `evidence_events_candidate_timestamp_id_idx`, constraints/columns `inserted_at`, `request_digest`, `idempotency_key`, `payload_digest`, `actor_id`, `candidate_id`, and `DISABLE ROW LEVEL SECURITY`.
  - **Security restriction:** Never roll back RLS or `REVOKE ALL` on a reachable project without first taking public PostgREST/`anon` endpoints offline.

### 2.6 Verification Queries
1. `SELECT relrowsecurity, relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='evidence_events';` -> expect `relrowsecurity = true`.
2. `SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema='public' AND table_name='evidence_events';` -> expect zero `anon` rows; `authenticated` = `SELECT` only.
3. `SELECT tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relname='evidence_events' AND NOT tgisinternal;` -> expect `evidence_events_immutable_trigger`.
4. `get_advisors(type: "security")` -> expect `0` lints.

### 2.7 Acceptance Tests
- `anon` `SELECT` / `INSERT` / `DELETE` / `TRUNCATE` on `public.evidence_events` fails (`42501`).
- `CANDIDATE_A` `SELECT` returns `0` rows for `CANDIDATE_B` and `0` rows for synthetic `candidate_id = NULL` fixture.
- Direct `POST /rest/v1/evidence_events` as `CANDIDATE_A` fails (`42501`).
- `UPDATE`/`DELETE` via `service_role` raises SQLSTATE `42501`.

---

## 3. Migration 2 — Validation Persistence, Deferred Ingestion Link & Atomic Ingest/Validate RPCs

*Proposed filename upon Wave 1 authorization:* `supabase/migrations/20261229020000_create_validation_and_ingest_atomic.sql`

### 3.1 Preconditions
1. Migration 1 applied (`public.evidence_events` has `candidate_id`, `actor_id`, `payload_digest`, `prevent_immutable_row_mutation()`).

### 3.2 SQL Design
```sql
begin;

-- 1. Reconciled AD-02 validation persistence table (replaces Member 2 draft SQL)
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
  constraint evidence_validation_ownership_parity_check check (candidate_id = actor_id),
  constraint evidence_validation_status_issues_parity_check check (
    (status = 'validated' and jsonb_array_length(issues) = 0 and payload_digest is not null and payload_digest ~ '^[0-9a-f]{64}$')
    or (status = 'needs_review' and jsonb_array_length(issues) > 0)
  ),
  constraint evidence_validation_actor_op_idempotency_unique unique (actor_id, source_operation, idempotency_key)
);

create index if not exists evidence_validation_candidate_created_idx
  on public.evidence_validation_results (candidate_id, created_at desc, id desc);
create index if not exists evidence_validation_resolved_evidence_idx
  on public.evidence_validation_results (resolved_evidence_id)
  where resolved_evidence_id is not null;
create index if not exists evidence_validation_status_created_idx
  on public.evidence_validation_results (status, created_at desc);

alter table public.evidence_validation_results enable row level security;
revoke all on table public.evidence_validation_results from public, anon, authenticated;
grant select on table public.evidence_validation_results to authenticated;
grant select, insert on table public.evidence_validation_results to service_role;

drop policy if exists evidence_validation_select_own on public.evidence_validation_results;
create policy evidence_validation_select_own
  on public.evidence_validation_results
  for select
  to authenticated
  using (
    candidate_id = (select auth.uid())
    and actor_id = (select auth.uid())
  );

drop trigger if exists evidence_validation_immutable_trigger on public.evidence_validation_results;
create trigger evidence_validation_immutable_trigger
  before update or delete on public.evidence_validation_results
  for each row
  execute function public.prevent_immutable_row_mutation();

-- 2. Bind public.evidence_events to validation_id via DEFERRABLE INITIALLY DEFERRED FK (AD-01 zero-update immutability)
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
      or (validation_id is not null and payload_digest is not null and payload_digest ~ '^[0-9a-f]{64}$')
    );

-- Enforce that any evidence_events insert always corresponds to a matching 'validated' ingest validation receipt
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

revoke all on function public.verify_evidence_ingest_validation() from public, anon, authenticated;

drop trigger if exists evidence_events_verify_validation_trigger on public.evidence_events;
create constraint trigger evidence_events_verify_validation_trigger
  after insert on public.evidence_events
  deferrable initially deferred
  for each row
  execute function public.verify_evidence_ingest_validation();

-- 3. Atomic RPC for standalone pre-flight validation (AD-02, AD-03)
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
  if p_candidate_id is null or p_actor_id is null or p_candidate_id <> p_actor_id then
    raise exception using errcode = '42501', message = 'CANDIDATE_OWNERSHIP_REQUIRED';
  end if;

  if p_idempotency_key is null or p_request_digest is null or p_request_digest !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'INVALID_VALIDATION_IDEMPOTENCY_INPUT';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_actor_id::text, 0));

  select * into v_existing
  from public.evidence_validation_results v
  where v.actor_id = p_actor_id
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

  -- Enforce AD-01/AD-05 on existing UUID references (including foreign revalidation probes)
  v_resolved := p_resolved_evidence_id;
  if v_resolved is null and p_submitted_event_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    v_lookup_id := p_submitted_event_id::uuid;
    select e.candidate_id into v_event_owner
    from public.evidence_events e
    where e.id = v_lookup_id;
    if found then
      if v_event_owner is null or v_event_owner <> p_candidate_id then
        raise exception using errcode = '42501', message = 'EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED';
      end if;
      v_resolved := v_lookup_id;
    end if;
  elsif v_resolved is not null then
    select e.candidate_id into v_event_owner
    from public.evidence_events e
    where e.id = v_resolved;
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
) from public, anon, authenticated;
grant execute on function public.create_evidence_validation_atomic(
  uuid, uuid, text, uuid, text, integer, text, text, jsonb, text, uuid, text
) to service_role;

-- 4. Atomic RPC for AD-01 validated evidence ingestion (mutual FK + immutable receipt in 1 txn)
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

  perform pg_advisory_xact_lock(hashtextextended(p_candidate_id::text, 0));

  -- Check idempotency key reuse on evidence_events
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

  -- If two-step preflight validation ID provided, verify validate-op, ownership, status, submitted_event_id, and payload_digest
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
       or v_preflight.submitted_event_id is distinct from v_event_id::text then
      raise exception using errcode = '22023', message = 'PREFLIGHT_VALIDATION_MISMATCH';
    end if;
  end if;

  select e.candidate_id into v_existing_owner
  from public.evidence_events e
  where e.id = v_event_id;

  if found then
    -- Same-candidate UUID conflict -> 409 CONFLICT; foreign/NULL UUID -> 42501 -> 404 NOT_FOUND (AD-05 non-enumeration)
    if v_existing_owner is null or v_existing_owner <> p_candidate_id then
      raise exception using errcode = '42501', message = 'EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED';
    end if;
    raise exception using errcode = '23505', message = 'EVENT_ID_CONFLICT';
  end if;

  v_validation_id := gen_random_uuid();

  -- Defer FK & constraint trigger inside transaction so both immutable records commit atomically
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
) from public, anon, authenticated;
grant execute on function public.ingest_validated_evidence_atomic(
  uuid, uuid, uuid, text, text, text, text, timestamptz, integer, text, text, text, text, uuid, text, uuid
) to service_role;

commit;
```

### 3.3 Security Reasoning
- Solves the `AD-01`/`AD-02` FK-vs-immutability paradox cleanly without carving update exceptions into `evidence_validation_immutable_trigger`: `evidence_validation_results` stays 100% immutable while `DEFERRABLE INITIALLY DEFERRED` FK + constraint trigger verify exact 1:1 `payload_digest` and `candidate_id` parity at transaction commit.
- `create_evidence_validation_atomic` and `ingest_validated_evidence_atomic` both use `SECURITY DEFINER`, `SET search_path = pg_catalog, public`, `pg_advisory_xact_lock`, and `service_role`-only execution.

### 3.4 Existing-Data Implications
- None (`0` existing rows in `evidence_events`; constraint trigger enforces invariant on all new inserts; `evidence_events_validated_ingest_check` preserves `candidate_id IS NULL` safety).

### 3.5 Rollback Plan
- Reversible on staging / pre-retained test data: drop RPCs `ingest_validated_evidence_atomic` and `create_evidence_validation_atomic`, drop trigger `evidence_events_verify_validation_trigger`, function `verify_evidence_ingest_validation()`, constraints & column `validation_id` on `evidence_events`, and `drop table public.evidence_validation_results`. If validation/event audit history exists in target env, retention approval is required first.

### 3.6 Verification Queries
1. Confirm `evidence_validation_results` columns (`submitted_event_id`, `resolved_evidence_id`, `candidate_id`, `actor_id`, `issues`, `payload_digest`, `request_digest`), `relrowsecurity = true`, zero `anon` privileges, `authenticated` = `SELECT` only.
2. Confirm `evidence_events_verify_validation_trigger` and `evidence_validation_immutable_trigger` active (`tgenabled = 'O'`).
3. Confirm both functions have `prosecdef = true`, `proconfig = {'search_path=pg_catalog, public'}`, and `EXECUTE` limited to `service_role`.

### 3.7 Acceptance Tests
- Direct `INSERT INTO public.evidence_events` without matching `evidence_validation_results` receipt fails (`42501 EVIDENCE_VALIDATION_BINDING_FAILED`).
- Pre-flight validation tamper test rejects tampered `payload_digest` (`PREFLIGHT_VALIDATION_MISMATCH`).
- Concurrent identical `POST /api/v1/evidence/validate` calls create `1` row and return `idempotentReplay: true`; different body or uploaded bytes SHA-256 on same `Idempotency-Key` raise `23505` (`409`).
- `UPDATE` / `DELETE` on `evidence_validation_results` raises `42501` even as `service_role`.

---

## 4. Migration 3 — Key Registry, Proofs, Alias Idempotency, Disclosures, Audit & Hardened Proof RPC

*Proposed filename upon Wave 1 authorization:* `supabase/migrations/20261229030000_create_crypto_proof_disclosure_audit_and_rpc.sql`

### 4.1 Preconditions
1. Migrations 1 and 2 applied (`evidence_events` has `candidate_id`, `payload_digest`, `validation_id`; `evidence_validation_results` and `prevent_immutable_row_mutation()` exist).

### 4.2 SQL Design
```sql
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
revoke all on table public.crypto_signing_keys from public, anon, authenticated;
grant select on table public.crypto_signing_keys to authenticated;
grant select, insert, update on table public.crypto_signing_keys to service_role;

drop policy if exists crypto_signing_keys_read_authenticated on public.crypto_signing_keys;
create policy crypto_signing_keys_read_authenticated
  on public.crypto_signing_keys for select to authenticated
  using (true);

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
revoke all on table public.evidence_disclosures from public, anon, authenticated;
grant select on table public.evidence_disclosures to authenticated;
grant select, insert, update on table public.evidence_disclosures to service_role;

drop policy if exists evidence_disclosures_select_party on public.evidence_disclosures;
create policy evidence_disclosures_select_party
  on public.evidence_disclosures for select to authenticated
  using (candidate_id = (select auth.uid()) or grantee_id = (select auth.uid()));

-- Allow active -> revoked only on evidence_disclosures; reject DELETE and arbitrary field edits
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

revoke all on function public.guard_evidence_disclosure_mutation() from public, anon, authenticated;

drop trigger if exists evidence_disclosures_mutation_guard on public.evidence_disclosures;
create trigger evidence_disclosures_mutation_guard
  before insert or update or delete on public.evidence_disclosures
  for each row
  execute function public.guard_evidence_disclosure_mutation();

-- Disclosed employer SELECT policy on public.evidence_events (LV-03 / AD-05)
drop policy if exists evidence_events_select_disclosed on public.evidence_events;
create policy evidence_events_select_disclosed
  on public.evidence_events
  for select
  to authenticated
  using (
    candidate_id is not null
    and exists (
      select 1
      from public.evidence_disclosures d
      where d.candidate_id = evidence_events.candidate_id
        and d.grantee_id = (select auth.uid())
        and d.status = 'active'
        and d.revoked_at is null
        and (d.expires_at is null or d.expires_at > now())
        and evidence_events.id = any(d.evidence_ids)
    )
  );

-- 3. Proofs, Proof Items, and Secondary Digest-Reuse Key Aliases (AD-03)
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
  constraint evidence_proofs_ownership_parity_check check (candidate_id = actor_id),
  unique (candidate_id, idempotency_key)
);

create index if not exists evidence_proofs_candidate_created_idx
  on public.evidence_proofs (candidate_id, created_at desc, id desc);
create index if not exists evidence_proofs_evidence_ids_gin_idx
  on public.evidence_proofs using gin (evidence_ids);
create unique index if not exists evidence_proofs_active_digest_uidx
  on public.evidence_proofs (candidate_id, key_id, request_digest)
  where status = 'active';

create table if not exists public.evidence_proof_idempotency_aliases (
  candidate_id uuid not null references auth.users(id) on delete restrict,
  idempotency_key uuid not null,
  request_digest text not null check (request_digest ~ '^[0-9a-f]{64}$'),
  proof_id uuid not null references public.evidence_proofs(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (candidate_id, idempotency_key)
);

alter table public.evidence_proof_idempotency_aliases enable row level security;
revoke all on table public.evidence_proof_idempotency_aliases from public, anon, authenticated;
grant select, insert on table public.evidence_proof_idempotency_aliases to service_role;

drop policy if exists evidence_proof_aliases_deny_all on public.evidence_proof_idempotency_aliases;
create policy evidence_proof_aliases_deny_all
  on public.evidence_proof_idempotency_aliases for all to authenticated
  using (false) with check (false);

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

alter table public.evidence_proofs enable row level security;
alter table public.evidence_proof_items enable row level security;
revoke all on table public.evidence_proofs from public, anon, authenticated;
revoke all on table public.evidence_proof_items from public, anon, authenticated;
grant select on table public.evidence_proofs to authenticated;
grant select on table public.evidence_proof_items to authenticated;
grant select, insert, update on table public.evidence_proofs to service_role;
grant select, insert on table public.evidence_proof_items to service_role;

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
revoke all on table public.proof_audit_events from public, anon, authenticated;
grant select on table public.proof_audit_events to authenticated;
grant select, insert on table public.proof_audit_events to service_role;

-- Exclude PROOF_ACCESS_DENIED rows from attacker actor_id queries so AD-05 non-enumeration holds against PostgREST
drop policy if exists proof_audit_events_select_actor_or_owner on public.proof_audit_events;
create policy proof_audit_events_select_actor_or_owner
  on public.proof_audit_events for select to authenticated
  using (
    candidate_id = (select auth.uid())
    or (actor_id = (select auth.uid()) and event_type <> 'PROOF_ACCESS_DENIED')
  );

drop trigger if exists proof_audit_events_immutable_trigger on public.proof_audit_events;
create trigger proof_audit_events_immutable_trigger
  before update or delete on public.proof_audit_events
  for each row
  execute function public.prevent_immutable_row_mutation();

-- 5. Hardened Atomic Proof RPC (AD-01 validation gate + AD-03 alias idempotency + key window check)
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

  perform pg_advisory_xact_lock(hashtextextended(p_candidate_id::text, 0));

  -- 1a. Primary idempotency lookup on evidence_proofs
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

  -- 1b. Secondary idempotency lookup on digest-reuse aliases (AD-03 fix)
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

  -- 2a. Verify all evidence events exist and belong to p_candidate_id (42501 -> 404 AD-05)
  select count(*) into v_owned_count
  from public.evidence_events e
  where e.id = any(p_evidence_ids)
    and e.candidate_id is not null
    and e.candidate_id = p_candidate_id;

  if v_owned_count <> cardinality(p_evidence_ids) then
    raise exception using errcode = '42501', message = 'EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED';
  end if;

  -- 2b. Verify AD-01 validation binding cleanly separated from ownership lookup (22023 -> 422)
  select count(*) into v_validated_count
  from public.evidence_events e
  join public.evidence_validation_results v on v.id = e.validation_id
  where e.id = any(p_evidence_ids)
    and e.candidate_id = p_candidate_id
    and v.candidate_id = p_candidate_id
    and v.status = 'validated'
    and v.resolved_evidence_id = e.id
    and v.payload_digest is not null
    and v.payload_digest = e.payload_digest;

  if v_validated_count <> cardinality(p_evidence_ids) then
    raise exception using errcode = '22023', message = 'EVIDENCE_NOT_VALIDATED';
  end if;

  -- 3. Verify key is active AND within validity window at DB time (55000 -> 503 SIGNING_UNAVAILABLE)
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

  -- 4. Optional active-digest reuse + alias persistence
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
  end if;

  -- 5. Atomic proof + items insert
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

commit;
```

### 4.3 Security Reasoning
- Enforces `M1-REG-08` alias conflict tracking, `M1-REG-09` disclosure invariants + single-direction revocation (`active -> revoked` only, `DELETE` forbidden), `proof_audit_events` + `evidence_proof_items` + `evidence_proof_idempotency_aliases` immutability triggers (`42501`), `AD-01` validation gate inside `create_evidence_proof_atomic`, and strict `PUBLIC`/`anon` denial across all 6 new tables.
- Notice `evidence_proof_items.proof_id` changes `ON DELETE CASCADE` from early proposal to **`ON DELETE RESTRICT`** so `evidence_proofs` can never cascade-erase proof items even accidentally.

### 4.4 Existing-Data Implications
- Zero existing proof/disclosure/audit/key rows exist (`LV-02`, `LV-06`); all objects are additive. Seed staging `crypto_signing_keys` only with staging SPKI public keys after migration succeeds.

### 4.5 Rollback Plan
- Reversible only on staging / pre-retained state: drop `create_evidence_proof_atomic`, `evidence_events_select_disclosed`, `evidence_proof_items`, `evidence_proof_idempotency_aliases`, `proof_audit_events`, `evidence_proofs`, `evidence_disclosures` + trigger/function `guard_evidence_disclosure_mutation()`, `crypto_signing_keys`. **Never drop retained proof/audit tables on production without approved retention export (`M1-REG-15`).**

### 4.6 Verification Queries
1. Confirm `pg_class` `relrowsecurity = true` across `crypto_signing_keys`, `evidence_disclosures`, `evidence_proofs`, `evidence_proof_idempotency_aliases`, `evidence_proof_items`, `proof_audit_events`.
2. Confirm `anon` has `0` grants on every table and function; `create_evidence_proof_atomic` has `prosecdef = true` and `search_path=pg_catalog, public`.
3. Confirm `proof_audit_events_immutable_trigger`, `evidence_disclosures_mutation_guard`, and `evidence_proof_aliases_deny_all` exist and `get_advisors(type: "security")` returns `0` lints (`postgres` `pg_default_acl` hardened; note platform-owned `supabase_admin` default ACL requires explicit per-object `REVOKE` if `postgres` lacks `SET ROLE supabase_admin`).

### 4.7 Acceptance Tests
- `crypto_signing_keys` rejects `'PRIVATE KEY'` in `public_key_pem`.
- `evidence_disclosures` rejects `candidate_id = grantee_id`, `expires_at <= created_at`, duplicate `evidence_ids`, `DELETE`, or altering fields after revocation.
- `proof_audit_events` rejects `UPDATE` / `DELETE` even as `service_role`.
- `create_evidence_proof_atomic` fails (`42501`) on unowned, `NULL`, or unvalidated `evidence_id`, fails on rotated/revoked/expired `key_id`, rolls back `0` proof rows on failure, and enforces `409` on conflicting reuse of both primary and secondary alias `idempotency_key`s.
- Employer `SELECT` on `evidence_events` and `evidence_proofs` returns covered rows when active and immediately returns `0` rows after revocation or expiry.
