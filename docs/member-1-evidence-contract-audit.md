# G1 — Evidence Contract Independent Audit

**Milestone:** `G1 — Contract Freeze`  
**Role:** Member 1 (Integration Lead, Cryptographic Workstream Owner & Security Reviewer)  
**Mode:** Strictly READ-ONLY audit (no application edits, no migration changes, no DB writes, no commits/pushes/merges/rebases)  
**Audit Date:** `2026-12-29`  
**Final Verdict:** **`BLOCKED`**

---

## 1. Audit Objective

Independently audit Member 2's G1 evidence contract freeze and persistence/crypto handoff documents against the accepted Layer 1 cryptographic baseline (`85c19c4bfd3eae0b2a8e3e49763dde4e18485637`), Member 1's integration branch (`7cc3fc37a9baebb6356e52276bef56d57475c3d5`), live Supabase infrastructure (`avpyrhawufdxgzbnqfhd`), and Member 4's integration client (`ccd1fc6e2d007e8111c6c31bc232e4f4a2c26a5c`), following `ASSIGNMENT -> EXECUTION -> REPORT -> AUDIT -> DECISION -> NEXT ASSIGNMENT`.

---

## 2. Repository and Branch Evidence

| Item Verified | Observed State | Evidence |
| --- | --- | --- |
| **Current local branch** | `feature/crypto-integration` | `git -C "WorkFlow-Atlas" branch -vv` |
| **Local HEAD SHA** | `7cc3fc37a9baebb6356e52276bef56d57475c3d5` | `git -C "WorkFlow-Atlas" show-ref` (`infrastructure take over`) |
| **Remote tracking branch & SHA** | `origin/feature/crypto-integration` @ `7cc3fc37a9baebb6356e52276bef56d57475c3d5` (`https://github.com/sahildharamkar746-stack/WorkFlow-Atlas.git`) | `git -C "WorkFlow-Atlas" ls-remote origin`, `git remote -v` |
| **Working-tree status (before audit)** | Clean across all tracked files; 1 pre-existing untracked review report (`?? docs/member-1-validation-compatibility-review.md`) from prior read-only review pass | `git -C "WorkFlow-Atlas" status --short --branch` |
| **Latest accessible Member 2 commits** | `origin/feature/evidence-validation` @ `47390eafe967882a2c0989f461ea519c723b3a10` (`Wire authenticated evidence validation API`, parent `7b9129c4a082e70bd7b5f49a2b2dd291c3c8f506` `Add evidence validation service and API contract`) | `git ls-remote origin`, `git log -n 3 47390ea` |
| **Member 2 uncommitted/newer files** | **UNAVAILABLE** on local disk, `.git` objects, `WorkFlow-Atlas-crypto`, `origin` branches, forks, and GitHub PRs | `Get-ChildItem -Recurse -Filter "*member-2*"` (`[]`), GitHub `/branches` & `/pulls?state=all` (`#1` only by `VINI13-GIT`) |
| **Required G1 Member 2 documents** | **ALL 3 MISSING (`BLOCKED`)**: `docs/member-2-contract-freeze.md`, `docs/member-2-persistence-handoff.md`, `docs/member-2-crypto-handoff.md` | Checked `git ls-files`, `git ls-tree 47390ea`, and filesystem |

---

## 3. Exact Inspected Commit SHAs

- **`7cc3fc37a9baebb6356e52276bef56d57475c3d5`** — `feature/crypto-integration` / `origin/feature/crypto-integration` (Member 1 local & remote HEAD).
- **`85c19c4bfd3eae0b2a8e3e49763dde4e18485637`** — Accepted Layer 1 crypto baseline (`WorkFlow-Atlas-crypto` worktree).
- **`47390eafe967882a2c0989f461ea519c723b3a10`** — `origin/feature/evidence-validation` (latest accessible Member 2 ref; `7b9129c` parent).
- **`569913126c0ca957b43ce39ab7508b0cc63effa3`** — `origin/feature/database-schema` / `takeover/database-schema` (Member 3 baseline docs).
- **`ccd1fc6e2d007e8111c6c31bc232e4f4a2c26a5c`** — `origin/integration/frontend-reconciliation` (`refs/pull/1/head`, Member 4 client contracts).
- **`6cf3a0acc28c0fe8f946f3ca3361e9dba5538098`** — `main` / `origin/main` (common branch ancestor).

---

## 4. Accepted Baseline Verification

