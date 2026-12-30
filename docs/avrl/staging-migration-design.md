# AVRL Cycle 003 — Authoritative Migration Specification (`F02` → `F04` → `F07(+F05)` → `F01`)

**Cycle:** `Cycle 003` *(Supersedes Cycle 002 draft layout)*  
**Status:** **`CYCLE 003 SPECIFICATION READY FOR MEMBER 1 REVIEW`** *(Design Only — ZERO SQL files placed in `supabase/migrations/`, ZERO database mutations executed)*  
**Authority:** Member 1 (Sole Implementation & Remediation Authority)  
**Binding Contracts:** [`docs/member-1-final-architecture-decisions.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-final-architecture-decisions.md) (`AD-01`–`AD-07`, `A2 + I1 + L1`) and [`docs/avrl/f01-rls-remediation-report.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/f01-rls-remediation-report.md) *(Authoritative `F01` RLS Specification)*  
**Execution Policy:** Execute sequentially on isolated staging ([`docs/avrl/staging-environment-plan.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-environment-plan.md)) FIRST → Independent Verification → Separate Cutover Authorization. Live `avpyrhawufdxgzbnqfhd` remains read-only; `/api/evidence*` remains `503`.

> **Single-Source-of-Truth Rule:**
> 1. Every table, constraint, index, trigger, privilege grant/revoke, and RPC function has **one** authoritative definition below with an assigned migration owner (`Migrations 1–3`).
> 2. All conflicting Cycle 002 inline `CREATE POLICY` blocks are removed from Migrations 1–3. **All RLS policies (`CREATE POLICY`) across all 8 tables are defined exclusively in [`docs/avrl/f01-rls-remediation-report.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/f01-rls-remediation-report.md) §2.2 and deployed atomically in Migration 4 (`F01`).**

---

## 1. Authoritative Table Inventory

| # | Table (`public.*`) | Creation Owner | Structural Alteration Owner | Table Owner (`relowner`) | Immutability / Lifecycle Model (`F05`) | RLS Model (`F01`, Migration 4) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `evidence_events` | **Step 0 Baseline** (`20261227181308`) | **Migration 1** (`F04-PartA`) + **Migration 2** (`F04-PartB`) | `postgres` | **Strictly Append-Only** (`prevent_immutable_row_mutation()`) | Candidate own (`candidate_id`) + Employer active disclosure; `NO FORCE RLS` |
| 2 | `evidence_validation_results` | **Migration 2** (`F07-PartA`) | None | `postgres` | **Strictly Append-Only** (`prevent_immutable_row_mutation()`) | Candidate own (`candidate_id`) only; `NO FORCE RLS` |
| 3 | `crypto_signing_keys` | **Migration 3** (`F07-PartB`) | None | `postgres` | **Guarded Lifecycle** (`guard_crypto_signing_key_mutation()`) | **`deny_all`** (`AS RESTRICTIVE FOR ALL TO public USING (false)`); `NO FORCE RLS` |
| 4 | `evidence_disclosures` | **Migration 3** (`F07-PartB`) | None | `postgres` | **Guarded Transition** (`guard_evidence_disclosure_mutation()`: `active -> revoked` only) | Candidate own + Employer active unrevoked unexpired; `NO FORCE RLS` |
| 5 | `evidence_proofs` | **Migration 3** (`F07-PartB`) | None | `postgres` | **Guarded Transition** (`guard_evidence_proof_mutation()`: immutable crypto/ownership, status transitions only) | Candidate own (`candidate_id`) + Employer `status = 'active'` full-coverage disclosure; `NO FORCE RLS` |
| 6 | `evidence_proof_idempotency_aliases` | **Migration 3** (`F07-PartB`) | None | `postgres` | **Strictly Append-Only** (`prevent_immutable_row_mutation()`) | **`deny_all`** (`AS RESTRICTIVE FOR ALL TO public USING (false)`); `NO FORCE RLS` |
| 7 | `evidence_proof_items` | **Migration 3** (`F07-PartB`) | None | `postgres` | **Strictly Append-Only** (`prevent_immutable_row_mutation()`, `ON DELETE RESTRICT`) | Candidate own + Employer active parent proof & active disclosure item membership; `NO FORCE RLS` |
| 8 | `proof_audit_events` | **Migration 3** (`F07-PartB`) | None | `postgres` | **Strictly Append-Only** (`prevent_immutable_row_mutation()`) | Candidate own/standalone (`PROOF_ACCESS_DENIED` hidden) + Employer active disclosure/standalone (`PROOF_ACCESS_DENIED` hidden); Reviewer denied; `NO FORCE RLS` |

*(Deferred Post-MVP per `AD-06`: Storage buckets, `evidence_files`, `file_removal_jobs`, external KMS custody, and replication slots remain `0`.)*

---

## 2. Dependency Graph & Reconciled Execution Sequence

```text
[Step 0: 20261227181308_create_evidence_events.sql]  (Existing live baseline + containment barriers active)
        │
        ▼
[Migration 1: 20261229010000_harden_public_defaults_and_evidence_ownership.sql]
  • F02-Pre : pg_default_acl revoke (PUBLIC, anon, authenticated, service_role for postgres;
              best-effort supabase_admin), schema public USAGE revoke (PUBLIC, anon),
              REVOKE ALL on public.evidence_events (incl. service_role) + GRANT SELECT to service_role
  • F04-PartA: Add candidate_id, actor_id, inserted_at, payload_digest, idempotency_key, request_digest
               (A2 parity checks without actor_id=candidate_id CHECK; I1 candidate-scoped ingest uidx)
  • F05-Base : prevent_immutable_row_mutation() + evidence_events_immutable_trigger
  • Default-deny RLS enabled (ENABLE ROW LEVEL SECURITY; NO FORCE RLS; 0 permissive policies)
        │
        ▼
[Migration 2: 20261229020000_create_validation_and_ingest_atomic.sql]
  • F07-PartA: Create public.evidence_validation_results (AD-02, A2, I1 'validate'-only uidx)
  • F02      : REVOKE ALL (incl. service_role) + GRANT SELECT to service_role
  • F05      : evidence_validation_immutable_trigger
  • F04-PartB: Add evidence_events.validation_id (DEFERRABLE INITIALLY DEFERRED FK) +
               evidence_events_validated_ingest_check + verify_evidence_ingest_validation()
  • F07 RPCs : create_evidence_validation_atomic ('validate:') & ingest_validated_evidence_atomic ('ingest:')
               with SECURITY DEFINER, search_path = pg_catalog, public, REVOKE/GRANT service_role only
  • Default-deny RLS enabled (ENABLE ROW LEVEL SECURITY; NO FORCE RLS)
        │
        ▼
[Migration 3: 20261229030000_create_crypto_proof_disclosure_audit_and_rpc.sql]
  • F07-PartB: Create crypto_signing_keys, evidence_disclosures, evidence_proofs,
               evidence_proof_idempotency_aliases, evidence_proof_items (ON DELETE RESTRICT),
               and proof_audit_events
  • F02      : Explicit REVOKE ALL (incl. service_role) + minimal service_role GRANTs on all 6 tables
  • F05      : guard_crypto_signing_key_mutation(), guard_evidence_disclosure_mutation(),
               guard_evidence_proof_mutation(), plus prevent_immutable_row_mutation() triggers
               on aliases, items, and proof_audit_events
  • F07 RPC  : create_evidence_proof_atomic ('proof:', A2, I1 alias tracking, AD-01 validation check,
               active key-window check, SECURITY DEFINER, REVOKE/GRANT service_role only)
  • Default-deny RLS enabled on all 6 tables (ENABLE ROW LEVEL SECURITY; NO FORCE RLS)
        │
        ▼
[Migration 4: 20261229040000_enable_f01_rls_policies.sql]
  • F01 + F02 Client Grants:
    - Fail closed if F04/F07 prerequisites absent
    - Drop any containment / draft policies (e.g. evidence_events_containment_deny_all)
    - Apply exact SQL from docs/avrl/f01-rls-remediation-report.md §2.2 across all 8 tables
    - GRANT SELECT ON TABLE to authenticated strictly on the 6 client-readable tables
      (zero grants on crypto_signing_keys and evidence_proof_idempotency_aliases)
        │
        ▼
[Wave 2–5 Integration: F09 -> F03 / F10 / F11 / F12 / F13 -> Remove HTTP 503 Containment]
```

**Critical Interleaving Corrections vs Naive `F02 → F04 → F07 → F05 → F01`:**
1. **`F02` splits across every migration:** Default-ACL hardening runs first in Migration 1, while explicit per-object `REVOKE ALL ... FROM PUBLIC, anon, authenticated, service_role` runs inside Migrations 1, 2, and 3 immediately at `CREATE TABLE`/`CREATE FUNCTION` time (compensating for platform-owned `supabase_admin` default ACLs and preventing `service_role` from ever inheriting `TRUNCATE`/`DELETE`). Client `GRANT SELECT ... TO authenticated` waits until Migration 4 (`F01`).
2. **`F04` splits around `evidence_validation_results`:** Core columns (`Migration 1`) must precede `evidence_validation_results.resolved_evidence_id` (`Migration 2`), which must precede `evidence_events.validation_id` (`Migration 2`).
3. **`F05` co-deploys at table creation inside Migrations 1–3**, closing any mutable window even for `service_role`.
4. **`F01` deploys atomically in Migration 4**, eliminating intermediate mismatched/permissive policies.

---

## 3. Migration-by-Migration Specification *(Workstreams 1–5)*

### 3.0 Step 0 — Baseline (`supabase/migrations/20261227181308_create_evidence_events.sql`)
- **Owner:** Historical Baseline (`feature/crypto-integration`, applied on `avpyrhawufdxgzbnqfhd`).
- **Role:** Apply first on isolated staging before Migration 1 so staging reproduces exact live baseline parity. Remains immutable in `supabase/migrations/`.

---

### 3.1 Migration 1 — Default ACLs, Evidence Ownership (`F04-PartA`) & Base Immutability (`F05`)
- **Target Filename (upon authorization):** `supabase/migrations/20261229010000_harden_public_defaults_and_evidence_ownership.sql`
- **Owner:** Member 3
- **Preconditions:** Step 0 applied; maintenance write barrier active; `SELECT count(*) = 0 FROM public.evidence_events` and `pg_replication_slots` empty (`AD-06` conditional CDC waiver).

```sql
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
```

---

### 3.2 Migration 2 — Validation Persistence (`F07-PartA`), Deferred Binding (`F04-PartB`) & Atomic Validation/Ingest RPCs
- **Target Filename (upon authorization):** `supabase/migrations/20261229020000_create_validation_and_ingest_atomic.sql`
- **Owner:** Member 3
- **Preconditions:** Migration 1 applied.

```sql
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
```

---

### 3.3 Migration 3 — Key Registry, Disclosures, Proofs, Aliases, Items, Audit (`F07-PartB`) & Lifecycle Guards (`F05`)
- **Target Filename (upon authorization):** `supabase/migrations/20261229030000_create_crypto_proof_disclosure_audit_and_rpc.sql`
- **Owner:** Member 3
- **Preconditions:** Migrations 1 & 2 applied.
- **Workstream 5 Cleanup:** Zero `CREATE POLICY` statements appear in Migration 3 (all policies live in Migration 4 / `f01-rls-remediation-report.md` §2.2).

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
```

---

### 3.4 Migration 4 — Authoritative `F01` RLS Policies & Client Read Grants (`F01` + `F02`)
- **Target Filename (upon authorization):** `supabase/migrations/20261229040000_enable_f01_rls_policies.sql`
- **Owner:** Member 3 + Security Reviewer (Member 1 Acceptance)
- **Preconditions:** Migrations 1, 2, and 3 applied (`F04` + all 7 `F07` tables present).
- **Authoritative Policy Definition:** Execute **verbatim** the reconciled `AS RESTRICTIVE` + `AS PERMISSIVE` policy SQL for all 8 tables in [`docs/avrl/f01-rls-remediation-report.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/f01-rls-remediation-report.md) §2.2 (lines `51–579`, which drops `evidence_events_containment_deny_all` and any legacy policy names, confirms `ENABLE ROW LEVEL SECURITY` + `NO FORCE ROW LEVEL SECURITY`, and enforces `AD-04` fail-closed singular `app_metadata.role`), **followed inside the same transaction** by minimal `authenticated` `SELECT` grants exclusively on the 6 client-readable tables:

