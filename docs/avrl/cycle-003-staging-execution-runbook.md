# Cycle 003 — Staging Readiness & Migration Execution Runbook

**Status:** **`STAGING PROVISIONING REVIEW — AWAITING MEMBER 1 APPROVAL`** *(Runbook & Verification Suite Hardened; Zero Migrations Executed)*  
**Target Branch:** `security/f01-rls-remediation` (`HEAD = b1bd6c0ae8006a7f9593beeb9c2e2537acbc63ea`)  
**Authority:** Member 1 (Final Acceptance, Staging Execution, Merge & Cutover Authority)

> **Production Safety Guardrail:** Never point `SUPABASE_URL` or any staging script to `avpyrhawufdxgzbnqfhd` (`db.avpyrhawufdxgzbnqfhd.supabase.co`). Both `.env.staging.local` and `tests/live-staging-security.test.ts` must fail closed if `avpyrhawufdxgzbnqfhd` is detected.

---

## Phase 1 — Staging Readiness Verification

1. **Staging Environment Isolation from Production:**
   - Live production project `avpyrhawufdxgzbnqfhd` (`WorkFlow-Atlas`, `eu-west-1`) is the **only** active project in organization `vccwdeoskrehqkiwmlde` (`list_projects` verified `1` `ACTIVE_HEALTHY`, `4` `INACTIVE`).
   - Staging must be provisioned as an isolated Supabase project (`WorkFlow-Atlas-staging`, `eu-west-1`, PostgreSQL `17`) or Pro-tier staging branch (`Option B`), with zero copied production rows (`0` `evidence_events`, `0` `auth.users`) and separate `.env.staging.local` outside Git.
2. **Database Identity & PostgreSQL Version:**
   - Production target: `avpyrhawufdxgzbnqfhd` (`db.avpyrhawufdxgzbnqfhd.supabase.co`), PostgreSQL `17.12.0.012` (`postgres_engine = "17"`, `release_channel = "ga"`).
   - Staging must run PostgreSQL `17` in `eu-west-1`.
3. **Migration Execution Role & Ownership Assumptions:**
   - Migrations execute as `postgres` (`rolsuper = false`, `rolbypassrls = true`), which owns all 8 `public.*` tables (`NO FORCE ROW LEVEL SECURITY`) and all 3 `SECURITY DEFINER` RPCs.
   - `supabase_admin` (`rolsuper = true`) owns platform-managed `pg_default_acl` entries; best-effort `supabase_admin` `ALTER DEFAULT PRIVILEGES` blocks in Migration 1 catch `insufficient_privilege` and are compensated by mandatory per-object `REVOKE ALL` in Migrations 1–3.
4. **Backup & Restoration Readiness:**
   - Org `vccwdeoskrehqkiwmlde` is on `tier_free` (lacks automated PITR / Supabase Branching).
   - Before any production cutover (`AVRL-F16`), Project Owner must decide on Pro-tier upgrade (`Option B`) for managed PITR and designate a recovery owner. On staging, explicit pre-DDL catalog snapshots and sequential rollback rehearsal (`Migration 4 -> 3 -> 2 -> 1`) are mandatory.
5. **Auth Test-User Provisioning Plan (`LV-05`):**
   - Provision `6` synthetic accounts in staging Auth (`app_metadata` server-controlled):
     - `CANDIDATE_A`: `{"role": "candidate"}`
     - `CANDIDATE_B`: `{"role": "candidate"}`
     - `EMPLOYER_1`: `{"role": "employer"}`
     - `EMPLOYER_2`: `{"role": "employer"}`
     - `REVIEWER_1`: `{"role": "reviewer"}`
     - `SPOOF_UNASSIGNED`: `{"roles": ["candidate"]}`, `user_metadata: {"role": "candidate"}` (must fail closed `403 FORBIDDEN`).
6. **Required Environment Variables & Secrets (Names Only — Never Expose Values):**
   - Observed `.env.local` currently defines only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
   - Staging `.env.staging.local` requires all 6 variables from `.env.example`:
     - `SUPABASE_URL`
     - `SUPABASE_ANON_KEY` *(currently missing)*
     - `SUPABASE_SERVICE_ROLE_KEY`
     - `WORKFLOW_ATLAS_SIGNING_KEY_ID` *(currently missing)*
     - `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM` *(currently missing)*
     - `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON` *(set to `[]` so DB `crypto_signing_keys` is authoritative)*
   - Keep `NEXT_PUBLIC_EVIDENCE_API_READS=false` and `/api/evidence*` HTTP `503` containment active until all gates pass.
