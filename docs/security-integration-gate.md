# Security Gate and Integration Readiness Audit

**Audit target:** `feature/crypto-integration` at commit `1074de9` (`WorkFlow-Atlas`)  
**Supabase project inspected (read-only):** `avpyrhawufdxgzbnqfhd` (`WorkFlow-Atlas`, `eu-west-1`, PostgreSQL 17.12)  
**Gate verdict:** **BLOCKED — DO NOT ENABLE LIVE USER DATA OR DEPLOY TO PRODUCTION**

---

## 1. Executive Summary

While the Layer 1 cryptographic verification core (`85c19c4`) and Member 1 proof/signing orchestration (`1074de9`) pass static typechecking, unit/mocked-integration suites (74 tests), and production build with zero private-key leakage into client bundles, **end-to-end security and live integration remain blocked** across database isolation, Evidence API authentication, runtime credentials, and unfinished Member 2/3/4 dependencies.

Most critically:
1. `GET /api/evidence`, `POST /api/evidence`, and `GET /api/evidence/[id]` are **completely unauthenticated and unscoped**, while using `SUPABASE_SERVICE_ROLE_KEY`.
2. Live `public.evidence_events` in Supabase has **Row Level Security (`RLS`) disabled**, **no `candidate_id` or `actor_id` columns**, and **`anon`/`authenticated` roles hold all 7 privileges (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`)**.
3. Required proof, signing-key registry, disclosure, audit, and validation tables **do not exist** in Supabase, and runtime environment configuration (`.env.local`) lacks `SUPABASE_ANON_KEY`, `WORKFLOW_ATLAS_SIGNING_KEY_ID`, and `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`.

---

## 2. Verified Findings

### 2.1 Task 1 — Evidence API Security Audit

Inspected [app/api/evidence/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/route.ts), [app/api/evidence/[id]/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/[id]/route.ts), [lib/evidence/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts), [lib/evidence/repository.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/repository.ts), [lib/validation/evidence.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/validation/evidence.ts), and [lib/supabase/server.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/server.ts):

1. **Evidence reads require authentication?** **NO.** `createEvidenceHandlers(evidenceRepository).list` and `.get` accept unauthenticated `Request` objects with zero Bearer/session validation.
2. **Evidence writes require authentication?** **NO.** `createEvidenceHandlers(evidenceRepository).create` inserts validated JSON directly without verifying any user session or token.
3. **Candidate ownership enforced server-side?** **NO.** `EvidenceRow`, `CreateEvidenceRequest`, `createEvidenceSchema`, and `evidenceRepository` contain no `candidate_id` or `actor_id` columns or predicates.
4. **Employer access limited to disclosed evidence?** **NO.** `/api/evidence` and `/api/evidence/[id]` have no role checks or disclosure filtering; any caller receives all rows.
5. **Service-role access bypasses intended authorization?** **YES.** `getSupabaseClient()` uses `SUPABASE_SERVICE_ROLE_KEY`, which bypasses PostgREST RLS unconditionally. Even after RLS is enabled on `public.evidence_events`, these handlers will leak or allow mutation of any row unless rewritten to authenticate and enforce ownership/disclosure scoping.
6. **Legacy records fail closed?**
   - On `/api/evidence*`: **NO** — all rows are returned regardless of missing ownership.
   - On `/api/proofs*`: **YES** — `SupabaseEvidenceReadAdapter.getEventsByIds` maps missing/null `candidate_id` to `null`, and `ProofOrchestrationService.createProof` rejects `found.candidateId === null` with `403 FORBIDDEN`.

### 2.2 Task 2 — Supabase Read-Only Security Verification

Verified via read-only SQL and Supabase MCP inspection on project `avpyrhawufdxgzbnqfhd`:

- **Tables in `public`:** Only `public.evidence_events` (`0` rows). Columns: `id`, `persona`, `event_type`, `title`, `description`, `timestamp`, `duration_minutes`, `source`, `evidence_reference`. No ownership (`candidate_id`, `actor_id`) or DB insertion timestamp (`inserted_at`) columns exist.
- **RLS & Policies:** `pg_class` confirms `relrowsecurity = false` and `relforcerowsecurity = false` on `public.evidence_events`; `pg_policies` in `public` is empty (`[]`).
- **Active Security Advisor:** `get_advisors(type: "security")` reports `rls_disabled_in_public` (`level: ERROR`, lint `0013_rls_disabled_in_public`, observed `2026-12-29T03:55:36.188Z`).
- **Role Grants & Default ACLs:**
  - `information_schema.role_table_grants` confirms `anon`, `authenticated`, and `service_role` each hold `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, and `TRIGGER` on `public.evidence_events`.
  - `pg_default_acl` in schema `public` (for `postgres` and `supabase_admin`) grants `arwdDxtm` (`ALL`) to `anon` and `authenticated` on newly created tables (`defaclobjtype = 'r'`), `X` on functions, and `rwU` on sequences by default.
  - `public` schema ACL grants `USAGE` to `PUBLIC`, `anon`, and `authenticated`.
- **Migrations:** `supabase_migrations.schema_migrations` contains only `20261227181308` (`create_evidence_events`).
- **Auth & Storage:** `auth.users` has `0` rows; `storage.buckets` has `0` rows; `storage.objects` has `0` policies. `vault.secrets` exists (`0` rows).
- **Missing Persistence Tables:** `crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`, and `evidence_validation_results` **do not exist**.

### 2.3 Task 3 — Signing Boundary Audit

Inspected [lib/crypto/signing-boundary.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/signing-boundary.ts), [lib/crypto/key-registry.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/key-registry.ts), [lib/crypto/server-guard.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/server-guard.ts), [lib/proof/runtime.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts), [app/api/crypto/keys/[keyId]/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/crypto/keys/[keyId]/route.ts), `.next/static/`, and `.env.local`:

- **Client bundle isolation:** Scan of `.next/static` production client chunks returned **0 matches** for `SUPABASE_SERVICE_ROLE_KEY`, `WORKFLOW_ATLAS_SIGNING`, `createIsolatedEd25519SigningBoundary`, `createPrivateKey`, or `PRIVATE KEY`. Source scan confirmed server env variables are referenced only in server modules, guarded by `assertServerOnlyExecution()` and `runtime = "nodejs"` on route handlers. (Note: Next.js compile-time `server-only` package is not yet in `package.json`, so isolation relies on import boundaries and runtime guards.)
- **Logging hygiene:** Zero `console.*` calls exist across `app/`, `lib/`, `types/`, and `components/`. Error classes and `sanitizeAuditMetadata` omit PEM/key material and strip `private|secret|token|password|passwd|apikey|service_role|pem` fields.
- **Key ID resolution & SPKI matching:** `createIsolatedEd25519SigningBoundary` encapsulates the PKCS#8 `KeyObject` inside a closure, enforces `keyRecord.keyId === configuredKeyId`, validates `evaluateKeyForSigning(record, now)` (`active` state only, within `[notBefore, notAfter]`), verifies `timingSafeEqual` between derived and registered SPKI DER, and runs post-sign verification before returning.
- **Unknown, revoked & rotated keys:** Unknown keys (`KEY_NOT_FOUND`), compromised keys (`KEY_REVOKED`), expired keys (`KEY_EXPIRED`), and rotated keys past grace (`KEY_ROTATED`) fail closed; historical verification via `historical_audit` + `db_verified_at` preserves pre-rotation proofs while failing compromised keys retroactively.
- **Key-resolver precedence flaw (High operational risk):** In [lib/proof/runtime.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts) (`CompositeKeyResolver([envResolver, SupabaseKeyResolver])`), `envResolver` is queried **before** `SupabaseKeyResolver`. If the same `keyId` exists in both `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON` and `crypto_signing_keys`, revoking or rotating that key in Supabase would be masked by the stale static env entry.
- **Single-key env custody limitation:** `createEnvSigningBoundary` binds one PKCS#8 key in process env without a KMS/HSM provider; rotating the active key requires coordinated process env update and DB update.
- **Signing request auth & failure handling:** `POST /api/proofs` requires valid Bearer JWT (`actor.role === "candidate"`), candidate ownership of all `evidenceIds`, and pre-persistence Layer 1 `verifyEvidenceProof` (`ingestion` context) pass before inserting a proof row. Signing failures return `503 SIGNING_UNAVAILABLE` and never persist partial proofs.
- **Environment sufficiency:** `.env.local` defines only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. `SUPABASE_ANON_KEY`, `WORKFLOW_ATLAS_SIGNING_KEY_ID`, `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`, and `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON` are missing; live auth (`503 AUTH_UNAVAILABLE`) and live signing (`503 SIGNING_UNAVAILABLE`) fail closed today.

### 2.4 Task 4 — API & Persistence Audit

Inspected [lib/proof/orchestrator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts), [lib/proof/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/handlers.ts), [lib/supabase/crypto-adapters.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts), [lib/auth/authenticator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts), [lib/disclosure/authorization.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/disclosure/authorization.ts), and [lib/audit/repository.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/audit/repository.ts):

- **Non-atomic proof + item persistence (`SupabaseProofRepository.createProof`):** Inserts `evidence_proofs` and `evidence_proof_items` in two separate PostgREST HTTP requests. Although an `evidence_proof_items` error triggers a compensating delete, a crash or network loss between requests can orphan an `evidence_proofs` row without `evidence_proof_items`.
- **Active-proof deduplication race:** `findActiveByRequestDigest` checks for an existing active proof for `(candidateId, keyId, requestDigest)` prior to signing, but without a DB partial unique index (`(candidate_id, key_id, request_digest) where status = 'active'`), concurrent requests with distinct `Idempotency-Key` headers can both insert active proofs.
- **`listForSharedEvidence` empty-array filtering:** `SupabaseProofRepository.listForSharedEvidence` relies on the proposed `cardinality(evidence_ids) between 1 and 1000` check constraint when querying PostgREST `.containedBy("evidence_ids", shared)`; adding an explicit non-empty array filter in PostgREST (`not("evidence_ids", "eq", "{}")`) is safer defense-in-depth against unreviewed table schemas.
- **Standalone verification (`POST /api/proofs/verify`):** Requires authentication (`401`/`503`). Evaluates caller-supplied payloads in `ingestion` context (ignoring `claimedSignedAt`). For `employer` callers, enforces `DisclosureAuthorizationPort` when `disclosureId` is supplied, and reads zero DB evidence/proof records when `disclosureId` is omitted.
- **Unauthenticated public key endpoint (`GET /api/crypto/keys/[keyId]`):** Intentional for independent public-key resolution, but allows unauthenticated `keyId` probing against DB until rate limiting or caching is added.
- **Audit persistence dependency:** `ProofOrchestrationService` awaits `auditRepository.record(...)` synchronously. Until `proof_audit_events` exists, audit write failures turn denied/failed operations into `503 SERVICE_UNAVAILABLE` (fail-closed, never leaking data, but masks `403`/`404` status codes).
- **Cross-member unfinished assumptions:**
  - **Member 2:** `origin/feature/evidence-validation` (`47390ea`) is unmerged, collides on `lib/validation/evidence.ts`, allows `durationMinutes >= 0` and non-UUID `event.id`, and has no `evidence_validation_results` table in Supabase. Also undecided whether proof creation requires prior `validated` status in `evidence_validation_results`.
  - **Member 3:** No ownership columns, RLS, `crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`, or storage buckets exist in Supabase; Supabase Auth `app_metadata.role` (`candidate`, `employer`, `reviewer`) and disclosure grant creation/revocation APIs do not exist yet.
  - **Member 4:** `origin/integration/frontend-reconciliation` (`ccd1fc6`) is unmerged, keeps `NEXT_PUBLIC_EVIDENCE_API_READS=false`, has no login/session token propagation, and relies on synthetic demo screens for disclosure, proof verification, and reviewer queue.

---

## 3. Unverified Assumptions

1. **Live Supabase RLS & PostgREST behavior:** Cannot be tested until Member 3's migrations and policies are applied.
2. **Real Supabase Auth JWT claims (`app_metadata.role`, `sub` UUID):** Verified only against mocked `/auth/v1/user` responses (`auth.users` currently has `0` rows).
3. **Production KMS/HSM or Vault signing custody:** Only in-process PKCS#8 `EnvSigningKeyBoundary` exists; external KMS/HSM latency, key-rotation rollout, and secret rotation are unverified.
4. **Combined branch build & test runner:** `origin/feature/evidence-validation` and `origin/integration/frontend-reconciliation` use `node --test` and diverge from `feature/crypto-integration` (`vitest`); combined workspace compilation and tests are unverified.
5. **File upload & storage integrity:** `storage.buckets` is empty and Member 2/3 multipart/file storage lifecycle remains unimplemented and unverified.

---

## 4. Risk Register

| Severity | Finding | Affected Files / Tables | Impact | Responsible Member |
| --- | --- | --- | --- | --- |
| **CRITICAL** | `public.evidence_events` has RLS disabled, 0 policies, no `candidate_id`/`actor_id`, and `ALL` granted to `anon`/`authenticated` | Supabase `public.evidence_events`, [20261227181308_create_evidence_events.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/supabase/migrations/20261227181308_create_evidence_events.sql) | Anyone with the Supabase `anon` key can read, insert, update, delete, or truncate all evidence rows directly via PostgREST | **Member 3** (with Security Review) |
| **CRITICAL** | `GET /api/evidence`, `POST /api/evidence`, and `GET /api/evidence/[id]` are unauthenticated and use `SUPABASE_SERVICE_ROLE_KEY` | [app/api/evidence/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/route.ts), [app/api/evidence/[id]/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/[id]/route.ts), [lib/evidence/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts), [lib/evidence/repository.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/repository.ts), [lib/supabase/server.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/server.ts) | Unauthenticated callers can read and write evidence across all candidates, bypassing any future DB RLS | **Member 1 & Member 3** (with Member 2) |
| **CRITICAL** | `pg_default_acl` in schema `public` grants `ALL` table privileges to `anon` and `authenticated` automatically | Supabase `public` schema `pg_default_acl` | Any new table created without explicit `REVOKE ALL ... FROM anon, authenticated` and `ENABLE ROW LEVEL SECURITY` is immediately exposed | **Member 3** |
| **HIGH** | Required proof, key-registry, disclosure, audit, and validation tables do not exist in Supabase | `crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`, `evidence_validation_results` | Runtime proof generation, verification, disclosure enforcement, and audit logging fail closed (`503`) | **Member 3** (proof/audit/disclosure/keys) & **Member 2** (validation) |
| **HIGH** | `CompositeKeyResolver` checks static `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON` before `SupabaseKeyResolver` | [lib/proof/runtime.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts), [lib/supabase/crypto-adapters.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts) | Revoking or rotating a key in Supabase `crypto_signing_keys` can be masked if the same `keyId` remains active in env JSON | **Member 1** |
| **HIGH** | `SUPABASE_ANON_KEY` and server signing key credentials missing from `.env.local` | `.env.local`, [lib/auth/authenticator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts), [lib/crypto/signing-boundary.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/signing-boundary.ts) | Authentication (`401`/`503`) and proof signing (`503`) cannot run against live infrastructure | **Infra / Ops & Member 3** |
| **HIGH** | Non-atomic two-step insert (`evidence_proofs` + `evidence_proof_items`) across PostgREST | [lib/supabase/crypto-adapters.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts) | Crash between inserts can leave `evidence_proofs` without relational `evidence_proof_items` links | **Member 1 & Member 3** |
| **HIGH** | No disclosure creation/revocation/employer-read endpoints or reviewer authorization exist | `evidence_disclosures`, `/api/disclosures*`, `/api/reviewer*` | Steps 10–11 (candidate sharing & employer reading shared evidence) cannot operate live | **Member 3, Member 1 & Member 4** |
| **MEDIUM** | Cross-branch incompatibilities: `lib/validation/evidence.ts` collision, `durationMinutes` (`>= 1` vs `>= 0`), `event.id` (UUID vs text), Vitest vs `node:test` | `origin/feature/evidence-validation`, `origin/integration/frontend-reconciliation`, [lib/contracts/evidence-reconciliation.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/contracts/evidence-reconciliation.ts) | Merging Member 2 or Member 4 branches without reconciliation breaks tests/types/builds | **Member 1, Member 2 & Member 4** |
| **MEDIUM** | No DB partial unique constraint on `(candidate_id, key_id, request_digest) where status = 'active'` | `evidence_proofs` DDL proposal, [lib/proof/orchestrator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts) | Concurrent identical proof requests with distinct `Idempotency-Key` values can produce duplicate active proofs | **Member 1 & Member 3** |
| **MEDIUM** | Single in-process env key boundary without external KMS/HSM adapter | [lib/crypto/signing-boundary.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/signing-boundary.ts) | Key rotation requires coordinated server restart + DB key state update | **Member 1 & Infra / Ops** |
| **MEDIUM** | `listForSharedEvidence` PostgREST `.containedBy` relies on DB `cardinality(evidence_ids) >= 1` check | [lib/supabase/crypto-adapters.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts) | If DB constraint were omitted, empty `evidence_ids` rows would inflate `pagination.total` | **Member 1 & Member 3** |
| **MEDIUM** | Synchronous audit writes fail before `403`/`404` when `proof_audit_events` is absent | [lib/proof/orchestrator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts) | Auth denials return `503` until `proof_audit_events` migration is applied | **Member 3 & Member 1** |
| **LOW** | `GET /api/crypto/keys/[keyId]` is unauthenticated without rate limiting; `server-only` package not installed | [app/api/crypto/keys/[keyId]/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/crypto/keys/[keyId]/route.ts), [package.json](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/package.json) | Allows key-ID existence probing (`200` vs `404`); relies on runtime `assertServerOnlyExecution` rather than bundler build-time failure | **Member 1** |

---

## 5. Required Database Changes (Member 3 & Security Review Gate)

1. **Harden `public` schema defaults & `public.evidence_events`:**
   - Alter default privileges in `public` (or include explicit `REVOKE ALL ON public.<table> FROM anon, authenticated;` in every migration).
   - Add nullable `candidate_id uuid references auth.users(id) on delete restrict`, `actor_id uuid references auth.users(id) on delete restrict`, and `inserted_at timestamptz not null default now()` to `public.evidence_events`, plus index `(candidate_id, timestamp desc, id desc)`.
   - Revoke `anon` privileges on `public.evidence_events`, enable RLS (`ALTER TABLE public.evidence_events ENABLE ROW LEVEL SECURITY;`), and add policies restricting `SELECT`/`INSERT` to owning candidate (`candidate_id = (select auth.uid())`) and authorized employer reads via active, non-revoked, non-expired `evidence_disclosures` (`evidence_events.id = any(d.evidence_ids)`). Legacy `candidate_id IS NULL` rows must remain inaccessible to `anon` and `authenticated` roles.
2. **Apply additive tables from [docs/crypto-persistence-schema-proposal.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/crypto-persistence-schema-proposal.md):**
   - `public.crypto_signing_keys` (public SPKI keys only + lifecycle constraints)
   - `public.evidence_proofs` + `public.evidence_proof_items` + partial unique index `(candidate_id, key_id, request_digest) where status = 'active'`
   - `public.evidence_disclosures` (explicit candidate-to-employer sharing grants)
   - `public.proof_audit_events` (append-only audit log with update/delete revoked from non-service roles and trigger protection)
   - Reconciled `public.evidence_validation_results` (with Member 2)
3. **Add atomic PostgreSQL RPC `create_evidence_proof_with_items(...)`** so `evidence_proofs` and `evidence_proof_items` commit in one transaction.
4. **Provision Supabase Storage bucket & RLS** (when Member 2/3 finalize file uploads).

---

## 6. Required API & Backend Changes

1. **Evidence API (`/api/evidence` & `/api/evidence/[id]` — Member 1 & Member 3):**
   - Add `RequestAuthenticator` (`SupabaseBearerAuthenticator`) to `GET /api/evidence`, `POST /api/evidence`, and `GET /api/evidence/[id]`.
   - Enforce `candidateId === actor.userId` on writes; reject unauthenticated (`401`) and unconfigured (`503`) requests; scope candidate `GET` queries with `.eq("candidate_id", actor.userId)` (so `candidate_id IS NULL` legacy rows never match); support employer `GET` reads strictly via verified `disclosureId` grants.
   - Update `EvidenceRow` and `toEvidenceEvent` / repository contracts cleanly after Member 3's column migration.
2. **Key resolver precedence fix (`lib/proof/runtime.ts` — Member 1):**
   - Query `SupabaseKeyResolver` **before** static env `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON` (or disallow overlapping `keyId`s) so DB revocations/rotations cannot be overridden by static config.
3. **Atomic proof insert & non-empty array filter (`lib/supabase/crypto-adapters.ts` — Member 1):**
   - Wire `SupabaseProofRepository.createProof` to the atomic DB RPC once deployed, and add `.not("evidence_ids", "eq", "{}")` in `listForSharedEvidence`.
4. **Disclosure & validation APIs (Members 2, 3, 4 with Member 1):**
   - Add authenticated candidate disclosure CRUD (`POST /api/disclosures`, `GET /api/disclosures`, `DELETE /api/disclosures/[id]`) and employer shared-passport read endpoint (`GET /api/disclosures/[id]`).
   - Reconcile Member 2's `POST /api/v1/evidence/validate` (`lib/validation/evidence-metadata.ts` vs `lib/validation/evidence-creation.ts`, positive `durationMinutes >= 1`, UUID `event.id`, Vitest runner).
5. **Hardening (`Member 1`):**
   - Add `server-only` compile-time guard package to `package.json`, and add rate limiting/caching on `GET /api/crypto/keys/[keyId]`.

---

## 7. Required Tests Before Unblocking Live Integration

| Test Suite | Coverage Required | Owner |
| --- | --- | --- |
| Live Supabase RLS & Privilege Tests | `anon` blocked from all tables; Candidate A cannot read/write Candidate B or `candidate_id IS NULL` `evidence_events`, `evidence_proofs`, `proof_audit_events`; Employer B cannot read unshared rows or partial-disclosure proofs; `crypto_signing_keys` rejects private PEM inserts | **Member 3 & Member 1** |
| Evidence API Auth & Scoping Tests | `401` on missing/invalid Bearer token; `403` on cross-candidate or invalid `disclosureId`; candidate-scoped `total` pagination; legacy `candidate_id IS NULL` rows excluded | **Member 1** |
| Key Precedence & Atomic Proof Tests | DB `revoked` key overrides static env key; concurrent `Idempotency-Key` & `requestDigest` race tests; atomic proof + items transaction rollback | **Member 1** |
| Combined Validation + Proof Integration Tests | Reconciled Member 2 validation -> Member 1 creation -> signing -> verification flow (`201`/`422`/`409`) | **Member 2 & Member 1** |
| Frontend Live E2E & Trust-Boundary UI Tests | Candidate login -> submit -> sign -> disclose -> Employer verify (`NEXT_PUBLIC_EVIDENCE_API_READS=true`); verifies `issuerTrust: "not_assessed"` notice is rendered alongside cryptographic validity | **Member 4 & Member 1** |

---

## 8. Smallest Safe Sequence to Unblock Live End-to-End Integration

1. **Step 1 — Security Remediation & Schema Lock (Member 3 + Security Reviewer):**
   Revoke `anon`/`authenticated` default privileges on `public`, add `candidate_id`/`actor_id`/`inserted_at` + RLS to `public.evidence_events`, and apply the reviewed `crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`, and `evidence_validation_results` migrations + atomic proof RPC.
2. **Step 2 — Environment & Protected Key Provisioning (Infra / Ops + Member 3):**
   Provision `SUPABASE_ANON_KEY`, configure server-only `WORKFLOW_ATLAS_SIGNING_KEY_ID` + `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM` (or KMS signer), insert the matching SPKI public key into `crypto_signing_keys`, and assign verified `app_metadata.role` claims on test auth users.
3. **Step 3 — Backend Auth & Reconciliation (Member 1 + Member 2):**
   Authenticate and candidate/disclosure-scope `/api/evidence*`, flip `CompositeKeyResolver` to DB-first precedence, add disclosure CRUD endpoints, and reconcile Member 2's validation modules onto the shared repository contract.
4. **Step 4 — Frontend Reconciliation & E2E Acceptance (Member 4 + Member 1):**
   Merge Member 4's frontend branch, connect Supabase Auth sessions, wire Candidate Passport / Disclosure / Employer Verify views to `/api/evidence*`, `/api/disclosures*`, and `/api/proofs*`, and run the full live RLS + E2E acceptance suite before enabling `NEXT_PUBLIC_EVIDENCE_API_READS=true`.

---

## 9. Acceptance Gate Checklist

All conditions below must pass with observed evidence before unblocking merges to `main` or live candidate data:

- [ ] `public.evidence_events` has `rls_enabled = true`, ownership columns, and zero `anon` privileges.
- [ ] Every new `public` table has `rls_enabled = true`, `REVOKE ALL FROM anon, authenticated`, and tested policies.
- [ ] `GET/POST /api/evidence` and `GET /api/evidence/[id]` enforce Bearer authentication and server-side ownership/disclosure scoping.
- [ ] `CompositeKeyResolver` checks live `crypto_signing_keys` before static env fallback (or prohibits overlap).
- [ ] Atomic proof + item persistence RPC deployed and tested against concurrent requests.
- [ ] `SUPABASE_ANON_KEY` and protected Ed25519 signing credentials provisioned outside source and client bundles.
- [ ] Combined branch `typecheck`, unit tests, live RLS tests, E2E workflow tests, and `next build` pass on the reconciled integration commit.