```sql
-- Append inside Migration 4 transaction alongside f01-rls-remediation-report.md §2.2:
grant select on table
  public.evidence_events,
  public.evidence_validation_results,
  public.evidence_disclosures,
  public.evidence_proofs,
  public.evidence_proof_items,
  public.proof_audit_events
to authenticated;
-- Zero authenticated grants on crypto_signing_keys or evidence_proof_idempotency_aliases.
```

---

## 4. Complete Grant & Revoke Matrix (`F02`)

### 4.1 Schema & Default Privilege Scope (Default ACLs vs Existing Objects)

| Scope Type | Target Object | Migration Owner | `PUBLIC` | `anon` | `authenticated` | `service_role` | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Default ACL (`pg_default_acl`) | `FOR ROLE postgres IN SCHEMA public` (`TABLES`, `FUNCTIONS`, `SEQUENCES`) | Migration 1 | `NONE` (Revoked) | `NONE` (Revoked) | `NONE` (Revoked) | `NONE` (Revoked) | Governs **future** `postgres`-owned objects only; does not alter existing `20261227181308` ACLs. |
| Default ACL (`pg_default_acl`) | `FOR ROLE supabase_admin IN SCHEMA public` (`TABLES`, `FUNCTIONS`, `SEQUENCES`) | Migration 1 *(best-effort)* | `NONE` *(best-effort)* | `NONE` *(best-effort)* | `NONE` *(best-effort)* | `NONE` *(best-effort)* | May raise `insufficient_privilege` under `postgres`; compensated by mandatory per-object `REVOKE ALL` in every migration. |
| Schema ACL (`pg_namespace`) | `SCHEMA public` | Migration 1 *(best-effort)* | `USAGE` Revoked | `USAGE` Revoked | `USAGE` | `USAGE` | Managed by `pg_database_owner`; if `insufficient_privilege`, object-level ACLs remain authoritative. |

