# WorkFlow-Atlas — Member 1 Independent Live Infrastructure Verification & Acceptance Report

**Role:** Member 1 (Technical Lead, Independent Auditor & Final Acceptance Authority)  
**Target Supabase Project:** `avpyrhawufdxgzbnqfhd` (`WorkFlow-Atlas`, region `eu-west-1`, PostgreSQL `17.12` on `aarch64-unknown-linux-gnu`)  
**Audit Date & Window:** `2026-12-29T16:42:48Z` – `2026-12-29T16:44:50Z` (`2026-12-29 22:12–22:14 +05:30`)  
**Final Acceptance Decision:** **`REJECTED`**

---

## 1. Executive Decision

Live Supabase infrastructure for **WorkFlow-Atlas** (`avpyrhawufdxgzbnqfhd`) is **`REJECTED`** for live traffic, integration enablement, or migration acceptance.

Independent read-only inspection via authorized Supabase MCP access confirmed **6 `FAILED` checks** (including **critical security failures**), **3 `NOT VERIFIED` checks** (incomplete Auth principal, writer-exclusivity, and backup/restore evidence), and **1 `VERIFIED` check** (`LV-08` empty Storage baseline). Specifically:
1. `public.evidence_events` has **Row Level Security (`RLS`) disabled**, **0 policies**, **0 ownership columns** (`candidate_id`, `actor_id`, `inserted_at`), and **critical advisor error** `0013_rls_disabled_in_public`.
2. `anon` and `authenticated` roles hold **all 7 privileges** (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`) on `public.evidence_events`, and schema `public` `pg_default_acl` (for `postgres` and `supabase_admin`) automatically grants `ALL` on new tables, `EXECUTE` on new functions, and `rwU` on new sequences to `anon` and `authenticated`.
3. Required persistence tables (`crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`, `evidence_validation_results`), immutability triggers, and `public.create_evidence_proof_atomic(...)` **do not exist** in live PostgreSQL.
4. Although `public.evidence_events` currently holds `0` live rows, `pg_stat_user_tables` recorded `n_tup_ins = 5` and `n_tup_del = 5` (`n_dead_tup = 5`) while `anon` PostgREST writes remain open, so `AD-06` CDC/backfill waiver cannot be approved unconditionally yet.
5. `auth.users` has `0` provisioned users (`LV-05` unverified), `.env.local` lacks `SUPABASE_ANON_KEY` and signing keys (`M1-REG-10`), and Supabase platform backup/PITR retention, latest verified basebackup, restore test evidence, and operational recovery owner remain **`NOT VERIFIED`** (`LV-10`).

---

## 2. Environment and Evidence Provenance

| Artifact / Environment | Observed Identifier / State | Provenance & Notes |
| --- | --- | --- |
| **Local Workspace Repository** | `c:\Users\shlok\OneDrive\Desktop\incursion 27\WorkFlow-Atlas` | Branch `feature/crypto-integration`, HEAD `14ea22652f058a2f445a018fe503563e5f32662d`, clean working tree prior to this report. |
| **Database Schema Branch (`origin/feature/database-schema`)** | `c1da04b608e381390ebeb45901d7ff80ae38958c` (`reconciliation`, `2026-12-29 22:02:48 +0530`) | Advanced past previously reported `569913126c0ca957b43ce39ab7508b0cc63effa3`. Adds `docs/member-3-infrastructure-reconciliation.md` and `docs/member-3-resumption-handoff.md`. Still contains **0** SQL migrations in `supabase/migrations/`. |
| **Requested Member 3 Live Report (`docs/member-3-live-infrastructure-verification.md`)** | **MISSING (`NOT FOUND`)** | Absent from `feature/crypto-integration@14ea2265`, `origin/feature/database-schema@c1da04b6`, `WorkFlow-Atlas-crypto@85c19c4`, and local disk. Member 3's latest pushed docs (`c1da04b`) explicitly confirm no live database queries were executed by Member 3 (`member-3-infrastructure-reconciliation.md:11`, `member-3-resumption-handoff.md:5,25`). |
| **Member 1 Decision Register & Provisional Decisions** | [`docs/member-1-infrastructure-decision-register.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-infrastructure-decision-register.md), [`docs/provisional-architecture-decisions.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/provisional-architecture-decisions.md) | Defines `M1-REG-01`–`M1-REG-22`, `AD-01`–`AD-07`, and Section 6 read-only checklist. |
| **Live Supabase Project Evaluated** | Project ID `avpyrhawufdxgzbnqfhd` (`WorkFlow-Atlas`), `eu-west-1`, `ACTIVE_HEALTHY`, PostgreSQL `17.12.0.012`, `pg_engine 17`, `ga` | Authorized **read-only** access executed directly via `supabase_mcp` (`list_projects`, `get_project`, `list_branches`, `list_migrations`, `list_tables`, `list_extensions`, `get_advisors`, `get_issues`, `execute_sql`, `query_logs`). |
| **Local Runtime Env (`.env.local`, keys only)** | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` present; `SUPABASE_ANON_KEY`, `WORKFLOW_ATLAS_SIGNING_*` absent | Verified key names only; **zero** credential values inspected or disclosed. |

---

## 3. Independent Live Verification Results (`LV-01` – `LV-10`)

### `LV-01` — Migration History
- **Verification ID:** `LV-01`
- **Exact verification method or SQL query:** `supabase_mcp:list_migrations` + `execute_sql`:
  `SELECT count(*) AS total_migrations, count(DISTINCT version) AS distinct_versions, COALESCE(jsonb_agg(jsonb_build_object('version', version, 'name', name, 'statements', statements) ORDER BY version), '[]'::jsonb) AS rows FROM supabase_migrations.schema_migrations;`
- **Environment and project identifier:** Supabase `WorkFlow-Atlas` (`avpyrhawufdxgzbnqfhd`, `eu-west-1`, PostgreSQL `17.12`)
- **Timestamp and timezone:** `2026-12-29T16:44:25Z` (`2026-12-29 22:14:25 +05:30`)
- **Sanitized actual result:** `total_migrations = 1`, `distinct_versions = 1`: `20261227181308` (`create_evidence_events`), whose `statements` match `feature/crypto-integration:supabase/migrations/20261227181308_create_evidence_events.sql`. Zero duplicate/inconsistent versions in `schema_migrations`, **but** `origin/feature/database-schema@c1da04b6` has `0` migrations in `supabase/migrations/`, and all required Phase 1/2 migrations (`evidence_events` ownership/RLS, `pg_default_acl`, proof/key/disclosure/audit/validation tables, `create_evidence_proof_atomic`) are absent from live `schema_migrations`.
- **Evidence source:** Live `supabase_mcp:list_migrations` & `execute_sql` (`supabase_migrations.schema_migrations`) vs Git trees (`14ea2265`, `c1da04b6`).
- **Status:** **`FAILED`**
- **Security impact:** `HIGH` — Required schema hardening and security persistence migrations have not been promoted or applied.
- **Related `M1-REG` finding:** `M1-REG-01`, `M1-REG-02`, `M1-REG-04`, `M1-REG-18`
- **Required corrective action:** Reconcile `feature/database-schema` with `20261227181308` baseline, then author and apply reviewed Phase 1 migrations in `supabase/migrations/` following Project Lead lock on `AD-01`–`AD-07`.
- **Reviewer conclusion:** Single existing migration matches `20261227181308`, but live migration state fails decision-register readiness due to missing required security/persistence migrations and branch divergence.

---

### `LV-02` — Evidence Schema (`public.evidence_events` & Required Tables)
- **Verification ID:** `LV-02`
- **Exact verification method or SQL query:** `supabase_mcp:list_tables(schemas: ["public"], verbose: true)` + `execute_sql` querying `information_schema.tables`, `information_schema.columns`, `pg_constraint`, and `pg_indexes` on `public.evidence_events`.
- **Environment and project identifier:** Supabase `WorkFlow-Atlas` (`avpyrhawufdxgzbnqfhd`, `eu-west-1`, PostgreSQL `17.12`)
- **Timestamp and timezone:** `2026-12-29T16:43:31.861687Z` (`2026-12-29 22:13:31 +05:30`)
- **Sanitized actual result:** Exactly `1` table in `public`: `evidence_events` with `9` NOT NULL columns (`id uuid DEFAULT gen_random_uuid()`, `persona`, `event_type`, `title`, `description`, `timestamp timestamptz`, `duration_minutes int4`, `source`, `evidence_reference`), `1` PK (`evidence_events_pkey`), `7` `CHECK` constraints, `0` foreign keys, `0` extra unique constraints, and `2` indexes (`evidence_events_pkey`, `evidence_events_timestamp_id_idx`). **Absent:** `candidate_id uuid`, `actor_id uuid`, `inserted_at timestamptz`, `auth.users(id)` FKs, parity `CHECK`, `(candidate_id, timestamp DESC, id DESC)` index, and all 6 proof/key/disclosure/audit/validation tables (`crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`, `evidence_validation_results`).
- **Evidence source:** Live `execute_sql` (`information_schema` & `pg_catalog`) + `list_tables`.
- **Status:** **`FAILED`**
- **Security impact:** `CRITICAL` — Database cannot enforce tenant ownership or store proofs, disclosures, audit logs, or validation records.
- **Related `M1-REG` finding:** `M1-REG-01`, `M1-REG-02`, `M1-REG-04`, `M1-REG-14`
- **Required corrective action:** Add `candidate_id`, `actor_id`, `inserted_at`, `ON DELETE RESTRICT` FKs, parity `CHECK`, and composite candidate history index to `public.evidence_events`, and deploy approved proof/key/disclosure/audit/validation tables.
- **Reviewer conclusion:** Fails required ownership and persistence schema criteria.

---

### `LV-03` — RLS and Policies
- **Verification ID:** `LV-03`
- **Exact verification method or SQL query:** `supabase_mcp:get_advisors(type: "security")` + `get_issues(type: "all", severity: "info")` + `execute_sql` querying `pg_class` (`relrowsecurity`, `relforcerowsecurity`) and `pg_policies` for schemas `public` and `storage`.
- **Environment and project identifier:** Supabase `WorkFlow-Atlas` (`avpyrhawufdxgzbnqfhd`, `eu-west-1`, PostgreSQL `17.12`)
- **Timestamp and timezone:** `2026-12-29T16:42:48.589Z` – `16:43:31.861687Z` (`22:12–22:13 +05:30`)
- **Sanitized actual result:** `public.evidence_events` (`owner: postgres`) has **`relrowsecurity = false`** and **`relforcerowsecurity = false`**. `pg_policies` across both `public` and `storage` is empty (`[]` — `0` policies). `get_advisors(type: "security")` and `get_issues` report **critical/ERROR** finding `rls_disabled_in_public` (`lint: 0013_rls_disabled_in_public`) on `public.evidence_events`. (`storage.*` tables have `relrowsecurity = true`, `relforcerowsecurity = false`, `0` user policies.)
- **Evidence source:** Live `get_advisors`, `get_issues`, and `execute_sql` (`pg_class`, `pg_policies`).
- **Status:** **`FAILED`**
- **Security impact:** `CRITICAL` — Any unauthenticated holder of the Supabase project URL + anon key can read, mutate, or truncate `public.evidence_events` directly via PostgREST.
- **Related `M1-REG` finding:** `M1-REG-01`, `M1-REG-02`, `M1-REG-03`
- **Required corrective action:** Apply coordinated ownership + RLS migration (`ENABLE ROW LEVEL SECURITY`, candidate/disclosed-employer policies excluding `NULL`), revoke `anon`/`authenticated` excess privileges, and update `/api/evidence*` to use user-scoped JWT clients rather than unscoped `service_role`. Do not enable RLS alone without compatible policies and server handlers.
- **Reviewer conclusion:** Confirmed CRITICAL security failure; blocks all live API reads/writes.

---

### `LV-04` — Grants and Default Privileges
- **Verification ID:** `LV-04`
- **Exact verification method or SQL query:** `execute_sql` querying `information_schema.role_table_grants`, `information_schema.routine_privileges`, `pg_namespace.nspacl`, `pg_default_acl`, `pg_class.relacl`, `has_table_privilege(...)` for `public`/`anon`/`authenticated`/`service_role`, and `pg_roles` (`rolbypassrls`, `rolsuper`).
- **Environment and project identifier:** Supabase `WorkFlow-Atlas` (`avpyrhawufdxgzbnqfhd`, `eu-west-1`, PostgreSQL `17.12`)
- **Timestamp and timezone:** `2026-12-29T16:43:35Z` – `16:44:00Z` (`22:13–22:14 +05:30`)
- **Sanitized actual result:**
  - `public.evidence_events` `relacl`: `{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}`. `anon` and `authenticated` hold `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, and `TRIGGER` (`has_table_privilege('anon', 'public.evidence_events', 'DELETE'/'TRUNCATE') = true`; direct `PUBLIC` privilege = `false`).
  - `pg_namespace` `public` (`owner: pg_database_owner`): `acl = {pg_database_owner=UC/pg_database_owner,=U/pg_database_owner,postgres=U/pg_database_owner,anon=U/pg_database_owner,authenticated=U/pg_database_owner,service_role=U/pg_database_owner}` (`PUBLIC` holds schema `USAGE`).
  - `pg_default_acl` in schema `public` (both `postgres` and `supabase_admin`): automatically grants `arwdDxtm` (`ALL`) on new tables (`r`), `X` (`EXECUTE`) on functions (`f`), and `rwU` on sequences (`S`) to `anon` and `authenticated`.
  - `public_routine_grants = []`; `pg_roles` confirms `service_role` has `rolbypassrls = true` (`anon` and `authenticated` have `rolbypassrls = false`).
- **Evidence source:** Live `execute_sql` (`information_schema` & `pg_catalog`).
- **Status:** **`FAILED`**
- **Security impact:** `CRITICAL` — `anon` holds full destructive table privileges (`DELETE`, `TRUNCATE`, `UPDATE`, `TRIGGER`), and any future table/function created in `public` without explicit `REVOKE ALL` or `ALTER DEFAULT PRIVILEGES` auto-exposes to `anon` and `authenticated`.
- **Related `M1-REG` finding:** `M1-REG-02`, `M1-REG-04`, `M1-REG-18`
- **Required corrective action:** Execute `ALTER DEFAULT PRIVILEGES` for `postgres` (and `supabase_admin` where permitted) in schema `public` revoking default table/function/sequence privileges from `PUBLIC, anon, authenticated`; explicitly `REVOKE ALL ... FROM PUBLIC, anon, authenticated` in every table/function migration; grant only minimal `SELECT` / `INSERT` / `EXECUTE` required by verified RLS and server boundaries.
- **Reviewer conclusion:** Confirmed CRITICAL privilege and default-ACL failure.

---

### `LV-05` — Auth Identity and Role Compatibility
- **Verification ID:** `LV-05`
- **Exact verification method or SQL query:** `execute_sql` querying `auth.users` column type + sanitized aggregate counts (`total_users`, `has_app_role`, `has_app_roles`, `has_user_role`, `distinct_app_roles`) and `pg_constraint` on `auth.users` (zero PII/emails queried).
- **Environment and project identifier:** Supabase `WorkFlow-Atlas` (`avpyrhawufdxgzbnqfhd`, `eu-west-1`, PostgreSQL `17.12`)
- **Timestamp and timezone:** `2026-12-29T16:43:35Z` (`2026-12-29 22:13:35 +05:30`)
- **Sanitized actual result:** `auth.users.id` is `uuid` (`users_pkey` PK). However, `auth.users` has **`total_users = 0`**, `has_app_role = 0`, `has_app_roles = 0`, `has_user_role = 0`, `distinct_app_roles = []` (and `auth.instances` / `auth.sessions` / `auth.identities` all have `0` rows). Additionally, `.env.local` lacks `SUPABASE_ANON_KEY`, and `lib/auth/authenticator.ts:13-19` still contains the unpatched `"candidate"` fallback pending `AD-04` remediation.
- **Evidence source:** Live `execute_sql` (`auth.users` aggregate, `information_schema.columns`) & `list_tables` (`auth` schema) + `.env.local` key check.
- **Status:** **`NOT VERIFIED`**
- **Security impact:** `HIGH` — Live `app_metadata.role` JWT claims (`candidate` / `employer` / `reviewer`), absence of `app_metadata.roles[]`, and end-to-end fail-closed `/auth/v1/user` verification cannot be tested with zero Auth users and missing `SUPABASE_ANON_KEY`.
- **Related `M1-REG` finding:** `M1-REG-10`, `M1-REG-11`, `M1-REG-22`, `AD-04`
- **Required corrective action:** Patch `resolveServerRole` (`AD-04`) to fail closed (`403`) on missing/unknown roles, provision `SUPABASE_ANON_KEY`, seed test Auth users with server-controlled `app_metadata.role`, and verify JWT extraction live against `/auth/v1/user`.
- **Reviewer conclusion:** `auth.users.id` UUID compatibility confirmed, but live role-claim behavior remains **`NOT VERIFIED`** due to `0` provisioned Auth users.

---

### `LV-06` — Persistence and Immutability
- **Verification ID:** `LV-06`
- **Exact verification method or SQL query:** `execute_sql` querying `pg_trigger` (`NOT tgisinternal`), `pg_constraint` (`contype = 'f'`), and `pg_proc` in schema `public`, cross-referenced with `LV-02` and `LV-04`.
- **Environment and project identifier:** Supabase `WorkFlow-Atlas` (`avpyrhawufdxgzbnqfhd`, `eu-west-1`, PostgreSQL `17.12`)
- **Timestamp and timezone:** `2026-12-29T16:43:48.253059Z` (`2026-12-29 22:13:48 +05:30`)
- **Sanitized actual result:** `public_triggers = []` (`0`), `public_foreign_keys = []` (`0`), `public_functions = []` (`0`). Tables `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`, `crypto_signing_keys`, and `evidence_validation_results` do not exist. `anon` and `authenticated` currently hold `UPDATE`, `DELETE`, and `TRUNCATE` privileges on `public.evidence_events`.
- **Evidence source:** Live `execute_sql` (`pg_trigger`, `pg_constraint`, `pg_proc`, `role_table_grants`).
- **Status:** **`FAILED`**
- **Security impact:** `CRITICAL` — Zero database-enforced immutability protections, zero `ON DELETE RESTRICT` integrity constraints, and unrestricted table mutation grants exist on `public.evidence_events`.
- **Related `M1-REG` finding:** `M1-REG-04`, `M1-REG-08`, `M1-REG-09`, `M1-REG-18`, `AD-01`, `AD-02`
- **Required corrective action:** Revoke mutation grants (`UPDATE`/`DELETE`/`TRUNCATE`) on `evidence_events`, deploy proof/item/disclosure/audit/validation schemas with `ON DELETE RESTRICT` FKs and `BEFORE UPDATE OR DELETE` immutability triggers (`proof_audit_events`, `evidence_validation_results`), and enforce `AD-01` validation-before-ingestion linkage.
- **Reviewer conclusion:** Live persistence and immutability checks fail completely.

---

### `LV-07` — Existing Data and Replication
- **Verification ID:** `LV-07`
- **Exact verification method or SQL query:** `execute_sql` querying `count(*)` on `public.evidence_events`, `pg_stat_user_tables`, `pg_replication_slots`, `pg_publication`, `pg_publication_tables`, `pg_stat_replication`, `pg_stat_activity` aggregate, and `pg_settings` (`wal_level`, `max_replication_slots`, `max_wal_senders`, `max_slot_wal_keep_size`, `wal_keep_size`), plus `query_logs` (`select distinct source, count(*) from logs`).
- **Environment and project identifier:** Supabase `WorkFlow-Atlas` (`avpyrhawufdxgzbnqfhd`, `eu-west-1`, PostgreSQL `17.12`)
- **Timestamp and timezone:** `2026-12-29T16:43:48.253059Z` (`2026-12-29 22:13:48 +05:30`)
- **Sanitized actual result:**
  - `evidence_events_count = 0`, `n_live_tup = 0`, **but `pg_stat_user_tables` records `n_tup_ins = 5`, `n_tup_del = 5`, `n_dead_tup = 5`, `n_tup_upd = 0`** (5 prior inserts and 5 prior deletes occurred before this audit).
  - `wal_level = logical`, `max_replication_slots = 5`, `max_wal_senders = 5`, `max_slot_wal_keep_size = 512 MB`, `wal_keep_size = 0 MB`.
  - `replication_slots = []` (`0` active/inactive slots), `stat_replication_count = 0`, `publications = [{"pubname": "supabase_realtime", "puballtables": false, ...}]`, `publication_tables = []`.
  - `active_connections_summary` shows idle `PostgREST 17.2` (`authenticator`), `mgmt-api` (`postgres`), `pg_net 0.20.4`, `pg_cron scheduler`, `pgbouncer`, `postgres_exporter`. Unified `logs` (`24h` window) holds `pgbouncer_logs` (`72`) and `postgres_logs` (`12`) only (`edge_logs` absent, so the origin of the `5` prior inserts/deletes cannot be attributed from logs).
- **Evidence source:** Live `execute_sql` (`pg_stat_user_tables`, `pg_replication_slots`, `pg_publication`, `pg_settings`, `pg_stat_activity`) & `query_logs`.
- **Status:** **`NOT VERIFIED`**
- **Security impact:** `MEDIUM` — Current table is empty (`0` live rows) and no replication slots exist, **but** prior `5` inserts / `5` deletes and active open `anon` PostgREST write permissions prevent proving single-writer exclusivity.
- **Related `M1-REG` finding:** `M1-REG-02`, `M1-REG-15`, `M1-REG-22`, `AD-06`
- **Required corrective action:** **Do NOT unconditionally waive `AD-06` backfill/write-barrier checks yet.** Revoke `anon`/`authenticated` write grants (`LV-04`) first, enforce an explicit cutover write barrier / maintenance lock immediately before Phase 1 DDL, and re-verify `count(*) = 0` (`n_live_tup = 0`) at cutover time (activating snapshot/backfill reconciliation if any rows exist).
- **Reviewer conclusion:** Point-in-time `0` live rows and `0` replication slots observed, but historical `5` inserts/`5` deletes + open `anon` access leave single-writer exclusivity **`NOT VERIFIED`**.

---

### `LV-08` — Storage
- **Verification ID:** `LV-08`
- **Exact verification method or SQL query:** `supabase_mcp:list_tables(schemas: ["storage"], verbose: true)` + `execute_sql` querying `storage.buckets`, `count(*) FROM storage.objects`, `pg_class` (`relrowsecurity`, `relforcerowsecurity`), `pg_policies`, and `role_table_grants` on `storage.buckets` / `storage.objects`.
- **Environment and project identifier:** Supabase `WorkFlow-Atlas` (`avpyrhawufdxgzbnqfhd`, `eu-west-1`, PostgreSQL `17.12`)
- **Timestamp and timezone:** `2026-12-29T16:43:31Z` – `16:43:48Z` (`22:13 +05:30`)
- **Sanitized actual result:** `storage.buckets = []` (`0` buckets), `storage_objects_count = 0`. All 10 `storage.*` tables have `relrowsecurity = true` (`relforcerowsecurity = false`) and `0` user policies (`pg_policies = []` -> default deny for `anon`/`authenticated` via RLS, even though underlying table grants include `anon`/`authenticated`).
- **Evidence source:** Live `execute_sql` (`storage.buckets`, `storage.objects`, `pg_class`, `pg_policies`, `role_table_grants`) & `list_tables`.
- **Status:** **`VERIFIED`**
- **Security impact:** `LOW` (for `AD-06` metadata-only MVP; would escalate to `HIGH` if buckets are created without policies/revocations).
- **Related `M1-REG` finding:** `M1-REG-16`, `AD-06`
- **Required corrective action:** Keep `storage.buckets` at `0` for metadata-only MVP (`AD-06`); retain `M1-REG-16` gate requiring private bucket config, explicit Storage RLS, `evidence_files`, `file_removal_jobs`, and §7/§9 deletion verification before any future binary upload feature.
- **Reviewer conclusion:** Live Storage state satisfies `AD-06` metadata-only MVP preconditions.

---

### `LV-09` — Security-Definer Functions and Atomic RPC
- **Verification ID:** `LV-09`
- **Exact verification method or SQL query:** `execute_sql` querying `pg_proc` (`proname`, `prosecdef`, `proconfig`, `proacl`, `proowner`) across `public` and all non-system schemas (`pg_namespace`).
- **Environment and project identifier:** Supabase `WorkFlow-Atlas` (`avpyrhawufdxgzbnqfhd`, `eu-west-1`, PostgreSQL `17.12`)
- **Timestamp and timezone:** `2026-12-29T16:43:48Z` – `16:44:00Z` (`22:13–22:14 +05:30`)
- **Sanitized actual result:** `public_functions = []` (`0` functions in `public`). `public.create_evidence_proof_atomic(...)` does not exist. Only non-system `SECURITY DEFINER` function outside Supabase internal schemas (`auth`, `storage`, `vault`, `extensions`, `pgsodium`, `realtime`, `graphql*`, `supabase_*`) is `pgbouncer.get_auth` (`owner: supabase_admin`, `config: ["search_path=\"\""]`).
- **Evidence source:** Live `execute_sql` (`pg_proc`, `pg_namespace`).
- **Status:** **`FAILED`**
- **Security impact:** `HIGH` — Atomic proof/item persistence, `pg_advisory_xact_lock` idempotency serialization, and server-side ownership/key-status RPC invariants are completely absent in live DB.
- **Related `M1-REG` finding:** `M1-REG-04`, `M1-REG-07`, `M1-REG-08`, `AD-03`
- **Required corrective action:** Remediate `create_evidence_proof_atomic` (`AD-03` alias key tracking + `AD-01` validation check), deploy with `SECURITY DEFINER`, `SET search_path = pg_catalog, public`, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, and `GRANT EXECUTE ... TO service_role`, and switch `lib/proof/runtime.ts` to `SupabaseAtomicProofRepository`.
- **Reviewer conclusion:** Fails required atomic RPC persistence check.

---

### `LV-10` — Backup and Rollback
- **Verification ID:** `LV-10`
- **Exact verification method or SQL query:** `supabase_mcp:get_project`, `list_branches`, `execute_sql` querying `version()`, `pg_settings` (`archive_mode`, `archive_timeout`, `wal_level`, `max_wal_size`, `min_wal_size`), `pg_stat_archiver`, and `query_logs` (`postgres_logs`).
- **Environment and project identifier:** Supabase `WorkFlow-Atlas` (`avpyrhawufdxgzbnqfhd`, `eu-west-1`, PostgreSQL `17.12`)
- **Timestamp and timezone:** `2026-12-29T16:43:48Z` – `16:44:00Z` (`22:13–22:14 +05:30`)
- **Sanitized actual result:**
  - **Observed WAL/checkpoint settings:** `archive_mode = on`, `archive_timeout = 120s`; `pg_stat_archiver` reports `archived_count = 28`, `failed_count = 0`, `last_archived_wal = "00000001000000000000001E"`, `last_archived_time = "2026-12-29T12:39:53.377874+00:00"` (`stats_reset: 2026-12-21T17:46:25Z`); `postgres_logs` records routine `checkpoint complete` entries (`2026-12-29T12:39:44Z`); `list_branches` returns `[]`.
  - **Missing evidence:** Neither `supabase_mcp` nor PostgreSQL catalogs disclose Supabase platform backup schedule, PITR availability/tier, backup retention window, latest successful physical basebackup verification, **tested restore rehearsal evidence**, or designated operational recovery owner. Migration rollback scripts for Phase 2 have also not been rehearsed in staging.
- **Evidence source:** Live `get_project`, `list_branches`, `execute_sql` (`pg_stat_archiver`, `pg_settings`), `query_logs` (`postgres_logs`).
- **Status:** **`NOT VERIFIED`**
- **Security impact:** `HIGH` — WAL archiving (`archive_mode = on`) is **not** proof of PITR/backup retention or a successful restore; proceeding without verified restore and rollback rehearsal risks unrecoverable migration/data loss.
- **Related `M1-REG` finding:** `M1-REG-15`, `M1-REG-22`
- **Required corrective action:** Project Owner / Ops must inspect and record Supabase Dashboard backup & PITR settings, retention duration, latest verified basebackup status, designated recovery owner, and staging restore + DDL rollback rehearsal outputs (`§10` gate).
- **Reviewer conclusion:** **`NOT VERIFIED`** — WAL archiver activity observed, but backup retention, PITR status, restore capability, and rollback readiness remain unverified.

---

## 4. Evidence References Summary

- **Live MCP calls (`2026-12-29T16:42Z–16:44Z`):** `list_projects`, `get_project(avpyrhawufdxgzbnqfhd)`, `list_branches`, `list_migrations`, `list_tables`, `list_extensions`, `get_advisors(security)`, `get_issues(all, info)`, `execute_sql` (`lv_01_02_03`, `lv_04_05`, `lv_06_07_08_09_10`, `extra_checks`, `extra_catalog`, `lv_01_detail`), `query_logs`.
- **Repository files inspected:** [`supabase/migrations/20261227181308_create_evidence_events.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/supabase/migrations/20261227181308_create_evidence_events.sql), [`docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql), [`docs/member-1-infrastructure-decision-register.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-infrastructure-decision-register.md), [`docs/provisional-architecture-decisions.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/provisional-architecture-decisions.md), `c1da04b:docs/member-3-infrastructure-reconciliation.md`, `c1da04b:docs/member-3-resumption-handoff.md`.

---

## 5. Confirmed Failures Summary (`6` Failed Checks)

1. **`LV-03` (`CRITICAL`):** `public.evidence_events` has `relrowsecurity = false`, `0` policies, and active `rls_disabled_in_public` critical lint (`0013_rls_disabled_in_public`).
2. **`LV-04` (`CRITICAL`):** `anon` and `authenticated` hold `DELETE`/`INSERT`/`UPDATE`/`TRUNCATE`/`SELECT`/`REFERENCES`/`TRIGGER` on `public.evidence_events`, and `pg_default_acl` in `public` auto-grants `ALL` on tables, `X` on functions, and `rwU` on sequences to `anon`/`authenticated`.
3. **`LV-02` (`CRITICAL`):** `public.evidence_events` lacks `candidate_id`, `actor_id`, `inserted_at`, `auth.users` FKs, parity `CHECK`, and candidate history index; all 6 required proof/key/disclosure/audit/validation tables are absent.
4. **`LV-06` (`CRITICAL`):** Zero immutability triggers, zero foreign keys, and unrestricted mutation grants in `public`.
5. **`LV-01` (`HIGH`):** Live `schema_migrations` contains only `20261227181308`, missing all Phase 1/2 security and persistence migrations, while `feature/database-schema@c1da04b6` lacks even `20261227181308`.
6. **`LV-09` (`HIGH`):** `public.create_evidence_proof_atomic(...)` does not exist (`0` functions in `public`).

---

## 6. Unverified Conditions Summary (`3` Checks + Missing Deliverable)

1. **Missing deliverable:** `docs/member-3-live-infrastructure-verification.md` does not exist on `feature/crypto-integration`, `origin/feature/database-schema@c1da04b6`, or local disk.
2. **`LV-05` (`NOT VERIFIED`):** `auth.users` has `0` rows (`has_app_role = 0`), `.env.local` lacks `SUPABASE_ANON_KEY`, and `resolveServerRole` still falls back to `"candidate"` (`M1-REG-11`).
3. **`LV-07` (`NOT VERIFIED`):** `public.evidence_events` has `0` live rows and `0` replication slots, **but** `pg_stat_user_tables` proves `5` historical inserts and `5` deletes (`n_dead_tup = 5`) while `anon` PostgREST writes remain open (`edge_logs` absent). Single-writer exclusivity is not established.
4. **`LV-10` (`NOT VERIFIED`):** Platform backup schedule, PITR availability, backup retention, latest verified physical backup, restore rehearsal proof, recovery owner, and Phase 2 DDL rollback rehearsal are not verifiable via `supabase_mcp` or SQL.

---

## 7. `M1-REG` Disposition Mapping

| `M1-REG` ID | Live Verification Impact | Updated Disposition |
| --- | --- | --- |
| **`M1-REG-02`** | `LV-01`–`LV-04`, `LV-06`, `LV-08`, `LV-09` directly verified live RLS disabled (`0013_rls_disabled_in_public`), `anon`/`authenticated` `ALL` privileges, permissive `pg_default_acl`, `0` functions, `0` buckets | **`VERIFIED` -> `ACCEPTED`** (upgraded from `NOT VERIFIED` / `NEEDS EVIDENCE` to confirmed live `CRITICAL` blocker) |
| **`M1-REG-01`, `M1-REG-04`, `M1-REG-08`, `M1-REG-09`, `M1-REG-14`, `M1-REG-18`** | Confirmed unapplied in live DB (`LV-01`, `LV-02`, `LV-06`, `LV-09`) | **`ACCEPTED`** (binding blockers unchanged) |
| **`M1-REG-03`, `M1-REG-07`, `M1-REG-10`, `M1-REG-11`, `M1-REG-12`, `M1-REG-17`, `M1-REG-20`, `M1-REG-21`** | Code/env gaps remain active alongside missing `SUPABASE_ANON_KEY` and `0` `auth.users` (`LV-05`) | **`ACCEPTED`** (binding blockers unchanged) |
| **`M1-REG-15`** | `LV-07` confirms `0` live rows & `0` slots **now**, but `5` historical inserts/deletes + open `anon` writes keep single-writer exclusivity unverified | **`DEFERRED`** conditionally (requires cutover write barrier + re-verified `0`-row gate before skipping CDC backfill) |
| **`M1-REG-16`** | `LV-08` verified `0` buckets / `0` objects with RLS enabled (`0` policies) | **`DEFERRED`** (MVP Storage state verified empty; remains gated before binary uploads) |
| **`M1-REG-13`** | Post-MVP hardening (`KMS`, `server-only`, rate limits, org grants) | **`DEFERRED`** (unchanged) |
| **`M1-REG-22`** | `LV-05` (`0` Auth users), `LV-07` (writer exclusivity), `LV-10` (backup/PITR/restore/owner), and post-migration RLS/concurrency/E2E remain unverified | **`NOT VERIFIED` -> `NEEDS EVIDENCE`** |
| **`M1-REG-05`, `M1-REG-06`, `M1-REG-19`** | Repo code / reconciled claims unchanged | **`REJECTED`** (unchanged) |

---

## 8. `AD-01` – `AD-07` Implications

- **`AD-01` / `AD-02` / `AD-03`:** Cannot be tested or deployed live because `public.evidence_events` lacks ownership (`LV-02`), `evidence_validation_results` and `create_evidence_proof_atomic` do not exist (`LV-02`, `LV-09`), and `pg_default_acl` must be locked down first (`LV-04`).
- **`AD-04` / `AD-05`:** Cannot be verified live until `.env.local` has `SUPABASE_ANON_KEY`, `resolveServerRole` removes its `"candidate"` default, `auth.users` is seeded (`LV-05`), and `/api/evidence*` + `/api/proofs*` implement non-enumerating `404` + RLS enforcement.
- **`AD-06`:** Storage emptiness (`LV-08`) supports metadata-only MVP, **however `AD-06` CDC/backfill deferral is NOT unconditionally cleared** until `anon` writes are revoked (`LV-04`), a pre-migration write barrier is enforced, and `count(*) = 0` is re-confirmed immediately before Phase 1 DDL (`LV-07`).
- **`AD-07`:** Cross-branch code, Vitest, and error-envelope locks remain unblocked by live DB except that live API verification stays gated on Phase 1 migrations.

---

## 9. Security Risks

1. **Public PostgREST Data/Mutation Exposure (`CRITICAL`):** Anonymous clients with the public project URL/anon key can currently read, insert, update, delete, and truncate `public.evidence_events` (`LV-03`, `LV-04`), and `n_tup_ins = 5` / `n_tup_del = 5` (`LV-07`) proves prior table writes/deletes occurred.
2. **Future Migration Exposure via `pg_default_acl` (`CRITICAL`):** Any table or function created in `public` without fixing `pg_default_acl` and revoking `PUBLIC, anon, authenticated` immediately exposes itself to PostgREST (`LV-04`).
3. **Unauthenticated Service-Role API Bypass (`CRITICAL`):** Even after RLS is enabled, `/api/evidence*` (`M1-REG-03`) bypasses RLS via `SUPABASE_SERVICE_ROLE_KEY`.
4. **Privilege Escalation Fallback (`HIGH`):** Unpatched `resolveServerRole` (`M1-REG-11`) promotes accounts missing `app_metadata.role` to `"candidate"`.
5. **Unverified Recovery & Rollback (`HIGH`):** No verified platform backup/PITR/restore rehearsal or recovery owner exists (`LV-10`).

---

## 10. Required Corrective Actions (Ordered)

1. **Lock Remaining `AD-01`–`AD-07` Technical Details (Member 1 / Project Lead):** Finalize UUID minting & immutability linking (`AD-01`), `422` replay status & `request_digest` inputs (`AD-03`), `AuthResult` `403` (`AD-04`), `404` updates in `orchestrator.ts` (`AD-05`), and `{ data }` validation envelope & exact filenames (`AD-07`).
2. **Confirm Backup/PITR, Restore & Recovery Owner (`LV-10` — Project Owner / Infra Ops):** Inspect Supabase Dashboard backup/PITR/retention settings, record latest verified basebackup + restore test evidence, and assign operational recovery owner.
3. **Reconcile `feature/database-schema` & Author Phase 1 Migrations (Member 3 + Security Reviewer, only after authorization):** Sync `20261227181308`, enforce write-barrier & re-verify `0` rows (`LV-07`), harden `pg_default_acl` + `evidence_events` ownership/RLS (`M1-REG-01`, `LV-03`, `LV-04`), promote hardened `20261229000000` atomic proof/disclosure/audit DDL (`M1-REG-08`, `M1-REG-09`, `LV-09`), and create reconciled `evidence_validation_results` DDL (`M1-REG-18`, `AD-02`).
4. **Provision `.env.local` Credentials & Seed Test Principals (Infra Ops / Member 3):** Supply `SUPABASE_ANON_KEY`, server Ed25519 signing env vars, `crypto_signing_keys` row, and Auth accounts with explicit `app_metadata.role` (`LV-05`).
5. **Remediate Member 1 & Unpause Member 2 (only after steps 1–4):** Harden `/api/evidence*`, `authenticator.ts`, `runtime.ts` (`SupabaseAtomicProofRepository`), and `orchestrator.ts` (`AD-05`); authorize Member 2 to execute [`docs/member-2-corrective-implementation-specification.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-2-corrective-implementation-specification.md); then reconcile Member 4 (`ccd1fc6`) and re-run `LV-01`–`LV-10` + E2E RLS/concurrency suite before enabling `NEXT_PUBLIC_EVIDENCE_API_READS=true`.

