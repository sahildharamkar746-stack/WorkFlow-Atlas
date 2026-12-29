# AVRL — Live & Codebase Verification Matrix

**Cycle:** `Cycle 001` (`2026-12-29T16:53Z`)

---

## 1. Live Infrastructure Verification (`LV-01` – `LV-10`, Supabase `avpyrhawufdxgzbnqfhd`)

| ID | Check | Evidence Source (Timestamp UTC) | Result | Status | Related Findings |
| --- | --- | --- | --- | --- | --- |
| `LV-01` | Migration history | `list_migrations` & `supabase_migrations.schema_migrations` (`16:44Z`) | `1` row (`20261227181308_create_evidence_events`), Phase 1/2 migrations missing; `c1da04b` has `0` migrations | **`FAILED`** | `AVRL-F07` |
| `LV-02` | Evidence schema | `list_tables`, `information_schema.columns`, `pg_constraint`, `pg_indexes` (`16:43Z`) | `public.evidence_events` lacks `candidate_id`, `actor_id`, `inserted_at`, FKs, candidate index; 6 tables missing | **`FAILED`** | `AVRL-F04`, `AVRL-F05` |
| `LV-03` | RLS and policies | `get_advisors(security)`, `get_issues(all)`, `pg_class`, `pg_policies` (`16:42Z–16:43Z`) | `relrowsecurity=false`, `relforcerowsecurity=false`, `0` policies, critical `0013_rls_disabled_in_public` lint | **`FAILED`** | `AVRL-F01` |
| `LV-04` | Grants & default privileges | `role_table_grants`, `pg_namespace`, `pg_default_acl`, `relacl`, `has_table_privilege` (`16:43Z`) | `anon` & `authenticated` hold all 7 table grants on `evidence_events`; `pg_default_acl` grants `ALL` to `anon`/`authenticated` | **`FAILED`** | `AVRL-F02`, `AVRL-F25` |
| `LV-05` | Auth metadata & roles | `auth.users` aggregate, `information_schema.columns` (`16:43Z`) | `id` is `uuid`, **but** `total_users=0`, `has_app_role=0`; `.env.local` lacks `SUPABASE_ANON_KEY` | **`NOT VERIFIED`** | `AVRL-F09`, `AVRL-F15` |
| `LV-06` | Persistence & immutability | `pg_trigger`, `pg_constraint`, `pg_proc` (`16:43Z`) | `0` triggers, `0` FKs, `0` audit/validation/proof tables; `UPDATE`/`DELETE`/`TRUNCATE` granted to `anon`/`authenticated` | **`FAILED`** | `AVRL-F05` |
| `LV-07` | Existing data & replication | `count(*)`, `pg_stat_user_tables`, `pg_replication_slots`, `pg_publication`, `pg_settings`, `query_logs` (`16:43Z`) | `0` live rows & `0` slots, **but** `n_tup_ins=5`, `n_tup_del=5` (`n_dead_tup=5`), `edge_logs` absent, `anon` writes open | **`NOT VERIFIED`** | `AVRL-F22` |
| `LV-08` | Storage & object access | `storage.buckets`, `storage.objects`, `pg_class`, `pg_policies` (`16:43Z`) | `0` buckets, `0` objects, `relrowsecurity=true`, `0` user policies (supports metadata-only `AD-06`) | **`VERIFIED`** | `AVRL-F24` |
| `LV-09` | `SECURITY DEFINER` & atomic RPC | `pg_proc`, `pg_namespace` (`16:43Z–16:44Z`) | `0` functions in `public`; `create_evidence_proof_atomic` absent | **`FAILED`** | `AVRL-F08` |
| `LV-10` | Backup, PITR & rollback | `get_project`, `list_branches`, `pg_settings`, `pg_stat_archiver`, `query_logs` (`16:43Z`) | `archive_mode=on` (`28` WALs, `0` failed), **but** platform backup/PITR retention, verified physical backup, restore test, recovery owner, and DDL rollback missing | **`NOT VERIFIED`** | `AVRL-F16` |

---

## 2. Repository Build, Test & Static Verification Matrix (`feature/crypto-integration@198dfec`)

| Check | Scope & Command | Result | Status | Limitations |
| --- | --- | --- | --- | --- |
| TypeScript check | `npm --prefix WorkFlow-Atlas run typecheck` (`tsc --noEmit`) | `exit 0` (`0` errors) | **`VERIFIED`** | Covers `feature/crypto-integration@198dfec` only; excludes `11fd7b9` & `ccd1fc6` |
| Unit & mocked integration suite | `npm --prefix WorkFlow-Atlas test` (`vitest run`) | `10` files, `85` passed, `0` failed, `0` skipped (`1.34s`) | **`VERIFIED`** | Mocked Supabase & fetch boundaries only; not live DB |
| Production Next.js build | `npm --prefix WorkFlow-Atlas run build` (`next build` `16.5.3`) | `exit 0` (`7` API routes + `/_not-found`) | **`VERIFIED`** | Excludes Member 4 UI pages (`ccd1fc6`) & Member 2 routes (`11fd7b9`) |
| Client bundle secret scan | Recursive scan across `.next/static` (`9` files) | `0` matches for `SUPABASE_SERVICE_ROLE_KEY`, `WORKFLOW_ATLAS_SIGNING`, `createPrivateKey`, `PRIVATE KEY` | **`VERIFIED`** | Covers current `198dfec` build only |
| Logging & env isolation scan | Scan across `app/`, `lib/`, `types/`, `components/` | `0` `console.*` hits; server secrets isolated to server modules | **`VERIFIED`** | `server-only` npm package still deferred (`AVRL-F23`) |
| Layer 1 crypto freeze integrity | `git diff 85c19c4 198dfec -- <6 frozen files>` | `0` changes (`26` tests pass in `crypto-verify.test.ts`) | **`VERIFIED`** | Frozen baseline intact |
| Combined cross-branch build (`M1+M2+M4`) | Static inspection of `11fd7b9` & `ccd1fc6` vs `198dfec` | Known path collision (`lib/validation/evidence.ts`), `.ts` suffixes, `Vitest` vs `node:test`, missing deps | **`FAILED`** | Not executable until reconciled under `AD-07` |
| End-to-end live flow (`Auth -> Validate -> Ingest -> Sign -> Disclose -> Verify`) | Live Supabase + runtime routes | Not run (`0` Auth users, missing `.env.local` keys, missing tables, paused M2/M4) | **`BLOCKED`** | Awaits Waves 0–4 |