### 4.2 Per-Table & Function Privilege Matrix (`relacl` / `proacl`)

*(All `UPDATE` on append-only tables, all `DELETE`, and all `TRUNCATE`, `REFERENCES`, `TRIGGER` privileges remain revoked from `PUBLIC`, `anon`, `authenticated`, and `service_role` across all 8 tables.)*

| SQL Object | `PUBLIC` | `anon` | `authenticated` | `service_role` | Governing Migration(s) |
| --- | --- | --- | --- | --- | --- |
| `table public.evidence_events` | `NONE` | `NONE` | `SELECT` *(Migration 4)* | `SELECT` *(writes via RPC as `postgres`)* | Migration 1 (`REVOKE`/`service_role`) + Migration 4 (`authenticated`) |
| `table public.evidence_validation_results` | `NONE` | `NONE` | `SELECT` *(Migration 4)* | `SELECT` *(writes via RPCs as `postgres`)* | Migration 2 (`REVOKE`/`service_role`) + Migration 4 (`authenticated`) |
| `table public.crypto_signing_keys` | `NONE` | `NONE` | **`NONE`** | `SELECT, INSERT, UPDATE` | Migration 3 |
| `table public.evidence_disclosures` | `NONE` | `NONE` | `SELECT` *(Migration 4)* | `SELECT, INSERT, UPDATE` | Migration 3 (`REVOKE`/`service_role`) + Migration 4 (`authenticated`) |
| `table public.evidence_proofs` | `NONE` | `NONE` | `SELECT` *(Migration 4)* | `SELECT` *(writes & lifecycle transitions via `SECURITY DEFINER` RPC as `postgres`)* | Migration 3 (`REVOKE`/`service_role`) + Migration 4 (`authenticated`) + Corrective Migration 5 (`REVOKE UPDATE`) |
| `table public.evidence_proof_idempotency_aliases` | `NONE` | `NONE` | **`NONE`** | `SELECT` *(inserts via RPC as `postgres`)* | Migration 3 |
| `table public.evidence_proof_items` | `NONE` | `NONE` | `SELECT` *(Migration 4)* | `SELECT` *(inserts via RPC as `postgres`)* | Migration 3 (`REVOKE`/`service_role`) + Migration 4 (`authenticated`) |
| `table public.proof_audit_events` | `NONE` | `NONE` | `SELECT` *(Migration 4)* | `SELECT, INSERT` | Migration 3 (`REVOKE`/`service_role`) + Migration 4 (`authenticated`) |
| All 3 `SECURITY DEFINER` RPCs | `NONE` | `NONE` | `NONE` | `EXECUTE` only | Migration 2 & Migration 3 |
| All 5 trigger functions (`INVOKER`) | `NONE` | `NONE` | `NONE` | `NONE` *(trigger-invoked only)* | Migrations 1, 2, and 3 |