7. **Signing-Key Provisioning & Lifecycle Requirements:**
   - Generate staging-only Ed25519 PKCS#8 private key + SPKI public key (`crypto.generateKeyPairSync("ed25519")`) outside Git/logs.
   - Seed `public.crypto_signing_keys` with: `staging-ed25519-2026-v1` (`active`), `staging-ed25519-rotated-test` (`rotated` with future `grace_until`), and `staging-ed25519-revoked-test` (`revoked`, `revocation_reason = 'compromise'`).
8. **Migration Dependencies & Execution Prerequisites:**
   - Apply Step 0 (`20261227181308_create_evidence_events.sql`) first for live baseline parity, then Migrations 1 -> 2 -> 3 -> 4 in strict order.
   - Pre-DDL write barrier active and `SELECT count(*) = 0 FROM public.evidence_events`.

---

## Phase 2 — Migration Execution Sequence (`Step 0` → `1` → `2` → `3` → `4`)

### Step 0: `supabase/migrations/20261227181308_create_evidence_events.sql`
- **Preconditions:** Fresh empty staging DB.
- **Expected Schema Changes:** Creates `public.evidence_events` baseline table.
- **Verification SQL:** `select count(*) from public.evidence_events;` (`0`).

### Migration 1: `supabase/migrations/20261229010000_harden_public_defaults_and_evidence_ownership.sql`
- **Preconditions:** Step 0 applied; `SELECT count(*) = 0 FROM public.evidence_events`.
- **Expected Schema Changes:** `F02` `pg_default_acl` revokes (`postgres`, best-effort `supabase_admin`), `F04-PartA` 6 columns (`candidate_id`, `actor_id`, `inserted_at`, `payload_digest`, `idempotency_key`, `request_digest`), `ON DELETE RESTRICT` FKs, parity `CHECK`s (without `actor_id = candidate_id`), `I1` partial unique index `evidence_events_candidate_idempotency_uidx`, `prevent_immutable_row_mutation()` + `evidence_events_immutable_trigger`.
- **Expected Grants & RLS State:** `REVOKE ALL` on `evidence_events` from `PUBLIC, anon, authenticated, service_role`; `GRANT SELECT TO service_role`; `relrowsecurity = true`, `relforcerowsecurity = false`, `0` permissive policies (default-deny).
- **Verification SQL:**
  ```sql
  select relrowsecurity, relforcerowsecurity from pg_class where relname = 'evidence_events';
  select grantee, privilege_type from information_schema.role_table_grants where table_schema = 'public' and table_name = 'evidence_events';
  select tgname from pg_trigger where tgrelid = 'public.evidence_events'::regclass and not tgisinternal;
  ```
- **Failure Conditions:** Non-zero rows in `evidence_events` (`PRECONDITION_FAILED`), missing `auth.users` schema.
- **Rollback Procedure:** Drop `evidence_events_immutable_trigger` **first** (so synthetic staging test rows can be purged if needed during staging rehearsal), then drop `prevent_immutable_row_mutation()`, disable RLS, drop `F04` indexes/constraints/columns, **retaining** `PUBLIC`/`anon`/`authenticated` revokes.

### Migration 2: `supabase/migrations/20261229020000_create_validation_and_ingest_atomic.sql`
- **Preconditions:** Migration 1 applied.
- **Expected Schema Changes:** Creates `public.evidence_validation_results` (`AD-02`, `A2`, `I1` `'validate'`-only uidx), `evidence_validation_immutable_trigger`, adds `evidence_events.validation_id` (`DEFERRABLE INITIALLY DEFERRED`), `evidence_events_verify_validation_trigger`, and RPCs `create_evidence_validation_atomic` (`'validate:'`) + `ingest_validated_evidence_atomic` (`'ingest:'`) with `SECURITY DEFINER`, `set search_path = pg_catalog, public`.
- **Expected Grants & RLS State:** `REVOKE ALL` on `evidence_validation_results` + `GRANT SELECT TO service_role`; `REVOKE ALL` on both RPCs + `GRANT EXECUTE TO service_role`; `relrowsecurity = true`, `relforcerowsecurity = false`, `0` policies.
- **Verification SQL:**
  ```sql
  select proname, prosecdef, proconfig from pg_proc where pronamespace = 'public'::regnamespace and proname in ('create_evidence_validation_atomic', 'ingest_validated_evidence_atomic');
  select indexname from pg_indexes where tablename = 'evidence_validation_results';
  ```
