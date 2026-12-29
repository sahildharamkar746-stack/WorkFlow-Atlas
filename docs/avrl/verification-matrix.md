# AVRL — Live & Codebase Verification Matrix

**Cycle:** `Cycle 002` (`2026-12-29T16:59:11Z`)

---

## 1. Live Infrastructure Verification (`LV-01` – `LV-10`, Supabase `avpyrhawufdxgzbnqfhd`)

| ID | Check | Latest Evidence Source (Timestamp UTC) | Cycle 002 Observed Result | Status | Related Findings |
| --- | --- | --- | --- | --- | --- |
| `LV-01` | Migration history | Cycle 001 `list_migrations` & `schema_migrations` (`16:44Z`); no DDL executed since | `1` row (`20261227181308_create_evidence_events`), Phase 1–3 migrations absent; `c1da04b` has `0` migrations | **`FAILED`** | `AVRL-F07` |
| `LV-02` | Evidence schema | Cycle 001 `list_tables`, `information_schema.columns`, `pg_constraint` (`16:43Z`) | `public.evidence_events` lacks `candidate_id`, `actor_id`, `payload_digest`, `validation_id`, `inserted_at`, FKs, candidate index; 6 tables missing | **`FAILED`** | `AVRL-F04`, `AVRL-F05` |
| `LV-03` | RLS and policies | Cycle 002 `get_advisors(security)` (`16:58:53Z`) & `execute_sql` `pg_class` (`16:59:11Z`) | `relrowsecurity = false`, `relforcerowsecurity = false`, `0` policies, active critical lint `0013_rls_disabled_in_public` | **`FAILED`** | `AVRL-F01` |
| `LV-04` | Grants & default privileges | Cycle 002 `execute_sql` `role_table_grants` & `pg_default_acl` (`16:59:11Z`) | `anon` & `authenticated` still hold all 7 grants (`SELECT..TRUNCATE`) on `evidence_events`; `postgres` & `supabase_admin` `pg_default_acl` auto-grants `ALL`/`X`/`rwU` to `anon`/`authenticated` | **`FAILED`** | `AVRL-F02`, `AVRL-F25` |
| `LV-05` | Auth metadata & roles | Cycle 002 `execute_sql` `auth.users` (`16:59:11Z`) + `.env.local` / `lib/auth/authenticator.ts` inspection | `total_auth_users = 0`, `users_with_app_role = 0`, `users_with_app_roles_arr = 0`; `.env.local` lacks `SUPABASE_ANON_KEY`; `resolveServerRole` fallback unpatched pending Wave 3 | **`NOT VERIFIED`** | `AVRL-F09`, `AVRL-F15` |
| `LV-06` | Persistence & immutability | Cycle 001 `pg_trigger`, `pg_constraint`, `pg_proc` (`16:43Z`) + Cycle 002 `role_table_grants` (`16:59:11Z`) | `0` triggers, `0` FKs, `0` audit/validation/proof tables; `UPDATE`/`DELETE`/`TRUNCATE` granted to `anon`/`authenticated` | **`FAILED`** | `AVRL-F05` |
| `LV-07` | Existing data & replication | Cycle 002 `execute_sql` (`16:59:11Z`) & `query_logs` (`16:59Z`) | `evidence_rows = 0`, `n_live_tup = 0`, `replication_slot_count = 0`, `active_replication_count = 0`, `n_tup_ins = 5`, `n_tup_del = 5`, `n_dead_tup = 5`, `edge_logs` absent (`pgbouncer_logs` `72`, `postgres_logs` `12` only), `anon` writes still open | **`NOT VERIFIED`** | `AVRL-F22` |
| `LV-08` | Storage & object access | Cycle 001 `storage.buckets`, `storage.objects`, `pg_class`, `pg_policies` (`16:43Z`) | `0` buckets, `0` objects, `relrowsecurity = true`, `0` user policies (supports metadata-only `AD-06`) | **`VERIFIED`** | `AVRL-F24` |
| `LV-09` | `SECURITY DEFINER` & atomic RPC | Cycle 001 `pg_proc`, `pg_namespace` (`16:43Z–16:44Z`) | `0` functions in `public`; `create_evidence_proof_atomic`, `create_evidence_validation_atomic`, `ingest_validated_evidence_atomic` absent | **`FAILED`** | `AVRL-F08` |
| `LV-10` | Backup, PITR & rollback | Cycle 002 `get_organization(tier_free)`, `list_branches([])`, `execute_sql` `pg_stat_archiver` & `pg_settings` (`16:59:11Z`) | `plan = free` (`tier_free`), branching `[]`, `archive_mode = on` (`archived_count = 28`, `failed_count = 0`, `last_archived_wal = 00000001000000000000001E`, `last_archived_time = 2026-12-29T12:39:53.377874Z`); platform backup retention, PITR availability, latest physical backup, restore rehearsal, recovery owner, and DDL rollback rehearsal unverified | **`NOT VERIFIED`** | `AVRL-F16` |

---

## 2. Repository Build, Test & Tooling Verification Matrix (`04dc5a6` — Cycle 002)

| Check | Scope & Command | Result | Status | Limitations |
| --- | --- | --- | --- | --- |
| TypeScript check | `npm --prefix WorkFlow-Atlas run typecheck` (`tsc --noEmit` on `04dc5a6`) | `exit 0` (`0` errors) | **`VERIFIED`** | Excludes unmerged `11fd7b9` & `ccd1fc6` |
| Unit & mocked integration suite | `npm --prefix WorkFlow-Atlas test` (`vitest run` on `04dc5a6`) | `10` files, `85` passed, `0` failed, `0` skipped (`1.42s`) | **`VERIFIED`** | Mocked Supabase & fetch boundaries only; not live DB |
| Layer 1 crypto freeze integrity | `git diff 85c19c4 04dc5a6 -- <6 frozen files>` | `0` changes (`26` tests pass in `crypto-verify.test.ts`) | **`VERIFIED`** | Frozen baseline intact |
| Production Next.js build & secret scan | Re-used Cycle 001 `198dfec` build/scan (`04dc5a6` changed only `docs/avrl/*.md`, zero source files) | `next build` `exit 0` (`198dfec`), `0` `.next/static` secret hits | **`VERIFIED`** *(docs-only delta since `198dfec`)* | Must re-run after any source change |
| Local Supabase CLI & Docker availability | `supabase --version`, `docker --version` | Both `CommandNotFoundException` (absent from workstation `%PATH%`) | **`FAILED` (Unavailable Locally)** | Cloud staging project (`Option A`) or Pro branch (`Option B`) required for staging execution |
| End-to-end live flow | Live Supabase + runtime routes | Not run (`0` Auth users, missing staging project & migrations) | **`BLOCKED`** | Awaits Waves 0B–4 |