*(Note for Member 1 Review: `docs/member-1-final-architecture-decisions.md:104` and `docs/member-2-corrective-implementation-specification.md:176` previously mentioned `SELECT, INSERT` on `service_role` for `evidence_validation_results`. Specifying `SELECT`-only on `service_role` for the 5 RPC-written tables is stricter least privilege because all `SECURITY DEFINER` RPCs run as `postgres`; Member 1 may approve keeping `SELECT`-only or retaining `INSERT` during review.)*

---

## 5. Complete RLS Policy Matrix (`F01`, Authoritative Reference = `f01-rls-remediation-report.md` §2.2)

All migrations preserve `FORCE ROW LEVEL SECURITY = FALSE` (`NO FORCE ROW LEVEL SECURITY`) across all 8 tables (`f01-rls-remediation-report.md` §4 proof: `postgres` owner/`rolbypassrls = true` runs migrations & `SECURITY DEFINER` RPCs without breaking under `auth.uid() IS NULL`).

| Table | `AS RESTRICTIVE` Policies (`to public`) | `AS PERMISSIVE` `SELECT` Policies (`to authenticated`) | Candidate (`role='candidate'`) | Employer (`role='employer'`) | Reviewer / `anon` / Missing / Invalid Role | Write Operations (`INSERT`/`UPDATE`/`DELETE`) |
| --- | --- | --- | --- | --- | --- | --- |
| `evidence_events` | `evidence_events_restrict_select_role` (`candidate`, `employer`), `restrict_no_insert/update/delete` | `evidence_events_select_own`, `evidence_events_select_disclosed` | Own `candidate_id = uid` (`candidate_id IS NOT NULL`, incl. `A2` delegated rows; `NULL` excluded) | Active, unrevoked, unexpired disclosure where `id = any(d.evidence_ids)` | **DENY (`0` rows)** | **DENY (`42501`/`0`)** |
| `evidence_validation_results` | `evidence_validation_restrict_select_role` (`candidate`), `restrict_no_insert/update/delete` | `evidence_validation_select_own` | Own `candidate_id = uid` (`candidate_id IS NOT NULL`) | **DENY (`0` rows)** | **DENY (`0` rows)** | **DENY (`42501`/`0`)** |
| `crypto_signing_keys` | `crypto_signing_keys_deny_all` (`FOR ALL TO public USING (false)`) | None | **DENY (`0` rows)** | **DENY (`0` rows)** | **DENY (`0` rows)** | **DENY (`42501`/`0`)** |
| `evidence_disclosures` | `evidence_disclosures_restrict_select_role` (`candidate`, `employer`), `restrict_no_insert/update/delete` | `evidence_disclosures_select_candidate`, `evidence_disclosures_select_employer` | All own grants (`candidate_id = uid`) | Active, unrevoked, unexpired grants (`grantee_id = uid`) | **DENY (`0` rows)** | **DENY (`42501`/`0`)** |
| `evidence_proofs` | `evidence_proofs_restrict_select_role` (`candidate`, `employer`), `restrict_no_insert/update/delete` | `evidence_proofs_select_own`, `evidence_proofs_select_disclosed` | Own `candidate_id = uid` (all own proof statuses) | **`status = 'active'` only**, `cardinality >= 1`, `evidence_ids <@ d.evidence_ids` on active disclosure (`revoked`/`superseded` denied) | **DENY (`0` rows)** | **DENY (`42501`/`0`)** |
| `evidence_proof_items` | `evidence_proof_items_restrict_select_role` (`candidate`, `employer`), `restrict_no_insert/update/delete` | `evidence_proof_items_select_via_proof` | Items whose parent proof `p.candidate_id = uid` & `evidence_id = any(p.evidence_ids)` | **`p.status = 'active'`**, `cardinality >= 1`, `p.evidence_ids <@ d.evidence_ids`, `evidence_id = any(p.evidence_ids)`, and `evidence_id = any(d.evidence_ids)` | **DENY (`0` rows)** | **DENY (`42501`/`0`)** |
| `evidence_proof_idempotency_aliases` | `evidence_proof_aliases_deny_all` (`FOR ALL TO public USING (false)`) | None | **DENY (`0` rows)** | **DENY (`0` rows)** | **DENY (`0` rows)** | **DENY (`42501`/`0`)** |
| `proof_audit_events` | `proof_audit_events_restrict_select_role` (`candidate`, `employer`, `event_type <> 'PROOF_ACCESS_DENIED'`), `restrict_no_insert/update/delete` | `proof_audit_events_select_candidate`, `proof_audit_events_select_employer` | Own `candidate_id = uid` OR standalone (`candidate_id IS NULL AND actor_id = uid AND actor_role = 'candidate'`); **`PROOF_ACCESS_DENIED` hidden** | Own (`actor_id = uid AND actor_role = 'employer'`) when (`disclosure_id IS NULL AND proof_id IS NULL AND candidate_id IS NULL`) OR `disclosure_id` references active/unrevoked/unexpired disclosure (`grantee_id = uid`); **`PROOF_ACCESS_DENIED` hidden** | **DENY (`0` rows)** (`reviewer` zero direct access in MVP) | **DENY (`42501`/`0`)** |

---

## 6. Trigger & Lifecycle Matrix (`F05`)

