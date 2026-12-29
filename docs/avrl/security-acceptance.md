# AVRL — Security Acceptance Gate

**Cycle:** `Cycle 002` (`2026-12-29T16:59:11Z`)  
**Security Acceptance Status:** **`REJECTED`** (Critical live DB & API exposures remain uncontained; see [`cycle-002-containment-assessment.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/cycle-002-containment-assessment.md))

| Security Gate Requirement (Part 3 Stage 6) | Target Scope | Cycle 002 Outcome | Evidence & Blocking Findings |
| --- | --- | --- | --- |
| No public data exposure | Supabase `public.*` & `/api/evidence*` | **`FAILED`** | `16:58:53Z` `0013_rls_disabled_in_public` ERROR lint on `public.evidence_events`; active `PostgREST 17.2` session; unauthenticated `/api/evidence*` (`AVRL-F01`, `AVRL-F03`) |
| RLS enabled and policies correct | `public.evidence_events`, proof/validation/disclosure/audit tables | **`FAILED`** | `16:59:11Z` `relrowsecurity = false`, `0` policies (`LV-03`, `AVRL-F01`, `AVRL-F04`); Migration designs ready (`staging-migration-design.md`) but not authorized/applied |
| Appropriate grants only | `PUBLIC`, `anon`, `authenticated`, `service_role` | **`FAILED`** | `16:59:11Z` `anon` & `authenticated` hold all 7 privileges (`SELECT`–`TRUNCATE`) on `evidence_events` (`LV-04`, `AVRL-F02`, `AVRL-F25`) |
| Default privileges hardened | `pg_default_acl` in schema `public` | **`FAILED`** | `16:59:11Z` `postgres` and `supabase_admin` default ACLs still auto-grant `ALL`/`X`/`rwU` to `anon`/`authenticated` (`LV-04`, `AVRL-F02`) |
| Fail-closed authentication | `SupabaseBearerAuthenticator` & validation auth | **`FAILED` / `BLOCKED`** | `AD-04` contract locked in `member-1-final-architecture-decisions.md`, implementation paused until Wave 3; `auth.users = 0` (`16:59:11Z`, `LV-05`); `SUPABASE_ANON_KEY` missing (`AVRL-F15`) |
| Correct resource ownership | `evidence_events`, `evidence_validation_results`, `evidence_proofs`, `evidence_disclosures` | **`FAILED`** | Ownership columns/FKs absent live (`LV-02`, `AVRL-F04`); `/api/evidence*` enforces zero ownership (`AVRL-F03`) |
| No unauthenticated service-role access | `/api/evidence`, `/api/evidence/[id]`, `/api/proofs*` | **`FAILED`** | `/api/evidence*` accepts unauthenticated calls via `SUPABASE_SERVICE_ROLE_KEY` (`AVRL-F03`); containment plan `C1`/`C3`/`C4` defined |
| No secrets exposed to frontend | `.next/static`, client components, `process.env` | **`VERIFIED`** *(current `04dc5a6` only)* | `.next/static` scan = `0` hits; `0` `console.*` calls; **must re-verify after Member 4 reconciliation (`AVRL-F06`)** |
| Immutable audit records | `proof_audit_events`, `evidence_validation_results`, `evidence_events` | **`FAILED`** | Tables & `prevent_immutable_row_mutation()` triggers designed (`staging-migration-design.md`), absent live (`LV-06`, `AVRL-F05`, `AVRL-F14`) |
| Correct cryptographic verification | Frozen Layer 1 core (`85c19c4`), `AuthoritativeKeyResolver`, `SigningKeyBoundary` | **`VERIFIED`** *(mocked unit)* / **`BLOCKED`** *(live)* | Layer 1 `26` tests + `85/85` Vitest pass on `04dc5a6`; live `crypto_signing_keys` & env keys unprovisioned (`AVRL-F07`, `AVRL-F15`) |
