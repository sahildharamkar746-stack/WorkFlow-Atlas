# AVRL — Migration Acceptance Register

**Cycle:** `Cycle 001` (`2026-12-29T16:53Z`)  
**Migration Acceptance Status:** **`REJECTED / BLOCKED`** (No Phase 1/2 migrations authored or authorized yet)

---

## 1. Deployed vs Repository Migration Parity

| Migration / Proposal | Location | Live DB (`avpyrhawufdxgzbnqfhd`) | Decision Register & AVRL Status |
| --- | --- | --- | --- |
| `20261227181308_create_evidence_events.sql` | `feature/crypto-integration:supabase/migrations/` (absent from `feature/database-schema@c1da04b`) | **APPLIED** (`20261227181308`) | **REJECTED AS FINAL BASELINE (`LV-01`–`LV-04`):** lacks `candidate_id`, `actor_id`, `inserted_at`, `REVOKE ALL`, and RLS. Requires additive hardening migration (`AVRL-F01`, `AVRL-F02`, `AVRL-F04`). |
| Proposed Migration 1 (Hardening `pg_default_acl` + `evidence_events` ownership/RLS) | Not yet authored | Not applied | **`BLOCKED`** (`AVRL-F01`, `AVRL-F02`, `AVRL-F04`, `AVRL-F22`, `AVRL-F26`): requires `AD-01`–`AD-02` lock, pre-DDL write barrier + `0`-row re-check (`LV-07`), and explicit Member 1 migration authorization. |
| `20261229000000_atomic_proof_persistence.sql` (Proof, key-registry, disclosure, audit DDL + `create_evidence_proof_atomic`) | `docs/proposals/migrations/` (outside `supabase/migrations/`) | Not applied (`0` functions, `0` tables) | **`FAILED` / `BLOCKED`** (`AVRL-F05`, `AVRL-F07`, `AVRL-F08`): depends on `evidence_events.candidate_id`; requires `proof_audit_events` immutability trigger, `evidence_disclosures` invariants, second-key alias tracking on digest reuse (`AD-03`), and `AD-01` validation gating check. |
| `evidence_validation_results.migration.sql` | `11fd7b9:docs/` (outside `supabase/migrations/`) | Not applied | **`FAILED` / `BLOCKED`** (`AVRL-F14`): requires `submitted_event_id`, nullable `resolved_evidence_id`, `candidate_id`, `issues`, `payload_digest`, `request_digest`, `PUBLIC` revoke, and immutability trigger (`AD-02`, `AD-03`). |

---

## 2. Mandatory Post-Migration Verification Protocol (Per Part 4)

No future migration may be marked `VERIFIED` until Member 1 executes/reviews all 10 post-migration gates on the target database:
1. Verify `supabase_migrations.schema_migrations` version & statement match.
2. Inspect resulting tables, columns, and nullability.
3. Inspect `CHECK` constraints, `ON DELETE RESTRICT` FKs, `UNIQUE`, partial unique indexes, and `(candidate_id, timestamp DESC, id DESC)`.
4. Inspect `relrowsecurity = true`, explicit RLS policies (`SELECT`/`INSERT`), and `0` `get_advisors` security errors.
5. Inspect `PUBLIC`, `anon`, `authenticated`, `service_role` grants and `pg_default_acl`.
6. Inspect `BEFORE UPDATE OR DELETE` immutability triggers on `proof_audit_events` and `evidence_validation_results`.
7. Inspect `SECURITY DEFINER`, `search_path = pg_catalog, public`, and `service_role`-only `EXECUTE` on `create_evidence_proof_atomic`.
8. Execute positive & negative authorization tests (real `anon` + multiple `authenticated` JWTs + `NULL` isolation).
9. Rehearse transactional rollback (`AVRL-F16`) safely without dropping retained audit history.
10. Record sanitized outputs in `docs/avrl/`.