| Table | Trigger Name | Timing / Events | Function & Migration Owner | Immutable Columns | Permitted Lifecycle Transitions / Actions |
| --- | --- | --- | --- | --- | --- |
| `evidence_events` | `evidence_events_immutable_trigger` | `BEFORE UPDATE OR DELETE` | `prevent_immutable_row_mutation()` (Migration 1) | All columns | None (`UPDATE`/`DELETE` raise `42501 IMMUTABLE_RECORD`; `TRUNCATE` ungranted) |
| `evidence_events` | `evidence_events_verify_validation_trigger` | `AFTER INSERT` (`CONSTRAINT DEFERRABLE INITIALLY DEFERRED`) | `verify_evidence_ingest_validation()` (Migration 2) | Bound `candidate_id`, `actor_id`, `validation_id`, `payload_digest` | `INSERT` only when matching committed `'ingest'`, `'validated'` receipt exists |
| `evidence_validation_results` | `evidence_validation_immutable_trigger` | `BEFORE UPDATE OR DELETE` | `prevent_immutable_row_mutation()` (Migration 2) | All columns | None (`42501 IMMUTABLE_RECORD`) |
| `crypto_signing_keys` | `crypto_signing_keys_mutation_guard` | `BEFORE UPDATE OR DELETE` | `guard_crypto_signing_key_mutation()` (Migration 3) | `key_id`, `algorithm`, `public_key_format`, `public_key_pem`, `public_key_der_base64`, `not_before`, `created_at` | `DELETE` forbidden (`42501`); `status`: `active -> rotated \| expired \| revoked`, `rotated -> expired \| revoked`, `expired -> revoked`; `revoked` terminal |
| `evidence_disclosures` | `evidence_disclosures_mutation_guard` | `BEFORE INSERT OR UPDATE OR DELETE` | `guard_evidence_disclosure_mutation()` (Migration 3) | `id`, `candidate_id`, `grantee_id`, `evidence_ids`, `include_candidate_name`, `include_organization`, `created_at`, `expires_at` | `INSERT` must have `status = 'active'`, distinct/owned/validated `evidence_ids`; `DELETE` forbidden; `UPDATE` strictly `active -> revoked` (`revoked_at IS NOT NULL`) |
| `evidence_proofs` | `evidence_proofs_mutation_guard` | `BEFORE UPDATE OR DELETE` | `guard_evidence_proof_mutation()` (Migration 3) | All 18 fields (`id`, `candidate_id`, `actor_id`, `crypto_schema_version`, `signature_algorithm`, `canonicalization`, `digest_algorithm`, `key_id`, `evidence_schema_version`, `evidence_ids`, `evidence_digest`, `signed_message_digest`, `proof_artifact_digest`, `signature`, `verified_at`, `idempotency_key`, `request_digest`, `created_at`) | `DELETE` forbidden (`42501`); `status`: `active -> superseded \| revoked`, `superseded -> revoked`; `revoked` terminal; zero reactivation |
| `evidence_proof_idempotency_aliases` | `evidence_proof_aliases_immutable_trigger` | `BEFORE UPDATE OR DELETE` | `prevent_immutable_row_mutation()` (Migration 3) | All columns | None (`42501 IMMUTABLE_RECORD`) |
| `evidence_proof_items` | `evidence_proof_items_immutable_trigger` | `BEFORE UPDATE OR DELETE` | `prevent_immutable_row_mutation()` (Migration 3) | All columns | None (`42501 IMMUTABLE_RECORD`; parent `proof_id` uses `ON DELETE RESTRICT`) |
| `proof_audit_events` | `proof_audit_events_immutable_trigger` | `BEFORE UPDATE OR DELETE` | `prevent_immutable_row_mutation()` (Migration 3) | All columns | None (`42501 IMMUTABLE_RECORD`) |

---

## 7. RPC Contract Matrix (`F07`: `A2 + I1 + L1`)

| RPC (`public.*`) | Owner & Migration | Security Mode & `EXECUTE` Grant | Advisory Lock Namespace (`L1`) | Actor Identity (`A2`) | Idempotency Scope (`I1`) | SQLSTATE & Message Error Contract |
| --- | --- | --- | --- | --- | --- | --- |
| `create_evidence_validation_atomic` | `postgres`, Migration 2 | `SECURITY DEFINER`, `search_path = pg_catalog, public`; `service_role` only | `'validate:' \|\| p_candidate_id::text` | Requires `p_candidate_id = p_actor_id` (non-null) | `evidence_validation_results` `(candidate_id, idempotency_key) WHERE source_operation = 'validate'` | `42501 CANDIDATE_OWNERSHIP_REQUIRED` (`403`); `42501 EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED` (`404` `AD-05`); `22023 INVALID_VALIDATION_IDEMPOTENCY_INPUT` (`400`); `23505 IDEMPOTENCY_CONFLICT` (`409`) |
| `ingest_validated_evidence_atomic` | `postgres`, Migration 2 | `SECURITY DEFINER`, `search_path = pg_catalog, public`; `service_role` only | `'ingest:' \|\| p_candidate_id::text` | Requires `p_candidate_id = p_actor_id` (non-null) | `evidence_events` `(candidate_id, idempotency_key)` sole `'ingest'` enforcer | `42501 CANDIDATE_OWNERSHIP_REQUIRED` (`403`); `42501 PREFLIGHT_VALIDATION_NOT_FOUND` / `EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED` (`404`); `22023 INVALID_INGESTION_BINDING` (`400`); `22023 PREFLIGHT_VALIDATION_MISMATCH` (`422`); `23505 IDEMPOTENCY_CONFLICT` / `EVENT_ID_CONFLICT` (`409`) |
| `create_evidence_proof_atomic` | `postgres`, Migration 3 | `SECURITY DEFINER`, `search_path = pg_catalog, public`; `service_role` only | `'proof:' \|\| p_candidate_id::text` | Requires `p_candidate_id = p_actor_id` (non-null) | `evidence_proofs` + `evidence_proof_idempotency_aliases` `(candidate_id, idempotency_key)` + `evidence_proofs_active_digest_uidx` | `42501 CANDIDATE_OWNERSHIP_REQUIRED` (`403`); `42501 EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED` (`404`); `22023 EVIDENCE_NOT_VALIDATED` (`422`); `22023 INVALID_*` / `DUPLICATE_EVIDENCE_IDS` (`400`); `23505 IDEMPOTENCY_CONFLICT` / `ACTIVE_PROOF_ALREADY_EXISTS` (`409`); `55000 SIGNING_KEY_NOT_ACTIVE` (`503 SIGNING_UNAVAILABLE`); `23514` (`400`/`422`) |

