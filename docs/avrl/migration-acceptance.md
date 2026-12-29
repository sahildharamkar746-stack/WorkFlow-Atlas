# AVRL — Migration Acceptance Register

**Cycle:** `Cycle 002` (`2026-12-29T17:02Z`)  
**Migration Acceptance Status:** **`REJECTED / BLOCKED`** (Cycle 002 produced finalized dependency-ordered design in [`staging-migration-design.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-migration-design.md); **zero SQL files modified/promoted in `supabase/migrations/`, zero DB migrations executed**)

---

## 1. Deployed vs Design Parity (`staging-migration-design.md`)

| Migration / Design Artifact | Location | Live DB (`avpyrhawufdxgzbnqfhd`) | Decision & Staging Readiness Status |
| --- | --- | --- | --- |
| `20261227181308_create_evidence_events.sql` | `feature/crypto-integration:supabase/migrations/` (absent from `c1da04b`) | **APPLIED** (`20261227181308`) | **REJECTED AS FINAL BASELINE (`LV-01`–`LV-04`):** baseline only for staging parity before Migration 1. |
| **Migration 1 Design** (`20261229010000_harden_public_defaults_and_evidence_ownership.sql`) | [`staging-migration-design.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-migration-design.md) §2 | Not promoted / Not applied | **DESIGN READY — `BLOCKED` ON WAVE 0B/1 AUTHORIZATION:** Revokes `pg_default_acl` (`postgres` + best-effort `supabase_admin`) & `PUBLIC`/`anon` grants, adds `candidate_id`, `actor_id`, `payload_digest`, `idempotency_key`, `request_digest`, `inserted_at`, `SELECT`-only RLS, and `prevent_immutable_row_mutation()`. Includes pre-DDL `count(*) = 0` guard (`AD-06` / `LV-07`). |
| **Migration 2 Design** (`20261229020000_create_validation_and_ingest_atomic.sql`) | [`staging-migration-design.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-migration-design.md) §3 | Not promoted / Not applied | **DESIGN READY — `BLOCKED` ON WAVE 1 AUTHORIZATION:** Replaces Member 2 draft SQL (`AD-02`); creates `evidence_validation_results`, adds `DEFERRABLE INITIALLY DEFERRED` `validation_id` FK + constraint trigger on `evidence_events`, and deploys `create_evidence_validation_atomic` + `ingest_validated_evidence_atomic` (`AD-01`, `AD-03`). |
| **Migration 3 Design** (`20261229030000_create_crypto_proof_disclosure_audit_and_rpc.sql`) | [`staging-migration-design.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-migration-design.md) §4 | Not promoted / Not applied | **DESIGN READY — `BLOCKED` ON WAVE 1 AUTHORIZATION:** Supersedes `docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql`; adds `evidence_proof_idempotency_aliases` (`AD-03`), disclosure & ownership triggers (`M1-REG-09`), `proof_audit_events` immutability trigger, `evidence_events_select_disclosed`, and `AD-01`-gated `create_evidence_proof_atomic`. |

---

## 2. Mandatory Execution Order & Staging-First Gate

1. **Staging First (`staging-environment-plan.md`):** No Wave 1 migration may run against `avpyrhawufdxgzbnqfhd` until executed and verified cleanly (`LV-01`–`LV-10` + DDL rollback rehearsal + negative RLS/concurrency tests) on an isolated staging Supabase project (`Option A`) or Pro staging branch (`Option B`).
2. **Post-Migration 10-Gate Checklist (Preserved from Cycle 001):** Applies identically to staging first and target DB upon authorized cutover (`schema_migrations`, column/FK parity, `CHECK` constraints, `relrowsecurity`, grants/`pg_default_acl`, `BEFORE UPDATE OR DELETE` triggers, `SECURITY DEFINER` `search_path`/`EXECUTE`, live JWT positive/negative RLS, rollback rehearsal, sanitized AVRL logs).
