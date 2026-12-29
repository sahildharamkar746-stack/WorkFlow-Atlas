# AVRL Cycle 002 — Security Containment Assessment

**Cycle:** `Cycle 002`  
**Assessment Timestamp:** `2026-12-29T16:59:11Z` (`2026-12-29 22:29:11 +05:30`)  
**Authority:** Member 1 (Technical Lead, Chief Architect & Final Acceptance Authority)  
**Priority Scope:** `AVRL-F01`, `AVRL-F02`, `AVRL-F03` (plus related exposure vectors `AVRL-F04`, `AVRL-F05`, `AVRL-F22`, `AVRL-F25`)  
**Overall Containment Status:** **`UNCONTAINED — EMERGENCY ACTION REQUIRED (NO PRODUCTION MUTATIONS EXECUTED IN CYCLE 002)`**

---

## 1. Confirmed Exposure (Verified in Cycle 002)

All database observations below were re-verified read-only against live Supabase project `avpyrhawufdxgzbnqfhd` (`WorkFlow-Atlas`, `eu-west-1`, PostgreSQL `17.12.0.012`) at `2026-12-29T16:59:11Z`, and source observations against `feature/crypto-integration@04dc5a61b8cbc99e9eb04d20c840d5a529dc43bd`.

### 1.1 Public Database Access & Disabled RLS (`AVRL-F01`, `LV-03`)
- **Verified Live State:**
  - `public.evidence_events`: `relrowsecurity = false`, `relforcerowsecurity = false`, `0` RLS policies.
  - `get_advisors(type: "security")` reports active `ERROR`-level lint `rls_disabled_in_public` (`0013_rls_disabled_in_public`, observed `2026-12-29T16:58:53.434Z`).
  - `pg_stat_activity` confirms active `PostgREST 17.2` (`authenticator`) database session.
- **Concrete Exposure:** Any caller possessing the Supabase project URL and public `anon` key can query, insert, update, delete, or truncate `public.evidence_events` directly over PostgREST without authentication or ownership checks.