- **Failure Conditions:** Migration 1 absent (`candidate_id` or `prevent_immutable_row_mutation()` missing).
- **Rollback Procedure:** Drop both RPCs, `evidence_events_verify_validation_trigger`, `verify_evidence_ingest_validation()`, `validation_id` constraints/column, `evidence_validation_immutable_trigger`, and `evidence_validation_results`.

### Migration 3: `supabase/migrations/20261229030000_create_crypto_proof_disclosure_audit_and_rpc.sql`
- **Preconditions:** Migrations 1 & 2 applied.
- **Expected Schema Changes:** Creates `crypto_signing_keys`, `evidence_disclosures`, `evidence_proofs`, `evidence_proof_idempotency_aliases`, `evidence_proof_items` (`ON DELETE RESTRICT`), `proof_audit_events`; `F05` lifecycle/immutability guards (`guard_crypto_signing_key_mutation`, `guard_evidence_disclosure_mutation`, `guard_evidence_proof_mutation`, `prevent_immutable_row_mutation`); `create_evidence_proof_atomic` (`'proof:'`, `A2`, `I1` alias tracking, `AD-01` validation check, active key-window check).
- **Expected Grants & RLS State:** `REVOKE ALL` (incl. `service_role`) on all 6 tables + minimal `service_role` grants (`SELECT` on `aliases`/`items`, `SELECT, UPDATE` on `evidence_proofs`, `SELECT, INSERT` on `proof_audit_events`, `SELECT, INSERT, UPDATE` on `crypto_signing_keys`/`evidence_disclosures`); `EXECUTE` on `create_evidence_proof_atomic` to `service_role` only; `relrowsecurity = true`, `relforcerowsecurity = false`, `0` policies.
- **Verification SQL:**
  ```sql
  select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;
  select grantee, table_name, privilege_type from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated', 'service_role') order by table_name, grantee;
  ```
- **Failure Conditions:** Migrations 1–2 absent (`evidence_events.validation_id` missing).
- **Rollback Procedure:** Drop `create_evidence_proof_atomic`, all 6 triggers/guard functions, and drop all 6 tables in reverse dependency order (`proof_audit_events`, `evidence_proof_items`, `evidence_proof_idempotency_aliases`, `evidence_proofs`, `evidence_disclosures`, `crypto_signing_keys`).

### Migration 4: `supabase/migrations/20261229040000_enable_f01_rls_policies.sql`
- **Preconditions:** Migrations 1–3 applied (`F04` + all 7 `F07` tables present).
- **Expected Schema Changes:** Drops containment/legacy policies; installs `F01` `AS RESTRICTIVE` + `AS PERMISSIVE` policies across all 8 tables (`NO FORCE RLS`, `AD-04` singular `app_metadata.role`, `PROOF_ACCESS_DENIED` hidden).
- **Expected Grants & RLS State:** `GRANT SELECT` to `authenticated` strictly on the 6 client-readable tables (`0` grants on `crypto_signing_keys` and `evidence_proof_idempotency_aliases`).
- **Verification SQL:**
  ```sql
  select tablename, policyname, permissive, roles, cmd from pg_policies where schemaname = 'public' order by tablename, policyname;
  -- Must return 0 rows:
  select tablename, policyname from pg_policies where schemaname = 'public' and qual ~* '^\(?true\)?$';
  ```
  Plus `get_advisors(project_id: <staging>, type: "security")` returning `0` lints.
- **Failure Conditions:** `F01_PREREQUISITE_MISSING` if Migrations 1–3 incomplete.
- **Rollback Procedure:** Drop all §2.2 policies across the 8 tables and `REVOKE SELECT ON ... FROM authenticated` (restoring default-deny posture).

**Safety Assessment:** Migrations 1–4 are PostgreSQL 17 compatible (`hashtextextended`, `gen_random_uuid`, `AS RESTRICTIVE`/`AS PERMISSIVE`, `DEFERRABLE INITIALLY DEFERRED`) and safe to execute sequentially on an isolated empty PostgreSQL 17 staging database (`WorkFlow-Atlas-staging`, `eu-west-1`) once Phase 1 prerequisites are provisioned. Note that `DROP TABLE` in Rollbacks 2–3 bypasses row-level `F05` `DELETE_FORBIDDEN` triggers, whereas purging synthetic `evidence_events` rows in Rollback 1 requires dropping `evidence_events_immutable_trigger` first.