---

## 8. Workstream 6 — `F03 / F09 / F10` Backend Integration & `503` Removal Criteria

| Integration Surface | Current Code State (Verified) | Required Wave 3 Remediation (`F03` / `F09` / `F10` / `F11`) |
| --- | --- | --- |
| **Fail-closed role resolution (`F09` / `AD-04`)** | [`lib/auth/authenticator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts#L13-L19) falls back to `"candidate"` when `app_metadata.role` is missing/unknown | Extend `AuthResult` (`types/auth.ts`) with `403 FORBIDDEN`; require singular string `app_metadata.role IN ('candidate', 'employer', 'reviewer')`; fail closed on `null`, array (`roles[]`), `user_metadata.role`, `"service"`, or unknown roles; pair admin role edits with Auth session invalidation. |
| **Authenticated actor attribution (`F03` / `A2`)** | [`lib/evidence/handlers.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts), [`lib/evidence/repository.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/repository.ts), [`lib/supabase/server.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/server.ts) use `service_role` without auth | Authenticate via `SupabaseBearerAuthenticator`; derive `candidateId = actorId = actor.userId` (`role === "candidate"`) for writes via `ingest_validated_evidence_atomic`; execute `GET /api/evidence*` via user-scoped JWT client (`SUPABASE_ANON_KEY` + user Bearer token) so Postgres `F01` RLS applies; reject `NULL`-owned rows and enforce `404` (`AD-05`). |
| **Atomic repository wiring (`F10`)** | [`lib/proof/runtime.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts#L118) instantiates `SupabaseProofRepository` | Switch to `SupabaseAtomicProofRepository(client)` once Migration 3 (`create_evidence_proof_atomic` + `evidence_proof_idempotency_aliases`) is live in staging. |
| **Error mapping & digest compare (`F10` / `AD-03`)** | [`SupabaseAtomicProofRepository.createProof`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts#L477-L482) converts all `23505` to `ProofIdempotencyConflictError` and other errors to `500`/`Error`; `orchestrator.ts:291` & `crypto-adapters.ts:316` use `!==` | Discriminate exact SQLSTATE + message (`23505 IDEMPOTENCY_CONFLICT` / `ACTIVE_PROOF_ALREADY_EXISTS` -> `409`, `42501 EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED` -> `404`, `42501 CANDIDATE_OWNERSHIP_REQUIRED` -> `403`, `22023 EVIDENCE_NOT_VALIDATED` -> `422`, `22023 INVALID_*` -> `400`, `55000 SIGNING_KEY_NOT_ACTIVE` -> `503`); unrelated `23505` failures fail closed instead of spoofing `ProofIdempotencyConflictError`; use `constantTimeEqualSha256Hex` in TS pre-checks alongside SQL `IS DISTINCT FROM` inside locked transactions. |
| **Active-only employer proof retrieval (`F03` / `F11`)** | [`getProof`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L595-L614), [`verifyStoredProof`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L668-L757), [`listProofs`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L616-L666), [`listForSharedEvidence`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts#L394-L433) bypass RLS (`service_role`) without filtering `status === 'active'` and return `403` | Filter `status === "active"` on all employer proof queries (or run employer reads through user-scoped JWT clients governed by `F01`) and return `404 NOT_FOUND` (`AD-05`) on foreign/revoked/superseded/unshared targets. |
| **Audit FK handling (`proof_audit_events` vs `orchestrator.ts`)** | [`orchestrator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L183-L202,L558-L650,L783-L791) passes unverified `disclosureId`/`request.candidateId` to FK-constrained `proof_audit_events` columns on `PROOF_ACCESS_DENIED`, triggering SQLSTATE `23503` | Keep strict `ON DELETE RESTRICT` FKs on `proof_audit_events` (required for integrity and `F01` disclosure joins); populate `proof_id`/`candidate_id`/`disclosure_id` **only** with verified existing IDs and record unverified attacker-supplied probe UUIDs in sanitized `metadata` JSONB (`{ unverifiedDisclosureId, unverifiedCandidateId }`). |

