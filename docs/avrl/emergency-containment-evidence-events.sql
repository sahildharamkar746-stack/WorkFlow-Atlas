-- ============================================================================
-- EMERGENCY CONTAINMENT SQL SCRIPT — DO NOT EXECUTE AUTOMATICALLY
-- Location intentionally outside supabase/migrations/ (Design & Manual Ops Only)
-- Aligned with: docs/avrl/staging-migration-design.md (Migration 1)
--               docs/avrl/cycle-002-containment-assessment.md
--
-- Purpose:
--   Close immediate unauthenticated PostgREST / anon / authenticated exposure
--   on public.evidence_events (AVRL-F01, AVRL-F02, AVRL-F05, AVRL-F25) prior
--   to full Wave 1 staging-verified Migrations 1–3 rollout.
--
-- Rules:
--   1. Run Step 1 FIRST in a read-only check and save the exact output log
--      before modifying any database privileges or RLS state.
--   2. Rehearse against an isolated staging database BEFORE any target execution.
--   3. Keep /api/evidence* returning HTTP 503 (app/api/evidence/**/route.ts)
--      and NEXT_PUBLIC_EVIDENCE_API_READS=false while contained.
--   4. Migration 1 (staging-migration-design.md §2) cleanly drops
--      evidence_events_containment_deny_all when ownership columns &
--      evidence_events_select_own are deployed.
-- ============================================================================


-- ============================================================================
-- STEP 1: PRE-CONTAINMENT SNAPSHOT (READ-ONLY — SAVE OUTPUT BEFORE APPLYING)
-- ============================================================================

select
  now() at time zone 'UTC' as snapshot_utc,
  (select count(*) from public.evidence_events) as evidence_events_rows;

select
  relname,
  relrowsecurity,
  relforcerowsecurity,
  array_to_string(relacl, ',') as table_acl,
  has_table_privilege('public', 'public.evidence_events', 'SELECT') as public_select,
  has_table_privilege('anon', 'public.evidence_events', 'SELECT') as anon_select,
  has_table_privilege('anon', 'public.evidence_events', 'INSERT') as anon_insert,
  has_table_privilege('anon', 'public.evidence_events', 'DELETE') as anon_delete,
  has_table_privilege('anon', 'public.evidence_events', 'TRUNCATE') as anon_truncate,
  has_table_privilege('authenticated', 'public.evidence_events', 'SELECT') as auth_select,
  has_table_privilege('authenticated', 'public.evidence_events', 'INSERT') as auth_insert
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'evidence_events';

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename = 'evidence_events';

select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name = 'evidence_events'
order by grantee, privilege_type;

select nspname, array_to_string(nspacl, ',') as schema_acl
from pg_namespace
where nspname = 'public';

select
  d.defaclrole::regrole::text as owner_role,
  d.defaclobjtype as obj_type,
  array_to_string(d.defaclacl, ',') as default_acl
from pg_default_acl d
left join pg_namespace n on n.oid = d.defaclnamespace
where n.nspname = 'public' or d.defaclnamespace = 0
order by 1, 2;


-- ============================================================================
-- STEP 2: EMERGENCY CONTAINMENT LOCKDOWN (SINGLE TRANSACTION)
-- Consistent with staging-migration-design.md Migration 1:
--   * Hardens postgres pg_default_acl (and best-effort supabase_admin / schema)
--   * Revokes ALL privileges (SELECT..TRUNCATE) from PUBLIC, anon, authenticated,
--     and excessive mutation grants from service_role on public.evidence_events
--   * Re-grants only SELECT, INSERT to service_role (zero UPDATE/DELETE/TRUNCATE)
--   * Enables RLS with explicit default-deny policy until Migration 1 deploys
--     candidate_id ownership & evidence_events_select_own
-- ============================================================================

begin;

-- 2a. Prevent newly created tables/functions/sequences from inheriting anon/authenticated defaults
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

-- 2b. Restrict schema public USAGE from PUBLIC & anon if current role owns public schema ACL
do $$
begin
  execute 'revoke usage on schema public from public, anon';
  execute 'grant usage on schema public to authenticated, service_role';