---

## 11. Named Responsibility Owners (Where Known)

- **Member 1 (Technical Lead / Crypto & Integration Owner — Shlok Thakur):** Decision locks (`AD-01`–`AD-07`), Evidence/Proof/Auth backend remediation, final acceptance authority.
- **Member 3 (Database / Schema Owner — `Samarth-Kathar`):** Read-only `LV-10` dashboard backup evidence follow-up, Phase 1 SQL migrations, RLS/grants/default-ACL verification (post-authorization).
- **Member 2 (Validation Owner — `sahildharamkar746-stack`, currently PAUSED):** Corrective implementation per `docs/member-2-corrective-implementation-specification.md` once unpaused.
- **Member 4 (Frontend Owner — `VINI13-GIT`):** `ccd1fc6` API client/Bearer/error-parser alignment after backend convergence.
- **Infrastructure / Project Owner (Unassigned / Pending Designation):** Supabase Dashboard backup/PITR/restore confirmation (`LV-10`), `.env.local` `SUPABASE_ANON_KEY` & signing key custody (`M1-REG-10`), and Auth user role provisioning (`LV-05`).

---

## 12. Final Acceptance Status

### **`REJECTED`**

Live Supabase project `avpyrhawufdxgzbnqfhd` fails critical RLS (`LV-03`), privilege/default-ACL (`LV-04`), ownership/schema (`LV-02`), persistence/immutability (`LV-06`), migration-history (`LV-01`), and atomic RPC (`LV-09`) gates, while Auth principal validation (`LV-05`), writer exclusivity (`LV-07`), and backup/restore/rollback readiness (`LV-10`) remain `NOT VERIFIED`.

---

## 13. Explicit Authorization Boundaries

- **Member 2 remains `PAUSED`** — zero validation edits or commits authorized.
- **Member 3 remains `READ-ONLY`** — no migration implementation or execution is authorized until `AD-01`–`AD-07` technical locks, `LV-10` backup confirmation, and explicit Project Lead migration authorization are recorded.
- **No merges, cherry-picks, or pushes** are authorized; the merge prohibition to `main` remains in force.
- **No modifications** to the 6 frozen Layer 1 crypto files (`85c19c4`).
- **`NEXT_PUBLIC_EVIDENCE_API_READS` MUST remain `false`**; production deployment is strictly prohibited.