### 1.2 Excessive `anon` / `authenticated` Grants & Default ACL Exposure (`AVRL-F02`, `AVRL-F25`, `LV-04`)
- **Verified Live State:**
  - `information_schema.role_table_grants` on `public.evidence_events`: `anon` and `authenticated` hold all `7` privileges (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`).
  - `pg_default_acl` for both `postgres` and `supabase_admin` in schema `public` auto-grants `arwdDxtm` (`ALL`) on new tables (`r`), `X` (`EXECUTE`) on new functions (`f`), and `rwU` (`SELECT`/`UPDATE`/`USAGE`) on new sequences (`S`) to `anon` and `authenticated`.
  - `pg_namespace` `public` grants schema `USAGE` to `PUBLIC` (`=U`), `anon`, `authenticated`, and `service_role`.
- **Concrete Exposure:**
  - `anon` can execute destructive table mutations (`DELETE`, `TRUNCATE`, `UPDATE`, `TRIGGER`), not merely `SELECT`.
  - Creating any new table or `SECURITY DEFINER` function without fixing `pg_default_acl` and executing explicit `REVOKE ALL` automatically exposes new objects to PostgREST.

### 1.3 Unauthenticated `service_role` Evidence Endpoints (`AVRL-F03`)
- **Verified Code State (`04dc5a6`):**
  - [`app/api/evidence/route.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/route.ts) (`GET`, `POST`) and [`app/api/evidence/[id]/route.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/%5Bid%5D/route.ts) (`GET`) invoke [`createEvidenceHandlers`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts) -> [`evidenceRepository`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/repository.ts) -> [`getSupabaseClient()`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/server.ts).
  - [`getSupabaseClient()`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/server.ts#L35-L45) uses `SUPABASE_SERVICE_ROLE_KEY`, which has `rolbypassrls = true` in PostgreSQL (`LV-04`).
  - Zero Bearer token checks, zero `app_metadata.role` enforcement, zero candidate self-ownership filters, zero disclosure authorization checks, and zero `candidate_id IS NULL` legacy exclusion exist on `/api/evidence*`.
  - Locally `.env.local` contains `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (only `2` keys; `SUPABASE_ANON_KEY` and signing keys are absent), meaning `/api/proofs*` fails closed (`503`), whereas `/api/evidence*` executes queries without authentication if deployed or invoked locally.
- **Concrete Exposure:** Enabling RLS in Postgres alone will **not** secure `/api/evidence*`; anyone reaching those routes can read or insert rows across all tenants via `service_role`.

### 1.4 Observed Historical Evidence Activity (`AVRL-F04`, `AVRL-F05`, `AVRL-F22`)
- **Verified Live State (`2026-12-29T16:59:11Z`):**
  - `public.evidence_events` currently has `evidence_rows = 0` (`n_live_tup = 0`).
  - However, `pg_stat_user_tables` confirms `n_tup_ins = 5`, `n_tup_upd = 0`, `n_tup_del = 5`, `n_dead_tup = 5` (`last_vacuum = null`, `last_autovacuum = null`).
  - `0` triggers, `0` foreign keys, and `0` audit/validation/proof tables exist in `public`.

---

## 2. Unverified Exposure (`NOT VERIFIED`)

1. **Origin of Historical 5 Inserts / 5 Deletes (`LV-07` / `AVRL-F22`):**
   - `query_logs` (`24h` window) on `avpyrhawufdxgzbnqfhd` contains only `pgbouncer_logs` (`72` entries) and `postgres_logs` (`12` entries); `edge_logs` (PostgREST HTTP edge gateway logs) is absent from unified logs, so whether the `5` inserts/`5` deletes came from authorized developer tests, PostgREST `anon`, or `service_role` cannot be attributed.
2. **External Hosting / Network Surface:**
   - Whether any Vercel/preview deployment currently hosts `WorkFlow-Atlas` routes with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` populated, or whether any external party already holds the `avpyrhawufdxgzbnqfhd` `anon` key, is not verifiable from the local repository alone.
3. **Platform Backup, PITR & Rollback State (`LV-10` / `AVRL-F16`):**
   - Organization `vccwdeoskrehqkiwmlde` is on `plan = "free"` (`tier_free`). While PostgreSQL `archive_mode = on` (`archived_count = 28`), platform backup retention, PITR availability, latest verified basebackup, restore test proof, and recovery owner remain `NOT VERIFIED`.

---

## 3. Required Immediate Containment Actions & Owners

> **Execution Constraint:** Per Cycle 002 strict prohibitions, **zero production DDL/DML changes are executed under this assessment**. Every action below requires explicit authorization or Infrastructure Operator execution outside unapproved automation.

| Containment Step | Target Vulnerability | Exact Action Required | Timing / Ordering Rule | Responsible Owner |
| --- | --- | --- | --- | --- |
| **C1 — Edge / Runtime Exposure Freeze** | `AVRL-F03`, `AVRL-F06` | Keep `NEXT_PUBLIC_EVIDENCE_API_READS=false` and PR `#1` unmerged. Verify whether any Vercel/preview deployment exposes `/api/evidence*`; if any public preview/prod deployment exists with live `SUPABASE_SERVICE_ROLE_KEY`, disable deployment or restrict access immediately. Confirm `edge_logs` visibility if available on Supabase Dashboard. | **Immediate (Before any DB migration)** | Infrastructure / Project Owner (`Shlok Thakur`) & Member 1 |
| **C2 — Key Custody Audit & Credential Readiness** | `AVRL-F01`, `AVRL-F02`, `AVRL-F15` | Check Supabase Dashboard API settings to verify whether `anon` / `service_role` keys were ever shared outside `.env.local` (if uncertain after `n_tup_ins=5`/`n_tup_del=5`, plan key rotation after containment). Provision isolated staging credentials separately (`staging-environment-plan.md`). Never expose keys in Git/chat. | **Immediate (Dashboard check)** | Infrastructure / Project Owner |
| **C3 — Database Privilege & RLS Containment Migration** | `AVRL-F01`, `AVRL-F02`, `AVRL-F04`, `AVRL-F22`, `AVRL-F25` | Under explicit maintenance write barrier + live `SELECT count(*) = 0` check on `avpyrhawufdxgzbnqfhd` (and only **after** validating on isolated staging per [`staging-migration-design.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-migration-design.md)): (1) `ALTER DEFAULT PRIVILEGES FOR ROLE postgres ... REVOKE ALL ... FROM PUBLIC, anon, authenticated` (+ explicit per-object `REVOKE ALL`); (2) `REVOKE ALL ON TABLE public.evidence_events FROM PUBLIC, anon, authenticated, service_role;` (revoking `TRUNCATE`/`DELETE`/`UPDATE` even from `service_role`); (3) add ownership/immutability/RLS in one transactional migration. **Do not** run bare `ENABLE ROW LEVEL SECURITY` alone without policies/handler alignment. | **Wave 1 (Requires explicit Project Lead migration authorization)** | Member 3 (Authorized) & Security Reviewer |
| **C4 — `/api/evidence*` Service-Role Elimination** | `AVRL-F03`, `AVRL-F09`, `AVRL-F11` | Replace `getSupabaseClient()` (`service_role`) in `/api/evidence*` handlers & repository with `SupabaseBearerAuthenticator` (`AD-04`), user-scoped client (`SUPABASE_ANON_KEY` + forwarded user JWT), candidate self-scope, active disclosure check, `candidate_id IS NULL` rejection, and `AD-05` `404` non-enumeration. | **Wave 3 (Coordinated with Wave 1 DB cutover)** | Member 1 |
| **C5 — Data/Migration Safety Hold** | `AVRL-F16`, `AVRL-F22` | Maintain `0`-row check immediately before applying any DDL on `avpyrhawufdxgzbnqfhd` (`AD-06` conditional CDC waiver); confirm dashboard backup/PITR/restore owner (`LV-10`) before executing production/target DDL. | **Pre-Cutover Gate** | Infrastructure / Project Owner & Member 3 |

---

## 4. Cycle 002 Containment Verdict

Because live `public.evidence_events` still lacks RLS (`relrowsecurity = false`), `anon` and `authenticated` still hold all `7` privileges (`SELECT`–`TRUNCATE`), `pg_default_acl` still auto-grants permissions, and `/api/evidence*` still invokes `SUPABASE_SERVICE_ROLE_KEY` without authentication, **containment has NOT yet been achieved in live infrastructure**. Security acceptance remains **`REJECTED`**, live traffic remains **prohibited**, and deployment holds remain **active**.