### 4.1 Layer 1 Cryptographic Core (`85c19c4`)
`git diff 85c19c4bfd3eae0b2a8e3e49763dde4e18485637 7cc3fc37a9baebb6356e52276bef56d57475c3d5 -- types/crypto.ts lib/crypto/canonicalize.ts lib/crypto/hash.ts lib/crypto/key-resolver.ts lib/crypto/verify.ts tests/crypto-verify.test.ts` returned **0 differences**:
- [types/crypto.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/crypto.ts) (unchanged)
- [lib/crypto/canonicalize.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/canonicalize.ts) (unchanged)
- [lib/crypto/hash.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/hash.ts) (unchanged)
- [lib/crypto/key-resolver.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/key-resolver.ts) (unchanged)
- [lib/crypto/verify.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/verify.ts) (unchanged)
- [tests/crypto-verify.test.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/tests/crypto-verify.test.ts) (unchanged)

### 4.2 Crypto Integration Status (`7cc3fc3`)
| Subsystem | Implementation Status | Unapplied / Incomplete / Unwired Gaps Identified |
| --- | --- | --- |
| Proof Generation & Verification | `ProofOrchestrationService` ([lib/proof/orchestrator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts)) & [lib/crypto/signing-boundary.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/signing-boundary.ts) pass `tsc --noEmit` & Vitest mocks | Signing env vars (`WORKFLOW_ATLAS_SIGNING_KEY_ID`, `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`) missing in `.env.local`; fails closed `503 SIGNING_UNAVAILABLE` live. Pre-persistence validation eligibility (`evidence_validation_results`) is not wired. |
| Key Registry & Lifecycle | [lib/crypto/key-registry.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/key-registry.ts), `AuthoritativeKeyResolver` ([lib/supabase/crypto-adapters.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts#L168-L199)), `buildRuntimeKeyResolver` ([lib/proof/runtime.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts#L40-L67)) | DB table `public.crypto_signing_keys` does not exist in Supabase; `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON` missing in `.env.local`. |
| Evidence-to-Proof Mapping | `evidence_proof_items` schema staged in proposal SQL; orchestrator fetches `EvidenceReadPort` | Live `evidence_proof_items` missing; `/api/proofs` currently wired to `SupabaseProofRepository` (non-atomic 2-step insert). |
| Authentication & Authorization | `SupabaseBearerAuthenticator` ([lib/auth/authenticator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts#L13-L136)) on `/api/proofs*` | `.env.local` lacks `SUPABASE_ANON_KEY`; `resolveServerRole` defaults missing/unknown `app_metadata.role` to `"candidate"` ([lib/auth/authenticator.ts#L13-L19](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts#L13-L19)); `/api/evidence*` completely unauthenticated ([lib/evidence/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts)). |
| Disclosure Enforcement | `createDisclosureAuthorizationService` ([lib/disclosure/authorization.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/disclosure/authorization.ts)) & `SupabaseDisclosureRepository` | `public.evidence_disclosures` does not exist in DB; disclosure creation/revocation routes (`POST/GET/DELETE /api/disclosures*`) are not implemented. |
| Idempotency & Atomic Persistence | `SupabaseAtomicProofRepository` ([lib/supabase/crypto-adapters.ts#L454-L500](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts#L454-L500)) & proposed SQL RPC | **Unwired:** [lib/proof/runtime.ts#L121](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts#L121) instantiates `SupabaseProofRepository`, NOT `SupabaseAtomicProofRepository`; RPC migration [20261229000000_atomic_proof_persistence.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql) is NOT applied in Supabase. |
| Audit Events | `buildSafeAuditEvent` / `sanitizeAuditMetadata` ([lib/audit/repository.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/audit/repository.ts)) & `SupabaseAuditRepository` | `public.proof_audit_events` does not exist in Supabase; audit writes fail closed (`503 SERVICE_UNAVAILABLE`) live. |

---

## 5. Member 2 Document Review

Per Phase 1 rules, older documents are **not** used as substitutes for Member 2's required G1 freeze deliverables:

1. **`docs/member-2-contract-freeze.md` — MISSING (`BLOCKED`)**  
   Absent from `WorkFlow-Atlas`, `origin/feature/evidence-validation@47390ea`, and local workspace. Frozen submission rules, field constraints, error codes, and file/multipart specs remain unverified.
2. **`docs/member-2-persistence-handoff.md` — MISSING (`BLOCKED`)**  
   Absent from `WorkFlow-Atlas`, `origin/feature/evidence-validation@47390ea`, and local workspace. Final `evidence_validation_results` DDL, `event_id` FK linkage, `idempotency_key` replay rules, and retention remain unverified.
3. **`docs/member-2-crypto-handoff.md` — MISSING (`BLOCKED`)**  
   Absent from `WorkFlow-Atlas`, `origin/feature/evidence-validation@47390ea`, and local workspace. Dual-ID / canonicalization handoff, validation eligibility rules for proof creation, and file hash assumptions remain unverified.

*(Separately from G1 freeze documents, Member 2's pushed implementation on `origin/feature/evidence-validation@47390ea` was inspected directly in read-only Git refs to establish known baseline code incompatibilities listed below.)*

---

## 6. Compatibility Matrix (G1 Scope + Inspected `47390ea` Code Baseline)

| Area | G1 Target Status (Docs Missing) | Baseline Code Comparison (`47390ea` vs `7cc3fc3` / `85c19c4` / `ccd1fc6`) | Verdict |
| --- | --- | --- | --- |
| **A. Evidence Identity** | `BLOCKED` (`member-2-contract-freeze.md`, `member-2-persistence-handoff.md` missing) | `85c19c4` (`verify.ts:48,79,725`), live `evidence_events.id`, `reconciledEvidenceEventSchema`, and `evidence_proof_items` require `uuid` and strict positional `event.id === evidenceIds[idx]`. `47390ea:lib/validation/evidence.ts:15,29,56` accepts non-UUID text (`"evt-1"`, `"unknown"`) and `47390ea:docs/evidence-validation.md:56` proposes `event_id text`; `evidence_events` lacks `candidate_id`/`actor_id`. | `BLOCKED` + `REVISION REQUIRED` |
| **B. Canonical Payload** | `BLOCKED` (`member-2-contract-freeze.md`, `member-2-crypto-handoff.md` missing) | Base 9 domain names match (`id`, `persona`, `eventType`, `title`, `description`, `timestamp`, `durationMinutes`, `source`, `evidenceReference`), excluding validation/file/auth/idempotency/governance fields. However, `47390ea` lacks `.strict()` unknown-key checks on `event`, `non-undefined`/plain-object/surrogate guards (`canonicalize.ts:62-235`), and introduces conflicting `lib/validation/evidence.ts` module path. | Base names aligned; `REVISION REQUIRED` + `BLOCKED` |
| **C. Validation Constraints** | `BLOCKED` (`member-2-contract-freeze.md` missing) | `47390ea:lib/validation/evidence.ts:28-38` permits `durationMinutes = 0` & `>2147483647` (vs `1..2147483647`), omits upper bounds (`200`/`4000`/`2048`) & trimming (pre-trim vs post-trim digest mismatch), and accepts arbitrary `Date.parse()` strings (vs `MILLISECOND_OR_COARSER_OFFSET_ISO` + UTC `.toISOString()`). | `REVISION REQUIRED` + `BLOCKED` |
| **D. Validation Result** | `BLOCKED` (`member-2-contract-freeze.md`, `member-2-persistence-handoff.md` missing) | Shared `ValidationResult` (`types/evidence.ts:28-33`: `status: "validated"\|"suspicious"\|"needs_review"`, `confidence`, `reasons[]`) conflicts with `47390ea:types/validation.ts:29-39` (`EvidenceValidationResult`: `{ id?, actorId?, eventId, evidenceReference?, schemaVersion, validatorVersion, status: "validated"\|"needs_review", valid, issues[], createdAt }`). Must not fabricate `confidence`. | `REVISION REQUIRED` + `BLOCKED` |
| **E. Idempotency** | `BLOCKED` (`member-2-persistence-handoff.md` missing) | Member 1 (`orchestrator.ts:290-316`, `20261229000000_atomic_proof_persistence.sql:301-321`) scopes `(candidate_id, idempotency_key)` + `requestDigest`, replaying same digest (`200`) and returning `409 CONFLICT` on mismatch. `47390ea:lib/validation/supabase.ts:44-60` uses `UNIQUE (actor_id, idempotency_key)` with no `request_digest`, returning `409 duplicate_submission` even on safe identical retries. | `REVISION REQUIRED` + `BLOCKED` |
| **F. Auth & Authorization** | `BLOCKED` (`member-2-contract-freeze.md` missing) | `47390ea:lib/validation/supabase.ts:15-24` checks `/auth/v1/user` via anon key, but ignores `app_metadata.role` and omits `z.uuid()` on `user.id`. `7cc3fc3:lib/auth/authenticator.ts:13-19` defaults missing/unknown roles to `"candidate"`. `/api/evidence*` lacks Bearer auth & uses `service_role`. Employer disclosures unimplemented on `/api/evidence*`. | `CRITICAL`/`HIGH` gaps; `REVISION REQUIRED` |
| **G. File Handling** | `BLOCKED` (`member-2-contract-freeze.md`, `member-2-crypto-handoff.md` missing) | `47390ea` validates spoofable JSON `file` metadata only (PDF/JPEG/PNG/text <= 10 MiB), discards/omits bytes & SHA-256 hashes, and leaves `storage.buckets` at `0`. `evidenceReference` is free text, not a hash. Future signed file hashes require `evidenceSchemaVersion = 2`. | `REVISION REQUIRED` + `BLOCKED` |
| **H. API & Frontend Compatibility** | `BLOCKED` (`member-2-contract-freeze.md` missing) | Member 2 returns `201`/`422` unwrapped `EvidenceValidationResult` and lowercase error codes (`unauthorized`, `forbidden`, `duplicate_submission`, `persistence_failed`, etc.); Member 1 `/api/proofs*` wraps `{ data }` / uppercase `ProofApiErrorCode`; Member 4 (`ccd1fc6:components/api/evidence-contracts.ts:55-61`, `evidence-client.ts`) drops all non-`INVALID_REQUEST`/`NOT_FOUND`/`INTERNAL_ERROR` codes and sends no Bearer token. | `REVISION REQUIRED` + `BLOCKED` |

---

## 7. Security Findings, Contract Findings & Required Corrections

### F-01 — Missing Required G1 Documents and Target Commit Unpushed
- **Severity:** `CRITICAL` (`BLOCKED`)
- **File / Ref Reference:** Workspace & remote `origin/feature/evidence-validation` (`47390eafe967882a2c0989f461ea519c723b3a10`)
- **Observed behavior:** None of `docs/member-2-contract-freeze.md`, `docs/member-2-persistence-handoff.md`, or `docs/member-2-crypto-handoff.md` exist in the repository, local filesystem, or remote `origin`.
- **Expected behavior:** All three frozen G1 handoff documents committed and accessible for direct inspection before contract freeze sign-off.
- **Technical impact:** Cannot verify Member 2's latest validation schema, persistence linkage, idempotency, multipart/file hashing, or crypto handoff; blocks `G1 — Contract Freeze`.
- **Required resolution:** Member 2 must commit and push `docs/member-2-contract-freeze.md`, `docs/member-2-persistence-handoff.md`, and `docs/member-2-crypto-handoff.md` (alongside latest branch code) before re-audit.
- **Responsible member:** Member 2.

### F-02 — Unprotected Live `public.evidence_events` Table and Permissive Default ACLs
- **Severity:** `CRITICAL`
- **File / Ref Reference:** Supabase live DB `avpyrhawufdxgzbnqfhd` (`public.evidence_events`), [supabase/migrations/20261227181308_create_evidence_events.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/supabase/migrations/20261227181308_create_evidence_events.sql)
- **Observed behavior:** Verified live at audit time: `public.evidence_events` has `relrowsecurity = false`, active advisor error `rls_disabled_in_public` (`0013_rls_disabled_in_public`), `0` RLS policies, and `DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE` granted to `anon`, `authenticated`, and `service_role`. `pg_default_acl` in `public` (`postgres` and `supabase_admin`) grants `arwdDxtm` on tables, `X` on functions, and `rwU` on sequences to `anon` and `authenticated`.
- **Expected behavior:** RLS enabled with strict owner + disclosed-employer policies, `anon` revoked completely, `authenticated` minimum privileges only, and restrictive `pg_default_acl` in `public`.
- **Technical impact:** Any client holding the public Supabase anon key can read or destroy all `public.evidence_events` data directly via PostgREST, and any new migration table in `public` defaults to public exposure unless explicit `REVOKE ALL` runs.
- **Required resolution:** Ship Member 3 P0 migration tightening `pg_default_acl`, revoking `anon`/`authenticated` grants, adding `candidate_id`/`actor_id`/`inserted_at`, and enabling RLS.
- **Responsible member:** Member 3.

### F-03 — Unauthenticated Evidence API Using Service-Role Key (RLS Bypass)
- **Severity:** `CRITICAL`
- **File / Ref Reference:** [app/api/evidence/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/route.ts), [app/api/evidence/[id]/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/%5Bid%5D/route.ts), [lib/evidence/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts#L22-L62), [lib/evidence/repository.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/repository.ts#L25-L62), [lib/supabase/server.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/server.ts#L34-L45)
- **Observed behavior:** `GET /api/evidence`, `POST /api/evidence`, and `GET /api/evidence/[id]` accept anonymous requests and query PostgREST via `SUPABASE_SERVICE_ROLE_KEY`, which unconditionally bypasses RLS.
- **Expected behavior:** All routes require verified Bearer JWT authentication, role verification, server-side candidate ownership (`candidate_id = actor.userId`) or active employer `disclosureId` scoping, legacy `NULL` rejection, and user-scoped Supabase clients for reads/writes where RLS applies.
- **Technical impact:** Even after Member 3 enables RLS on `public.evidence_events`, leaving these routes unchanged leaks every candidate's evidence cross-tenant and permits unauthenticated writes.
- **Required resolution:** Implement [docs/evidence-api-security-remediation-plan.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/evidence-api-security-remediation-plan.md) once Member 3 applies `candidate_id` + RLS.
- **Responsible member:** Member 1 (with Member 3 schema dependency).

### F-04 — Validation Endpoint Ignores `app_metadata.role` and UUID Identity; Auth Authenticator Defaults Missing Role to Candidate
- **Severity:** `HIGH`
- **File / Ref Reference:** `47390ea:lib/validation/supabase.ts:15-24`, [lib/auth/authenticator.ts#L13-L19](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts#L13-L19)
- **Observed behavior:** Member 2's `SupabaseValidationAuthenticator.userIdForBearerToken` inspects only `typeof body.id === "string"` and omits `app_metadata.role` checks and UUID format checks. Member 1's `resolveServerRole` defaults missing or unrecognized `app_metadata.role` values to `"candidate"`.
- **Expected behavior:** Both authenticators verify `z.uuid()` on `user.id` and enforce explicit server-controlled `app_metadata.role` claims, failing closed (`403 FORBIDDEN`) on missing, unrecognized, or unauthorized roles (`employer`/`reviewer` attempting candidate writes).
- **Technical impact:** In `47390ea`, authenticated employers or reviewers can create candidate validation rows using their own UUID as `candidateId`; in `7cc3fc3`, accounts without explicit role claims silently receive `"candidate"` privileges.
- **Required resolution:** Require explicit `"candidate"` role in Member 2 validation handler and remove default-to-`"candidate"` fallback in Member 1 `resolveServerRole` (after Auth user claim provisioning).
- **Responsible member:** Member 2 & Member 1.

### F-05 — Missing Database Tables, Unapplied Atomic Proof Migration, and Unwired `SupabaseAtomicProofRepository`
- **Severity:** `HIGH`
- **File / Ref Reference:** Live Supabase `avpyrhawufdxgzbnqfhd` (`schema_migrations` = `20261227181308`), [docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql), [lib/proof/runtime.ts#L121](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts#L121), `.env.local`
- **Observed behavior:** Tables `crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`, and `evidence_validation_results`, plus RPC `create_evidence_proof_atomic(...)` do not exist in live Supabase. `createRuntimeProofHandlers` still uses two-step non-atomic `SupabaseProofRepository`, and `.env.local` lacks `SUPABASE_ANON_KEY`, `WORKFLOW_ATLAS_SIGNING_KEY_ID`, and `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`.
- **Expected behavior:** Atomic single-transaction proof + item persistence, key registry, disclosure, validation, and audit tables migrated cleanly with RLS; runtime wired to `SupabaseAtomicProofRepository`.
- **Technical impact:** Live proof generation, verification, disclosure checks, audit logging, and validation persistence all fail closed (`503`), and two-step PostgREST inserts remain vulnerable to network interruption between `evidence_proofs` and `evidence_proof_items`.
- **Required resolution:** Member 3 applies P0 `evidence_events` ownership + atomic proof/validation migrations; Ops provisions missing env/signing keys; Member 1 switches runtime to `SupabaseAtomicProofRepository`.
- **Responsible member:** Member 3, Infrastructure Owner, Member 1.

### F-06 — Evidence ID (`uuid` vs `text`) and Canonical Field Constraint Mismatches (`durationMinutes`, Timestamp, Length, Trimming)
- **Severity:** `HIGH`
- **File / Ref Reference:** `47390ea:lib/validation/evidence.ts:15-38,56`, `47390ea:docs/evidence-validation.md:56`, [lib/crypto/verify.ts#L41-L67](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/verify.ts#L41-L67), [lib/validation/evidence.ts#L3-L13](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/validation/evidence.ts#L3-L13), [lib/contracts/evidence-reconciliation.ts#L16-L24](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/contracts/evidence-reconciliation.ts#L16-L24)
- **Observed behavior:** `47390ea` permits arbitrary text `event.id`, `durationMinutes >= 0` (including `0` and values `> 2147483647`), `Date.parse()` timestamps without timezone offset or millisecond precision cap, and untrimmed unbounded `title`/`description`/`evidenceReference`. Member 1, Layer 1 (`85c19c4`), and live `public.evidence_events` require UUIDs, `duration_minutes` `1..2147483647`, `MILLISECOND_OR_COARSER_OFFSET_ISO` UTC-normalized timestamps, and trimmed `200`/`4000`/`2048` caps.
- **Expected behavior:** Reconciled validation enforces strict `reconciledEvidenceEventSchema` rules before accepting submissions for downstream evidence/proof workflows, preserving RFC 8785 JCS determinism (`canonicalize.ts`).
- **Technical impact:** Submissions marked `valid: true` (`validated`) fail PostgreSQL `CHECK`/UUID constraints and fail Layer 1 `verifyEvidenceProof` (`INVALID_INPUT`) or produce mismatched digests across pre-trim vs post-trim payloads.
- **Required resolution:** Member 2 updates validator to match `reconciledEvidenceEventSchema` bounds (or explicitly partitions client tracking ID as `submitted_event_id text` strictly outside `NormalizedEvidencePayloadV1.id`).
- **Responsible member:** Member 2 (with Member 1 review).

### F-07 — Validation Result Type Divergence (`EvidenceValidationResult` vs Shared `ValidationResult`) and DB Naming Conflict
- **Severity:** `HIGH`
- **File / Ref Reference:** [types/evidence.ts#L28-L33](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/evidence.ts#L28-L33), `47390ea:types/validation.ts:29-39`, `47390ea:lib/validation/supabase.ts:40-48`, `5699131:docs/database-schema-review.md` §5
- **Observed behavior:** Shared `ValidationResult` defines `{ eventId, status: "validated"|"suspicious"|"needs_review", confidence: number, reasons: string[] }`, whereas Member 2's `EvidenceValidationResult` defines `{ id?, actorId?, eventId, evidenceReference?, schemaVersion, validatorVersion, status: "validated"|"needs_review", valid: boolean, issues: ValidationIssue[], createdAt }` and inserts `failure_reasons` into `evidence_validation_results`.
- **Expected behavior:** Unambiguous separation between metadata validation results and behavioral confidence/sentinel results without fabricating synthetic `confidence` values, paired with reconciled SQL column names (`issues` vs `failure_reasons`, `submitted_event_id` vs nullable `event_id uuid`).
- **Technical impact:** Casting between the two types breaks downstream consumers/DB queries and hides validation failure provenance.
- **Required resolution:** Rename/scope Member 2's API contract distinctly (reserve shared `ValidationResult` for future confidence/sentinel evaluation without fake scores), and freeze exact SQL column names jointly with Member 3.
- **Responsible member:** Member 2 & Member 3 (with Member 1 coordination).

### F-08 — Validation Idempotency Lacks `request_digest` Replay Behavior
- **Severity:** `HIGH`
- **File / Ref Reference:** `47390ea:lib/validation/http.ts:49-60`, `47390ea:lib/validation/supabase.ts:36-62`, [lib/proof/orchestrator.ts#L290-L316](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L290-L316), [docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql#L301-L321](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql#L301-L321)
- **Observed behavior:** `47390ea` enforces `UNIQUE (actor_id, idempotency_key)` and throws `409 duplicate_submission` (`DuplicateValidationSubmissionError`) for **every** duplicate `Idempotency-Key` without checking payload equivalence. Also note a secondary edge case in proposed `create_evidence_proof_atomic`: step 3 (`p_reuse_active_by_digest = true`) replays an existing active row under a second `idempotency_key` without persisting an alias for that second key.
- **Expected behavior:** Same key + same canonical `request_digest` replays the stored result; same key + different `request_digest` fails with `409 CONFLICT`.
- **Technical impact:** Transient client network retries after DB commit fail with `409` on validation, breaking safe retry guarantees.
- **Required resolution:** Add `request_digest` (`SHA-256(JCS(...))`) lookup/storage on `evidence_validation_results` (replaying on exact match, `409` on mismatch), and track multi-key active-digest aliases cleanly if needed in atomic proof RPC.
- **Responsible member:** Member 2 & Member 3 (validation), Member 1 (RPC refinement).

### F-09 — Unbound Client File Metadata vs File Integrity & Missing Storage Isolation
- **Severity:** `HIGH`
- **File / Ref Reference:** `47390ea:docs/evidence-validation.md:27,65,71`, `47390ea:lib/validation/evidence.ts:40-53`, live Supabase `storage.buckets` (`0` rows)
- **Observed behavior:** `47390ea` accepts spoofable JSON `file` metadata (`fileName`, `contentType`, `sizeBytes`) without inspecting bytes, storing objects, or computing byte SHA-256 digests. `evidenceReference` is free text (`1..2048`).
- **Expected behavior:** For binary evidence files: private storage bucket, server magic-byte/MIME/size checks, raw byte `SHA-256`, immutable non-reused `(bucket, object_key)` identity, and explicit schema v2 (`evidenceSchemaVersion = 2`) if file hashes become part of signed proofs. Never treat `evidenceReference` as a digest.
- **Technical impact:** Client claims about uploaded files are unverified and cryptographically unbound to `evidence_proofs`.
- **Required resolution:** Confirm MVP metadata-only scope vs binary upload pipeline; keep frozen `v1` payload scoped to metadata until `evidence_files` + Storage RLS + `v2` signed envelope contract are approved.
- **Responsible member:** Member 2, Member 3, Member 1.

### F-10 — Disclosure Invariant Gaps, Audit Immutability Trigger Omission, and RPC Permission Scope
- **Severity:** `HIGH`
- **File / Ref Reference:** [docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql#L118-L130,L199-L234,L276-L409](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql)
- **Observed behavior:** In the unapplied atomic migration proposal:
  - Positive controls (`VERIFIED` in SQL): `create_evidence_proof_atomic` sets `SECURITY DEFINER`, `SET search_path = pg_catalog, public`, revokes from `public, anon, authenticated`, grants `EXECUTE` strictly to `service_role`, uses `pg_advisory_xact_lock`, requires `p_candidate_id = p_actor_id`, rejects `e.candidate_id IS NULL`, verifies active `crypto_signing_keys`, and commits proofs + items atomically.
  - Gaps found: (1) fails unless `evidence_events.candidate_id` exists; (2) `evidence_disclosures` lacks `CHECK (candidate_id <> grantee_id)`, `CHECK (expires_at IS NULL OR expires_at > created_at)`, `CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))`, and duplicate/FK validation across `evidence_ids uuid[]`; (3) `proof_audit_events` lacks a `BEFORE UPDATE OR DELETE` trigger blocking mutations under `service_role` bugs.
- **Expected behavior:** Defense-in-depth table constraints on `evidence_disclosures` and append-only trigger enforcement on `proof_audit_events`, sequenced after `evidence_events.candidate_id`.
- **Technical impact:** Self-disclosure/inconsistent revocation timestamps and accidental `service_role` mutation of audit history are not prevented at the DB engine layer.
- **Required resolution:** Update migration SQL prior to promoting from `docs/proposals/` into `supabase/migrations/`.
- **Responsible member:** Member 3 (with Member 1 review).

### F-11 — Split-Route TOCTOU Risk & Validation Eligibility Boundary
- **Severity:** `MEDIUM`
- **File / Ref Reference:** `47390ea:app/api/v1/evidence/validate/route.ts`, [lib/proof/orchestrator.ts#L211-L263](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L211-L263), [docs/integration-readiness.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/integration-readiness.md)
- **Observed behavior:** `47390ea` writes validation rows without writing `evidence_events`; `POST /api/proofs` does not check `evidence_validation_results`.
- **Expected behavior:** Either validate inside `POST /api/evidence` before event insertion (single authoritative flow) or run `Create evidence (canonical UUID assigned) -> validate bound to (event_id uuid, payload_digest) -> createProof requiring valid === true & issues.length === 0`.
- **Technical impact:** Split unlinked validation permits validating one payload (`"evt-1"`) and signing a different persisted `evidence_events` row.
- **Required resolution:** Freeze pipeline sequence and `(event_id uuid, payload_digest)` validation binding before enabling proof-eligibility gating.
- **Responsible member:** Member 2, Member 1, Member 3.

### F-12 — Module Collision, Test Runner Divergence, and Member 4 API Error Parsing Mismatch
- **Severity:** `MEDIUM`
- **File / Ref Reference:** [lib/validation/evidence.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/validation/evidence.ts), `47390ea:lib/validation/evidence.ts`, `ccd1fc6:components/api/evidence-contracts.ts:55-61`, `ccd1fc6:components/api/evidence-client.ts`
- **Observed behavior:** Conflicting `lib/validation/evidence.ts` module path; `47390ea` uses `node:test` + `.ts` import suffixes vs `7cc3fc3` Vitest; `ccd1fc6:parseEvidenceApiError` rejects all error codes except `"INVALID_REQUEST"`, `"NOT_FOUND"`, and `"INTERNAL_ERROR"`, and sends no `Authorization: Bearer` header. `47390ea` uses lowercase error codes and unwrapped `422` validation JSON.
- **Expected behavior:** Distinct module filenames (`evidence-creation.ts` vs `evidence-metadata.ts`), reconciled Vitest suite, Bearer token propagation, and aligned `{ error }` parsing across Member 1, 2, and 4.
- **Technical impact:** Direct branch merge fails; Member 4 UI misclassifies `401`/`403`/`409`/`422`/`503` responses as generic `HTTP_ERROR`.
- **Required resolution:** Rename conflicting validation modules, reconcile error code taxonomy cleanly across docs/clients, and keep `NEXT_PUBLIC_EVIDENCE_API_READS=false` until end-to-end auth & RLS pass.
- **Responsible member:** Member 1, Member 2, Member 4.

---

## 8. Database Dependencies

- Immediate P0 migration required on live `avpyrhawufdxgzbnqfhd`: lock down `public` `pg_default_acl`, `REVOKE ALL` on `public.evidence_events` from `anon`/`authenticated`, add `candidate_id uuid`, `actor_id uuid`, `inserted_at timestamptz`, index `(candidate_id, timestamp DESC, id DESC)`, and enable strict RLS.
- Apply reconciled [20261229000000_atomic_proof_persistence.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql) with `proof_audit_events` immutability triggers and `evidence_disclosures` invariant checks.
- Reconcile and deploy `evidence_validation_results` schema (`submitted_event_id text`, nullable `event_id uuid` FK, `payload_digest`, `request_digest`, `issues`/`failure_reasons`, `UNIQUE (actor_id, idempotency_key)`).
- Provision storage buckets and `evidence_files` only when binary uploads enter active scope.

---

## 9. Crypto Integration Dependencies

- Keep the 6 accepted Layer 1 baseline files (`85c19c4`) frozen and unmodified.
- Hold wiring `evidence_validation_results` gating inside `ProofOrchestrationService.createProof` until `f6b534bda` docs (`docs/member-2-crypto-handoff.md`) and DB migrations confirm UUID + digest binding.
- Switch [lib/proof/runtime.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts) from `SupabaseProofRepository` to `SupabaseAtomicProofRepository` in sync with DB RPC deployment.
- Keep `issuerTrust: "not_assessed"` strictly separated from `cryptographicValidity` (`validation === "validated"` never implies real-world issuer identity or factual truth).
- Remediate `resolveServerRole` in [lib/auth/authenticator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts#L13-L19) so missing roles fail closed (`403`).

---

## 10. Frontend Integration Dependencies

- Member 4 (`ccd1fc6`) must add Supabase Auth session acquisition and forward `Authorization: Bearer <jwt>` headers in `ccd1fc6:components/api/evidence-client.ts`.
- Update `parseEvidenceApiError` (`ccd1fc6:components/api/evidence-contracts.ts`) to support `UNAUTHORIZED`, `AUTH_UNAVAILABLE`, `FORBIDDEN`, `CONFLICT`, `PAYLOAD_TOO_LARGE`, `SIGNING_UNAVAILABLE`, `SERVICE_UNAVAILABLE`, plus Member 2's reconciled `422` validation result envelope (and suppress synthetic demo fallback on `401`/`403`).
- Keep `NEXT_PUBLIC_EVIDENCE_API_READS=false` until G1 freeze, DB RLS, Evidence API auth, and `/api/proofs*` integration pass acceptance checks.

---

## 11. Required Corrections

1. **Member 2 (Immediate P0 to unblock G1):** Commit & push `docs/member-2-contract-freeze.md`, `docs/member-2-persistence-handoff.md`, `docs/member-2-crypto-handoff.md`, and latest validation code; align validator bounds with `reconciledEvidenceEventSchema` (`uuid` ID, `1..2147483647` duration, trimmed `200`/`4000`/`2048` lengths, millisecond offset ISO timestamps); enforce `app_metadata.role === "candidate"`; add `request_digest` idempotency replay; rename `lib/validation/evidence.ts` and include `candidateId` in `docs/evidence-validation.md` examples.
2. **Member 3 (Database/Infra):** Execute P0 `evidence_events` privilege revocation + `pg_default_acl` + ownership/RLS migration; reconcile `evidence_validation_results` & hardened atomic proof/audit/disclosure migration (`20261229000000`).
3. **Member 1 (Integration/Crypto):** Harden `resolveServerRole` to fail closed without default `"candidate"` promotion; remediate `/api/evidence*` per [docs/evidence-api-security-remediation-plan.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/evidence-api-security-remediation-plan.md) once DB ownership lands; wire `SupabaseAtomicProofRepository`; re-audit once Member 2 pushes the missing G1 documents.
4. **Member 4 (Frontend):** Align `evidence-contracts.ts` error/status parsers and add Bearer authentication + disclosure/proof client wiring after G1 freeze.

---

## 12. Decisions Requiring Joint Approval

1. **Canonical Pipeline Order:** Validate inside `POST /api/evidence` prior to persistence vs two-step `POST /api/evidence -> POST /api/v1/evidence/validate` bound by `(event_id uuid, payload_digest)`.
2. **Proof Eligibility Gate:** Whether `POST /api/proofs` requires a matching persisted `status === "validated"` row in `evidence_validation_results`.
3. **Dual-ID & Validation Schema Freeze:** Confirm `submitted_event_id text` vs canonical `event_id uuid`, `issues` vs `failure_reasons`, and superseding/scoping `EvidenceValidationResult` vs shared `ValidationResult`.
4. **Unified API Error Contract:** Harmonize Member 2 lowercase codes / unwrapped `422` vs Member 1 `{ error }` uppercase codes for Member 4 consumption.
5. **MVP File Scope:** Metadata-only `evidenceReference` + `file` JSON metadata for `v1` vs binary upload bucket + byte SHA-256 + future `evidenceSchemaVersion = 2`.

---

## 13. Final Verdict

### **Verdict: `BLOCKED`**

**Blocking grounds:**
1. All three mandatory G1 review documents (`docs/member-2-contract-freeze.md`, `docs/member-2-persistence-handoff.md`, `docs/member-2-crypto-handoff.md`) and Member 2's uncommitted/updated revision are missing and inaccessible from both workspace and remote Git refs.
2. Independently verified code at Member 2's latest pushed ref (`47390ea`) fails cryptographic, persistence, idempotency, and RBAC requirements (`F-04`, `F-06`, `F-07`, `F-08`, `F-09`).
3. Live Supabase (`avpyrhawufdxgzbnqfhd`) currently has RLS disabled on `public.evidence_events` with `ALL` granted to `anon`/`authenticated`, `/api/evidence*` runs unauthenticated over `service_role`, and proof/validation/disclosure/audit persistence tables remain unapplied (`F-02`, `F-03`, `F-05`).