### Mandatory HTTP `503` Containment Removal Criteria ([`app/api/evidence/**`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/route.ts))
`evidenceContainmentResponse()` and `NEXT_PUBLIC_EVIDENCE_API_READS=false` **MUST NOT** be removed until all 5 gates pass independently:
1. Migrations 1–4 deployed on staging with `0` Supabase security advisor lints (`get_advisors`), `0` `anon` privileges, `0` `TRUNCATE`/`DELETE` on `service_role`, `8/8` RLS + immutability checks passing.
2. `F09` fail-closed `SupabaseBearerAuthenticator` (`AD-04`), staging secrets (`SUPABASE_ANON_KEY`, signing keys), and `6` Auth accounts (`LV-05`) active and tested.
3. `F03` `/api/evidence*` handlers & repositories remediated (Bearer auth, `ingest_validated_evidence_atomic`, user-scoped `SELECT`, active disclosure enforcement, `NULL` exclusion, `AD-05` `404`).
4. `F10`/`F11` (`SupabaseAtomicProofRepository`, exact RPC error mapping, active-only employer filtering, audit FK probe handling) passing combined Vitest + live staging integration suites (`0` failures/skips).
5. Cutover `SELECT count(*) = 0` check (`AD-06`), staging rollback rehearsal (`LV-10`), backup/recovery owner sign-off (`AVRL-F16`), and explicit Member 1 wave acceptance recorded.

---

## 9. Migration Acceptance Test Matrix

| Category | Required Staging / Integration Assertions | Expected Pass Criteria |
| --- | --- | --- |
| **Ordering** | Apply Step 0 -> Migration 1 -> 2 -> 3 -> 4; attempt Migration 1 with non-zero rows; attempt Migration 4 without `F04`/`F07` | Sequential run matches `schema_migrations`; dirty-row Migration 1 aborts (`PRECONDITION_FAILED`); out-of-order Migration 4 aborts (`F01_PREREQUISITE_MISSING`). |
| **Constraints** | `evidence_events` partial nulls, bad SHA-256, missing ingest validation link; `evidence_validation_results` untrimmed `btrim()` / bad `issues` parity; `crypto_signing_keys` `'PRIVATE KEY'`; `evidence_disclosures` self-share/expiry/dup array; `evidence_proofs` `A2` table flexibility (`candidate_id <> actor_id`); parent proof `DELETE` | Constraint violations fail (`23514`, `22023`, `42501`, `23503 ON DELETE RESTRICT`); valid `A2` direct fixture `candidate_id <> actor_id` succeeds at table layer while direct bare `evidence_events` `INSERT` aborts (`EVIDENCE_VALIDATION_BINDING_FAILED`). |
| **RLS (`F01`)** | Live PostgREST JWT matrix across `anon`, `CANDIDATE_A`, `CANDIDATE_B`, `EMPLOYER_1`, `EMPLOYER_2`, `REVIEWER_1`, `SPOOF_UNASSIGNED` + `NULL`-owned fixture + `A2` delegated fixture + `revoked`/`superseded` proofs + `{}`/partial disclosures + disclosure revocation/expiry | 100% match with `f01-rls-remediation-report.md` §3.2 truth table; `0` `USING (true)` policies; `0` advisor lints (`verify crypto_signing_keys` / `aliases` restrictive-only behavior with `get_advisors`); all client writes return `42501`/`0 rows`. |
| **Privileges (`F02`)** | Catalog audit on `pg_default_acl`, `role_table_grants`, `pg_proc.proacl`, `pg_namespace` | `0` grants for `PUBLIC`/`anon` on all 8 tables & functions; `authenticated` holds `SELECT` on 6 tables only (`0` on `crypto_signing_keys` & `aliases`); `service_role` holds `0` `TRUNCATE`/`DELETE` on all 8 tables and `0` `INSERT` on RPC-only tables. |
| **Atomicity** | Inject failure during `evidence_proof_items` insert & `evidence_validation_results` ingest receipt insert; test `A2` RPC check, unvalidated `evidence_id` (`22023`), inactive/expired key (`55000`), and adapter mapping | `0` partial/orphan rows committed on rollback; exact SQLSTATE/HTTP mapping (`409`/`404`/`422`/`503`/`403`/`400`) verified. |
| **Idempotency & Locks (`I1`/`L1`)** | Replay (`validate` `201`/`422` -> `200`, `ingest` -> `200`, `proof` -> `200`), payload mismatch (`409`), dual-key `evidence_proof_idempotency_aliases` conflict (`409`), cross-op same `K1` across `validate`/`ingest`/`proof` & `CandA`/`CandB`, parallel concurrent requests | `1` row per operation; zero cross-operation or cross-candidate collisions; `'validate:'`, `'ingest:'`, `'proof:'` lock isolation verified. |
| **Immutability (`F05`)** | Attempt `UPDATE`/`DELETE` via `service_role` on append-only tables, `guard_*_mutation()` violations (mutating proof crypto fields, un-revoking proofs/disclosures/keys, editing `public_key_*`), and `TRUNCATE` across all roles | Append-only `UPDATE`/`DELETE` raises `42501`; invalid lifecycle transitions raise `42501`; only permitted status transitions commit; `TRUNCATE` denied (`42501`) for `service_role`, `authenticated`, `anon`. |
| **Rollback Safety** | Staging teardown Migration 4 -> 3 -> 2 -> 1 followed by catalog parity check and forward re-apply 1 -> 4 | Clean Step 0 `20261227181308` restoration with `0` dangling objects, followed by passing forward re-apply (`0` advisor lints). |

---

## 10. Rollback Plan *(Staging Rehearsal & Target Guardrails)*