exception
  when insufficient_privilege then
    raise notice 'schema public ACL managed by pg_database_owner; table/function REVOKE ALL remains mandatory';
end $$;

-- 2c. Revoke ALL direct grants (including TRUNCATE/DELETE/UPDATE) from all API roles on public.evidence_events
revoke all on table public.evidence_events from public, anon, authenticated, service_role;

-- Service role retains SELECT/INSERT only (matches Migration 1 until ingest_validated_evidence_atomic deploys)
grant select, insert on table public.evidence_events to service_role;

-- 2d. Enable RLS with explicit deny-all policy (avoids both 0013_rls_disabled_in_public and 0008_rls_enabled_no_policy)
-- Note: Drop this policy when Migration 1 (staging-migration-design.md §2) adds candidate_id & evidence_events_select_own.
alter table public.evidence_events enable row level security;

drop policy if exists evidence_events_containment_deny_all on public.evidence_events;
create policy evidence_events_containment_deny_all
  on public.evidence_events
  for all
  to public
  using (false)
  with check (false);

commit;


-- ============================================================================
-- STEP 3: POST-CONTAINMENT VERIFICATION QUERIES (READ-ONLY)
-- Expected:
--   * relrowsecurity = true
--   * 0 rows for PUBLIC / anon / authenticated in role_table_grants
--   * Only SELECT, INSERT for service_role in role_table_grants
--   * Policy evidence_events_containment_deny_all present
--   * postgres pg_default_acl revoked for anon / authenticated
-- ============================================================================

select
  now() at time zone 'UTC' as verified_at_utc,
  (select count(*) from public.evidence_events) as evidence_events_rows;

select
  relname,
  relrowsecurity,
  relforcerowsecurity,
  array_to_string(relacl, ',') as table_acl,
  has_table_privilege('public', 'public.evidence_events', 'SELECT') as public_select,
  has_table_privilege('anon', 'public.evidence_events', 'SELECT') as anon_select,
  has_table_privilege('anon', 'public.evidence_events', 'INSERT') as anon_insert,
  has_table_privilege('anon', 'public.evidence_events', 'DELETE') as anon_delete,
  has_table_privilege('anon', 'public.evidence_events', 'TRUNCATE') as anon_truncate,
  has_table_privilege('authenticated', 'public.evidence_events', 'SELECT') as auth_select,
  has_table_privilege('authenticated', 'public.evidence_events', 'INSERT') as auth_insert
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'evidence_events';

select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename = 'evidence_events';

select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name = 'evidence_events'
order by grantee, privilege_type;

select
  d.defaclrole::regrole::text as owner_role,
  d.defaclobjtype as obj_type,
  array_to_string(d.defaclacl, ',') as default_acl
from pg_default_acl d
left join pg_namespace n on n.oid = d.defaclnamespace
where n.nspname = 'public' or d.defaclnamespace = 0
order by 1, 2;


-- ============================================================================
-- STEP 4: ROLLBACK SCRIPT (FOR ISOLATED STAGING / EMERGENCY RECOVERY ONLY)
-- SECURITY WARNING:
--   NEVER execute this rollback to re-grant anon/authenticated privileges on
--   any network-reachable database without an approved alternative control!
--   Normal progression replaces Step 2 cleanly via Migration 1 in
--   docs/avrl/staging-migration-design.md rather than rolling back containment.
-- ============================================================================

/*
begin;

drop policy if exists evidence_events_containment_deny_all on public.evidence_events;
alter table public.evidence_events disable row level security;

revoke all on table public.evidence_events from public, anon, authenticated, service_role;
grant select, insert, update, delete, truncate, references, trigger
  on table public.evidence_events to anon, authenticated, service_role;

do $$
begin
  execute 'grant usage on schema public to public, anon, authenticated, service_role';
exception
  when insufficient_privilege then
    raise notice 'schema public ACL managed by pg_database_owner';
end $$;

alter default privileges for role postgres in schema public
  grant select, insert, update, delete, truncate, references, trigger on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant execute on functions to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant select, update, usage on sequences to anon, authenticated, service_role;

commit;
*/
