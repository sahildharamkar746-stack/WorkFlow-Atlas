# AVRL — Security Acceptance Gate

**Cycle:** `Cycle 001` (`2026-12-29T16:53Z`)  
**Security Acceptance Status:** **`REJECTED`** (Critical live DB & backend API exposures confirmed)

| Security Gate Requirement (Part 3 Stage 6) | Target Scope | Cycle 001 Outcome | Evidence & Blocking Findings |
| --- | --- | --- | --- |
| No public data exposure | Supabase `public.*` & `/api/evidence*` | **`FAILED`** | `LV-03` (`rls_disabled_in_public` critical lint on `public.evidence_events`), `AVRL-F01`, `AVRL-F03` |
| RLS enabled and policies correct | `public.evidence_events`, proof/disclosure/audit/validation tables | **`FAILED`** | `relrowsecurity = false`, `0` policies in `public` (`LV-03`, `AVRL-F01`, `AVRL-F04`) |
| Appropriate grants only | `PUBLIC`, `anon`, `authenticated`, `service_role` | **`FAILED`** | `anon` & `authenticated` hold `DELETE`/`TRUNCATE`/`UPDATE`/`INSERT`/`SELECT` on `evidence_events` (`LV-04`, `AVRL-F02`, `AVRL-F25`) |
| Default privileges hardened | `pg_default_acl` in schema `public` | **`FAILED`** | `postgres` and `supabase_admin` default ACLs auto-grant `ALL`/`X`/`rwU` to `anon`/`authenticated` (`LV-04`, `AVRL-F02`) |
| Fail-closed authentication | `SupabaseBearerAuthenticator` & validation auth | **`FAILED`** / **`BLOCKED`** | `resolveServerRole` defaults missing/unknown role to `"candidate"` (`AVRL-F09`); `auth.users` has `0` rows (`LV-05`); `SUPABASE_ANON_KEY` missing (`AVRL-F15`) |
| Correct resource ownership | `evidence_events`, `evidence_proofs`, `evidence_disclosures`, `evidence_validation_results` | **`FAILED`** | Ownership columns & FKs absent (`LV-02`, `AVRL-F04`); `/api/evidence*` enforces zero ownership (`AVRL-F03`) |
| No unauthenticated service-role access | `/api/evidence`, `/api/evidence/[id]`, `/api/proofs*` | **`FAILED`** | `/api/evidence*` accepts unauthenticated requests and uses `SUPABASE_SERVICE_ROLE_KEY` (`AVRL-F03`) |
| No secrets exposed to frontend | `.next/static`, client components, `process.env` | **`VERIFIED`** *(current `198dfec` only)* | `.next/static` scan = `0` hits; `0` `console.*` calls; **must re-verify after Member 4 merge (`AVRL-F06`)** |
| Immutable audit records | `proof_audit_events`, `evidence_validation_results` | **`FAILED`** | Tables, immutability triggers (`BEFORE UPDATE OR DELETE`), and FKs do not exist (`LV-02`, `LV-06`, `AVRL-F05`, `AVRL-F14`) |
| Correct cryptographic verification | Frozen Layer 1 core (`85c19c4`), `AuthoritativeKeyResolver`, `SigningKeyBoundary` | **`VERIFIED`** *(mocked unit/integration)* / **`BLOCKED`** *(live)* | Layer 1 `26` tests + Layer 2 `85` total tests pass mocked; live DB signing & `crypto_signing_keys` unavailable (`AVRL-F07`, `AVRL-F15`) |