1. **Staging Reversal Order (`Migration 4 → 3 → 2 → 1`):**
   - **Rollback Migration 4 (`F01`):** Drop all §2.2 policies across the 8 tables and revoke `authenticated` `SELECT` grants (restoring containment/default-deny posture).
   - **Rollback Migration 3 (`F07-PartB`):** Drop `create_evidence_proof_atomic`, triggers/functions `proof_audit_events_immutable_trigger`, `evidence_proof_items_immutable_trigger`, `evidence_proof_aliases_immutable_trigger`, `evidence_proofs_mutation_guard` + `guard_evidence_proof_mutation()`, `evidence_disclosures_mutation_guard` + `guard_evidence_disclosure_mutation()`, `crypto_signing_keys_mutation_guard` + `guard_crypto_signing_key_mutation()`, and drop tables `proof_audit_events`, `evidence_proof_items`, `evidence_proof_idempotency_aliases`, `evidence_proofs`, `evidence_disclosures`, `crypto_signing_keys`.
   - **Rollback Migration 2 (`F07-PartA` / `F04-PartB`):** Drop `ingest_validated_evidence_atomic`, `create_evidence_validation_atomic`, trigger `evidence_events_verify_validation_trigger`, function `verify_evidence_ingest_validation()`, constraints & column `validation_id` on `evidence_events`, trigger `evidence_validation_immutable_trigger`, and drop table `evidence_validation_results`.
   - **Rollback Migration 1 (`F04-PartA` / `F05` / `F02`):** Drop `evidence_events_immutable_trigger` & `prevent_immutable_row_mutation()`, disable RLS, drop indexes & `F04` constraints/columns on `evidence_events`, while **keeping** `PUBLIC`/`anon`/`authenticated` `ALL` privileges revoked if the database remains network-reachable (`M1-REG-02`).
2. **Mandatory Guardrails (`LV-10` / `M1-REG-15`):**
   - Never drop retained proof, validation, disclosure, or audit tables in production without an approved export/retention snapshot.
   - Never re-grant `anon`/`authenticated` permissions or disable RLS on a network-reachable DB.

---

## 11. Superseded & Retired Artifact Register

| Artifact / Source | Status | Exact Defect / Conflict Summary |
| --- | --- | --- |
| [`docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql) | **Superseded (Do Not Reuse)** | Missing `evidence_proof_idempotency_aliases`, `proof_id ON DELETE CASCADE`, zero `F05` triggers + `service_role` `GRANT ALL`, conflicting `USING (true)`/`PROOF_ACCESS_DENIED`-leaking RLS, missing `AD-01` validation & key-window checks, un-namespaced `pg_advisory_xact_lock`, `<>` NULL bug & `42501` key error, absent `F02`/`F04`/`F07` dependencies. |
| `11fd7b9:docs/evidence_validation_results.migration.sql` | **Superseded / Rejected (`AVRL-F14`)** | Missing `candidate_id`, `source_operation`, `submitted_event_id`, `resolved_evidence_id`, `issues`, `payload_digest`, `request_digest`, `PUBLIC` revoke, `F05` trigger, `I1`/`L1` RPC, and `F01` role-gated RLS. |
| [`docs/crypto-persistence-schema-proposal.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/crypto-persistence-schema-proposal.md) | **Superseded** | Early pre-Cycle 002 prose DDL lacking `aliases`, `F05` triggers, `AD-01`, `F02`, and `F01` restrictions. |
| Cycle 002 inline `CREATE POLICY` blocks previously in [`staging-migration-design.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-migration-design.md) | **Removed & Replaced by Migration 4 (`F01`)** | Contained `crypto_signing_keys_read_authenticated USING (true)`, un-revoked disclosure/audit employer reads, `revoked`/`superseded` proof/item leakage, permissive-only `aliases` policy, `PROOF_ACCESS_DENIED` candidate leak, and reviewer `actor_id` access. |
| [`docs/avrl/emergency-containment-evidence-events.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/emergency-containment-evidence-events.sql) | **Pre-Wave 1 Containment Only** | Manual emergency containment script; superseded dynamically when Migration 1 + Migration 4 deploy (`evidence_events_containment_deny_all` dropped in Migration 4). |
| [`WorkFlow-Atlas-crypto/supabase/migrations/20261227181308_create_evidence_events.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas-crypto/supabase/migrations/20261227181308_create_evidence_events.sql) | **Historical Mirror Only** | CRLF duplicate of `WorkFlow-Atlas/supabase/migrations/20261227181308_create_evidence_events.sql` in sibling checkout. |

---

## 12. Member 1 Review Confirmations Before Authorizing Staging Implementation

Cycle 003 introduces five hardening reconciliations over Cycle 002 text for explicit Member 1 confirmation during specification review:
1. **`guard_evidence_proof_mutation()` transition scope (`F05`):** Locking 18 immutable proof columns and allowing `active -> superseded | revoked` plus `superseded -> revoked` (for post-supersession key compromise).
2. **`guard_crypto_signing_key_mutation()` transition scope (`F05`):** Locking public key SPKI material/`not_before`/`created_at` and enforcing monotonic `active -> rotated | expired | revoked -> expired | revoked -> revoked`.
3. **`service_role` `INSERT`/`UPDATE` tightening (`F02`):** Granting `SELECT` only (no direct `INSERT` or `UPDATE`) to `service_role` on all 5 RPC-written tables (`evidence_events`, `evidence_validation_results`, `evidence_proof_items`, `evidence_proof_idempotency_aliases`, and `evidence_proofs` via corrective migration `20261229050000`) because `SECURITY DEFINER` RPCs execute as `postgres` — note syncing `member-1-final-architecture-decisions.md:104` & `member-2-corrective-implementation-specification.md:176` if approved.
4. **`proof_audit_events` FK vs probe logging (`F03`/`F07`):** Retaining strict `ON DELETE RESTRICT` FKs while logging unverified probe UUIDs strictly in `metadata` JSONB (`orchestrator.ts` Wave 3 update).
5. **Advisor lint `0008_rls_enabled_no_policy` staging check (`F01`):** Confirm during Wave 1 staging verification whether Supabase Advisor treats `crypto_signing_keys_deny_all` / `evidence_proof_aliases_deny_all` (`AS RESTRICTIVE FOR ALL`) cleanly with `0` lints.
