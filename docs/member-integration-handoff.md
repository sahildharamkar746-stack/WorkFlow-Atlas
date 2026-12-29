# WorkFlow-Atlas — Member 1 Final Integration Handoff

**Author:** Member 1 (Integration & Cryptography Lead)  
**Source branch:** `feature/crypto-integration` @ `dc1f5be`  
**Preserved Layer 1 baseline:** `85c19c4bfd3eae0b2a8e3e49763dde4e18485637`  
**Status legend used throughout this document:**
- **IMPLEMENTED & TESTED:** Present in `feature/crypto-integration@dc1f5be` and passing under `tsc --noEmit`, `vitest run` (with injected/mocked repositories), and `next build`.
- **IMPLEMENTED ON UNMERGED BRANCH:** Present only on another member's remote branch; not yet integrated into `feature/crypto-integration`.
- **PROPOSED:** Designed in documentation or staged SQL under `docs/proposals/`; not yet executed or applied.
- **UNVERIFIED / BLOCKED:** Cannot run end-to-end against live infrastructure until database migrations, RLS, secrets, or cross-member contracts are completed.

---

## 1. Current Implementation and Commit References

| Component / Branch | Revision | Status | Notes |
| --- | --- | --- | --- |
| `feature/crypto-integration` (`HEAD`) | `dc1f5be` | **IMPLEMENTED & TESTED** (unit/mocked) | Contains Evidence API foundation, Layer 1 crypto core, Layer 2 signing boundary, proof orchestration, auth/disclosure/audit contracts, Supabase adapters, and security audit/remediation docs. |
| Security remediation commits | `c30249d`, `bb55e84`, `dc1f5be` | **IMPLEMENTED & TESTED** | Preserved `docs/security-integration-gate.md` (`c30249d`), fixed DB-authoritative key resolver precedence & added `SupabaseAtomicProofRepository` (`bb55e84`), staged atomic RPC SQL proposal, Evidence API plan, and `server-only` evaluation (`dc1f5be`). |
| Crypto Layer 2 & API routes | `05c5d67`, `480e330`, `9bca839`, `1074de9` | **IMPLEMENTED & TESTED** | Protected Ed25519 signing boundary, key registry, `ProofOrchestrationService`, Next.js proof/key routes, mocked Supabase adapter tests, and schema/contract docs. |
| Layer 1 pure verification core | `85c19c4` (merged via `f51e656`) | **IMPLEMENTED & TESTED** (frozen baseline) | 6 preserved files (`types/crypto.ts`, `lib/crypto/canonicalize.ts`, `lib/crypto/hash.ts`, `lib/crypto/key-resolver.ts`, `lib/crypto/verify.ts`, `tests/crypto-verify.test.ts`); 0 diffs against `85c19c4`. |
| Member 2 (`origin/feature/evidence-validation`) | `47390ea` | **IMPLEMENTED ON UNMERGED BRANCH** | Branched from `6cf3a0a`; implements `POST /api/v1/evidence/validate` using `node --test` and targets unapplied `evidence_validation_results`. |
| Member 3 (`origin/feature/database-schema`) | `5699131` | **PROPOSED** | Branched from `6cf3a0a`; contains `docs/database-schema-review.md` and `docs/infrastructure-verification-plan.md` (no SQL migrations). |
| Member 4 (`origin/integration/frontend-reconciliation`) | `ccd1fc6` | **IMPLEMENTED ON UNMERGED BRANCH** | Branched from `6cf3a0a`; contains UI pages (`app/candidate/*`, `app/employer/*`, `app/reviewer/*`), read-only `components/api/*` behind `NEXT_PUBLIC_EVIDENCE_API_READS=false`, and `node --test` suite. |
| Live Supabase (`avpyrhawufdxgzbnqfhd`) | Migration `20261227181308` | **UNVERIFIED / BLOCKED** | Only `public.evidence_events` (`0` rows, RLS disabled, no ownership columns) exists. |

Verified local checks on `dc1f5be` (`feature/crypto-integration`):
- `npm run typecheck` (`tsc --noEmit`): passed (`0` errors).
- `npm test` (`vitest run`): passed (`10` test files, `85` tests—mocked Supabase/fetch clients).
- `npm run build` (`next build`): passed on identical code tree immediately prior to commits (`task-253`).

---

## 2. Exact APIs Implemented

### 2.1 Implemented in `feature/crypto-integration@dc1f5be`

| Method & Route | Handler / Source | Auth & Scope | Status |
| --- | --- | --- | --- |
| `POST /api/evidence` | [app/api/evidence/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/route.ts), [lib/evidence/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts) | **NONE** (security gap) | **IMPLEMENTED & TESTED** (against `evidence_events` without auth/ownership) |
| `GET /api/evidence` | [app/api/evidence/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/route.ts), [lib/evidence/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts) | **NONE** (security gap) | **IMPLEMENTED & TESTED** (unscoped) |
| `GET /api/evidence/{id}` | [app/api/evidence/[id]/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/%5Bid%5D/route.ts), [lib/evidence/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts) | **NONE** (security gap) | **IMPLEMENTED & TESTED** (unscoped) |
| `POST /api/proofs` | [app/api/proofs/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/proofs/route.ts), [lib/proof/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/handlers.ts) | Bearer JWT (`candidate`); `Idempotency-Key` UUID | **IMPLEMENTED & TESTED** (mocked/in-memory; **UNVERIFIED** live DB) |
| `GET /api/proofs` | [app/api/proofs/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/proofs/route.ts), [lib/proof/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/handlers.ts) | Bearer JWT (`candidate` own, or `employer` + `disclosureId`) | **IMPLEMENTED & TESTED** (mocked; **UNVERIFIED** live DB) |
| `GET /api/proofs/{id}` | [app/api/proofs/[id]/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/proofs/%5Bid%5D/route.ts), [lib/proof/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/handlers.ts) | Bearer JWT (owner `candidate` or disclosed `employer`) | **IMPLEMENTED & TESTED** (mocked; **UNVERIFIED** live DB) |
| `POST /api/proofs/{id}/verify` | [app/api/proofs/[id]/verify/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/proofs/%5Bid%5D/verify/route.ts), [lib/proof/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/handlers.ts) | Bearer JWT (owner `candidate` or disclosed `employer`) | **IMPLEMENTED & TESTED** (mocked; **UNVERIFIED** live DB) |
| `POST /api/proofs/verify` | [app/api/proofs/verify/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/proofs/verify/route.ts), [lib/proof/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/handlers.ts) | Bearer JWT (`candidate`/`employer`/`reviewer`; optional `disclosureId`) | **IMPLEMENTED & TESTED** (mocked; **UNVERIFIED** live DB) |
| `GET /api/crypto/keys/{keyId}` | [app/api/crypto/keys/[keyId]/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/crypto/keys/%5BkeyId%5D/route.ts), [lib/proof/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/handlers.ts) | Public SPKI verification metadata (no private keys; no auth/rate-limit) | **IMPLEMENTED & TESTED** (env/mocked DB) |

### 2.2 Implemented on Other Branches or Not Yet Implemented

| Endpoint | Owner / Branch | Status |
| --- | --- | --- |
| `POST /api/v1/evidence/validate` | Member 2 (`origin/feature/evidence-validation@47390ea`) | **IMPLEMENTED ON UNMERGED BRANCH** (requires Bearer JWT + UUID `Idempotency-Key`; persists to unapplied `evidence_validation_results`) |
| `POST/GET/DELETE /api/disclosures*` | Unassigned (Members 3 & 4 + Member 1) | **NOT IMPLEMENTED** (only read-only `DisclosureAuthorizationPort` & `SupabaseDisclosureRepository` exist in Member 1's code) |
| `GET/POST /api/reviewer/*` | Member 4 synthetic UI / unassigned backend | **NOT IMPLEMENTED** (`reviewer` role fails closed `403 FORBIDDEN` on `/api/proofs*`) |

---

## 3. Exact Request and Response Contracts

### 3.1 Evidence API ([types/evidence-api.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/evidence-api.ts), [lib/validation/evidence.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/validation/evidence.ts))

- **`POST /api/evidence`** — JSON `CreateEvidenceRequest` (`.strict()`, no `id`):
  - `persona`: `"genuine" | "padded" | "scripted"`
  - `eventType`: `"task_completed" | "workflow_built" | "bug_resolved" | "artifact_produced"`
  - `title`: trimmed string, `1..200`
  - `description`: trimmed string, `1..4000`
  - `timestamp`: ISO-8601 datetime with timezone offset (`z.iso.datetime({ offset: true })`)
  - `durationMinutes`: integer `1..2147483647`
  - `source`: `"synthetic" | "rings"`
  - `evidenceReference`: trimmed string, `1..2048`
  - **201 Response:** `{ "data": EvidenceEvent }` (UUID `id` generated; `timestamp` normalized to UTC ISO string).
- **`GET /api/evidence?limit=50&offset=0`** — `limit` `1..100` (default `50`), `offset` `0..(MAX_SAFE_INTEGER - 100)` (default `0`).
  - **200 Response:** `{ "data": EvidenceEvent[], "pagination": { "limit": number, "offset": number, "total": number } }`.
- **`GET /api/evidence/{id}`** — `id` must be UUID.
  - **200 Response:** `{ "data": EvidenceEvent }`.
- **Evidence Error Envelope (`EvidenceApiError`):**
  `{ "error": { "code": "INVALID_REQUEST" | "NOT_FOUND" | "INTERNAL_ERROR", "message": string, "issues"?: { "field": string, "message": string }[] } }` (HTTP `400`, `404`, `500`).

### 3.2 Proof & Key APIs ([types/proof.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/proof.ts), [lib/proof/validation.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/validation.ts), [lib/proof/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/handlers.ts))

All `/api/proofs*` endpoints require `Authorization: Bearer <supabase_jwt>`. Roles come strictly from Supabase Auth `app_metadata.role` (`"candidate" | "employer" | "reviewer"`, defaulting to `"candidate"` when absent; `user_metadata` is ignored).

- **`POST /api/proofs`** (max body `128 KiB`):
  - **Headers:** `Authorization: Bearer <jwt>`, `Idempotency-Key: <uuid>` (required).
  - **Body (`CreateProofRequest`, `.strict()`):** `{ "evidenceIds": string[], "candidateId"?: string }` (`1..1000` unique UUIDs; if `candidateId` is supplied it must equal `actor.userId` or returns `403`).
  - **Responses:** `201` `{ "data": ProofArtifact, "idempotentReplay": false }` | `200` `{ "data": ProofArtifact, "idempotentReplay": true }` | `400` `INVALID_REQUEST` | `401` `UNAUTHORIZED` | `403` `FORBIDDEN` (non-candidate, cross-candidate, or `candidateId === null` legacy evidence) | `404` `NOT_FOUND` (missing evidence ID) | `409` `CONFLICT` (`Idempotency-Key` reused with different `requestDigest`) | `413` `PAYLOAD_TOO_LARGE` | `503` `AUTH_UNAVAILABLE` / `SIGNING_UNAVAILABLE` / `SERVICE_UNAVAILABLE`.
- **`GET /api/proofs?limit=50&offset=0&disclosureId=<uuid>`**:
  - `candidate`: `disclosureId` must be omitted (`403` if provided); returns `{ "data": ProofArtifact[], "pagination": { limit, offset, total } }` scoped to `actor.userId`.
  - `employer`: `disclosureId` required (`403` if omitted or invalid/revoked/expired/wrong grantee); returns only proofs whose entire `evidenceIds` array is contained in `disclosure.evidenceIds`.
- **`GET /api/proofs/{id}?disclosureId=<uuid>`**:
  - Returns `200` `{ "data": ProofArtifact }` if owner candidate or authorized employer (`disclosureId` covering all `proof.evidenceIds`); `403` if unauthorized; `404` if missing.
- **`POST /api/proofs/{id}/verify`** (optional body max `128 KiB`):
  - **Body (`VerifyStoredProofRequest`, `.strict()`, optional/empty allowed):** `{ "disclosureId"?: string, "expectedEvidenceIds"?: string[], "expectedEvidenceDigest"?: string, "allowHistoricalPreRevocationForNonCompromise"?: boolean }`.
  - Evaluates stored proof against stored `evidence_events` in `"historical_audit"` context with `trustedAnchor: { source: "db_verified_at", recordedAt: proof.verifiedAt }`.
  - **200 Response (`VerifyProofResponse`):** `{ "data": ProofVerificationReport }` (both verified and cryptographically failed/untrusted verification outcomes return `200` with `data.cryptoResult` and `data.viewSummary` populated; auth/ownership/missing-proof failures return `401`/`403`/`404`/`503`).
- **`POST /api/proofs/verify`** (max body `2 MiB`):
  - **Body (`VerifyStandaloneProofRequest`, `.strict()`):** `{ cryptoSchemaVersion, signatureAlgorithm, canonicalization, digestAlgorithm, keyId, evidenceSchemaVersion, evidenceIds, events, expectedEvidenceIds?, expectedEvidenceDigest?, signature, claimedSignedAt?, disclosureId?, allowRotatedDuringGrace? }`.
  - Evaluates caller-supplied bundle in `"ingestion"` context (`claimedSignedAt` is structurally checked but never trusted for key windows). Employers supplying `disclosureId` must pass `DisclosureAuthorizationPort`. Returns `200` `{ "data": ProofVerificationReport }`.
- **`GET /api/crypto/keys/{keyId}`**:
  - **200 Response:** `{ "data": { keyId, algorithm, publicKey: { format: "spki-pem", key } | { format: "spki-der-base64", key }, status, notBefore, notAfter?, rotatedAt?, graceUntil?, revokedAt?, revocationReason? } }` (never returns private key material); `400` / `404` / `503`.
- **Proof Error Envelope (`ProofApiError`):**
  `{ "error": { "code": "INVALID_REQUEST" | "UNAUTHORIZED" | "AUTH_UNAVAILABLE" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "PAYLOAD_TOO_LARGE" | "SIGNING_UNAVAILABLE" | "SERVICE_UNAVAILABLE" | "INTERNAL_ERROR", "message": string, "issues"?: { "field": string, "message": string }[] } }`.

---

## 4. Crypto Proof Artifact Structure

### 4.1 Canonicalization, Hashing, and Signing Message (Layer 1 `85c19c4`)
1. Normalize each `EvidenceEvent` via `normalizeEvidenceEventV1` (`timestamp` -> UTC `.toISOString()`, millisecond or coarser precision enforced).
2. Canonicalize `{ evidenceSchemaVersion: 1, events: NormalizedEvidencePayloadV1[] }` using **RFC 8785 JCS** (`canonicalizeToUtf8Bytes`, max `1,048,576` payload UTF-8 bytes, max depth `32`, max `1000` events).
3. Compute `evidenceDigest = SHA-256(canonicalPayloadBytes)` (64-char lowercase hex).
4. Construct `SigningEnvelopeV1`:
   `{ cryptoSchemaVersion: 1, signatureAlgorithm: "Ed25519", canonicalization: "jcs-rfc8785-v1", digestAlgorithm: "sha-256", keyId, evidenceSchemaVersion: 1, evidenceIds, evidenceHash: evidenceDigest, events: normalizedEvents }`.
5. Construct domain-separated message bytes:
   `M = UTF8("WorkFlow-Atlas:EvidenceProof:v1\n") || JCS(SigningEnvelopeV1)` (max envelope budget `1,114,112` UTF-8 bytes).
6. Sign `M` with PureEdDSA (`Ed25519`, `cryptoSign(null, M, privateKey)`) -> unpadded base64url 64-byte signature (86 chars, `/^[A-Za-z0-9_-]{86}$/`).
7. Compute `signedMessageDigest = SHA-256(M)` and `proofArtifactDigest = SHA-256(UTF8("WorkFlow-Atlas:ProofArtifact:v1\n") || M || signatureBytes)`.

### 4.2 Persisted `ProofArtifact` & Verification Report ([types/proof.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/proof.ts))
- **`ProofArtifact` fields:** `id`, `candidateId`, `actorId`, `cryptoSchemaVersion` (`1`), `signatureAlgorithm` (`"Ed25519"`), `canonicalization` (`"jcs-rfc8785-v1"`), `digestAlgorithm` (`"sha-256"`), `keyId`, `evidenceSchemaVersion` (`1`), `evidenceIds`, `evidenceDigest`, `signedMessageDigest`, `proofArtifactDigest`, `signature`, `verifiedAt` (authoritative server/DB timestamp used as `db_verified_at`), `idempotencyKey`, `requestDigest` (`SHA-256(JCS({ candidateId, evidenceIds, evidenceDigest }))`), `status` (`"active" | "superseded" | "revoked"`), `createdAt`.
- **Legacy projection:** `toLegacyProofRecord(artifact, publicKey)` maps into `ProofRecord` (`types/evidence.ts`) without altering `types/evidence.ts`.
- **`ProofVerificationReport` (Trust Boundary Separation):**
  - `cryptographicValidity`: `"verified" | "invalid" | "unknown_or_untrusted" | "not_assessed" | "verification_error"`
  - `issuerTrust`: **always** `{ status: "not_assessed", signerIdentity: "not_assessed", signerAuthorization: "not_assessed", timestampAuthenticity: "not_assessed", evidenceProvenance: "not_assessed" }`
  - `trustBoundary`: `{ establishesRealWorldIdentity: false, establishesFactualTruth: false, summary: string }`
  - `viewSummary`: `{ proofId, overallStatus: "verified"|"failed"|"not_run", evidenceDigest, signedMessageDigest, proofArtifactDigest, integrityStatus, signatureStatus, keyTrustStatus, failureMessage }` (directly consumable by Member 4's verification screen).

---

## 5. Signing and Key-Resolution Behavior

- **Protected key boundary ([signing-boundary.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/signing-boundary.ts)):**
  - `createIsolatedEd25519SigningBoundary` keeps the PKCS#8 private `KeyObject` inside a server-only closure (`assertServerOnlyExecution()`), never exports or logs key material, verifies `keyRecord.keyId === configuredKeyId`, validates `evaluateKeyForSigning(record, now)` (`status === "active"` and `[notBefore, notAfter]`), verifies `timingSafeEqual` between derived and registered SPKI DER, and runs post-sign Ed25519 self-verification before returning.
  - `createEnvSigningBoundary` reads `WORKFLOW_ATLAS_SIGNING_KEY_ID` and `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`; fails closed (`503 SIGNING_UNAVAILABLE`) when absent or malformed. (No KMS/HSM adapter or signing key is currently configured in `.env.local`.)
  - `ProofOrchestrationService.createProof` also runs Layer 1 `verifyEvidenceProof` (`ingestion` context) before persisting; signing or self-verification failures never persist partial proofs.
- **Database-authoritative key resolution ([runtime.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts), [crypto-adapters.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts)):**
  - `buildRuntimeKeyResolver` wraps `SupabaseKeyResolver` inside `AuthoritativeKeyResolver` with `allowFallbackWhenPrimaryMissing: false` whenever Supabase is configured.
  - Database-controlled key states (`active`, `revoked`, `rotated`, `expired`, or absent/`null`) are strictly authoritative; stale `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON` entries cannot override DB state or mask revocations, and DB lookup failures fail closed (`INTERNAL_CRYPTO_ERROR` / `503` / `SIGNING_UNAVAILABLE`).
  - `historical_audit` verification uses `proof.verifiedAt` (`db_verified_at`), allowing proofs verified prior to `rotatedAt`/`graceUntil`/`notAfter` while rejecting `compromise` revocations retroactively and gating `cessation`/`superseded` behind `allowHistoricalPreRevocationForNonCompromise` (default `false`).

---

## 6. Database Tables and Columns Currently Assumed

### 6.1 Live Table vs. Application Assumptions

| Table | Live State in Supabase | Columns Currently Assumed by Code (`dc1f5be` & `47390ea`) |
| --- | --- | --- |
| `public.evidence_events` | **EXISTS** (`0` rows, **RLS disabled**) | Live: `id`, `persona`, `event_type`, `title`, `description`, `timestamp`, `duration_minutes`, `source`, `evidence_reference`. `SupabaseEvidenceReadAdapter` additionally checks optional `candidate_id` (`string \| null`, failing closed on `null`). |
| `public.crypto_signing_keys` | **DOES NOT EXIST** | `key_id`, `algorithm`, `public_key_format`, `public_key_pem`, `public_key_der_base64`, `status`, `not_before`, `not_after`, `rotated_at`, `grace_until`, `revoked_at`, `revocation_reason` ([crypto-adapters.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts)). |
| `public.evidence_proofs` | **DOES NOT EXIST** | `id`, `candidate_id`, `actor_id`, `crypto_schema_version`, `signature_algorithm`, `canonicalization`, `digest_algorithm`, `key_id`, `evidence_schema_version`, `evidence_ids`, `evidence_digest`, `signed_message_digest`, `proof_artifact_digest`, `signature`, `verified_at`, `idempotency_key`, `request_digest`, `status`, `created_at`. |
| `public.evidence_proof_items` | **DOES NOT EXIST** | `proof_id`, `evidence_id`, `position`. |
| `public.evidence_disclosures` | **DOES NOT EXIST** | `id`, `candidate_id`, `grantee_id`, `evidence_ids`, `include_candidate_name`, `include_organization`, `status`, `created_at`, `expires_at`, `revoked_at`. |
| `public.proof_audit_events` | **DOES NOT EXIST** | `id`, `event_type`, `actor_id`, `actor_role`, `proof_id`, `candidate_id`, `disclosure_id`, `key_id`, `verification_context`, `verification_status`, `error_code`, `evidence_ids`, `evidence_digest`, `signed_message_digest`, `proof_artifact_digest`, `trusted_anchor_recorded_at`, `occurred_at`, `metadata`. |
| `public.evidence_validation_results` | **DOES NOT EXIST** | Assumed by Member 2's branch (`47390ea`): `id`, `actor_id`, `event_id`, `evidence_reference`, `schema_version`, `validator_version`, `status`, `failure_reasons`, `idempotency_key`, `created_at`. |

---

## 7. Proposed SQL Migrations Not Yet Applied

Only [20261227181308_create_evidence_events.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/supabase/migrations/20261227181308_create_evidence_events.sql) is applied. The following SQL proposals exist **on disk/docs only** and have **NOT** been promoted to `supabase/migrations/` or applied to Supabase:

1. **Atomic Proof, Key Registry, Disclosure & Audit DDL + RPC (Member 1 proposal):**
   [docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql) (also documented in [crypto-persistence-schema-proposal.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/crypto-persistence-schema-proposal.md)):
   - Creates `crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, and `proof_audit_events` with `ENABLE ROW LEVEL SECURITY` and `REVOKE ALL ... FROM PUBLIC, anon, authenticated`.
   - Adds `evidence_proofs_active_digest_uidx` partial unique index and `public.create_evidence_proof_atomic(...)` (`SECURITY DEFINER`, `SET search_path = pg_catalog, public`, `pg_advisory_xact_lock`) for single-transaction proof + item creation and idempotency checks.
   - **Important note:** `create_evidence_proof_atomic` references `e.candidate_id` on `public.evidence_events` and therefore **depends on Member 3 applying the `evidence_events` ownership migration first**.
2. **Evidence Ownership & Lifecycle Decisions (Member 3 design register):**
   `origin/feature/database-schema@5699131` (`docs/database-schema-review.md`) — no SQL migration file authored yet.
3. **Validation Persistence DDL (Member 2 proposal):**
   Documented in `origin/feature/evidence-validation@47390ea` (`docs/evidence-validation.md`) — no SQL migration file placed in `supabase/migrations/` pending Member 3 review (note Member 3's register proposed reconciling `text` `event_id` vs nullable resolved `uuid` FK and `issues` vs `failure_reasons`).

---

## 8. Evidence API Security Gaps

Full audit details live in [security-integration-gate.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/security-integration-gate.md) and remediation steps in [evidence-api-security-remediation-plan.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/evidence-api-security-remediation-plan.md):

1. **No authentication on `/api/evidence` or `/api/evidence/[id]`:** Reads (`GET`) and writes (`POST`) accept anonymous requests.
2. **Service-role RLS bypass:** [server.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/server.ts) uses `SUPABASE_SERVICE_ROLE_KEY`, bypassing PostgreSQL RLS even after RLS is turned on.
3. **No server-side candidate ownership or employer disclosure checks:** `createEvidenceSchema` and `evidenceRepository` have no `candidate_id`, `actor_id`, or `disclosureId` scoping.
4. **Live `public.evidence_events` RLS disabled + excessive grants:** `anon` and `authenticated` currently hold `ALL` 7 privileges (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`) on `public.evidence_events`, and `pg_default_acl` in `public` grants `ALL` on new tables to `anon` and `authenticated` unless explicitly revoked in every migration.
5. **Legacy rows (`candidate_id IS NULL`) fail open on `/api/evidence*`:** Unowned rows are returned by `GET /api/evidence` and `GET /api/evidence/[id]`.

---

## 9. Dependencies on Member 2 (Validation Implementation)

- **Branch reconciliation (`origin/feature/evidence-validation@47390ea` vs `feature/crypto-integration@dc1f5be`):**
  - Member 2 diverged from `6cf3a0a` (predating `package.json`, `vitest.config.ts`, `app/api/evidence/*`). Merging requires selective cherry-pick/reconciliation—never a blind merge.
  - **Module path collision:** Both branches define `lib/validation/evidence.ts` with incompatible exports. Move Member 1's creation schemas to `lib/validation/evidence-creation.ts` and Member 2's metadata validator to `lib/validation/evidence-metadata.ts` (or equivalent agreed split).
  - **Schema divergence:** Member 2 accepts `durationMinutes >= 0`, any non-empty string `event.id`, `Date.parse(timestamp)`, and unbounded trimmed strings; Member 1 (`createEvidenceSchema`, Layer 1 `evidenceEventSchema`, and [evidence-reconciliation.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/contracts/evidence-reconciliation.ts)) requires `durationMinutes` in `1..2147483647`, UUID `id`, offset ISO-8601 timestamp (`<= ms` precision for Layer 1), and `200`/`4000`/`2048` length limits.
  - **Test runner & imports:** Member 2 uses `node --experimental-strip-types --test` and `.ts` import extensions; reconcile to `vitest` extensionless `@/` imports.
  - **Workflow & storage decisions needed:** Agree whether `POST /api/v1/evidence/validate` precedes or follows `POST /api/evidence`, whether `POST /api/proofs` requires an `EvidenceValidationResult.valid === true` gate, and finalize multipart upload / file integrity contracts with Member 3.

---

## 10. Dependencies on Member 3 (Database Implementation)

- **Immediate security remediation:**
  - Revoke `anon`/`authenticated` privileges on `public.evidence_events` and adjust `pg_default_acl` in `public` (plus explicit `REVOKE ALL FROM PUBLIC, anon, authenticated` in every migration).
  - Add `candidate_id uuid`, `actor_id uuid`, `inserted_at timestamptz`, and `(candidate_id, timestamp desc, id desc)` index to `public.evidence_events`, enable RLS, and enforce owner + active-disclosure policies while keeping legacy `candidate_id IS NULL` rows inaccessible to `anon`/`authenticated`.
- **Schema & RPC rollout:**
  - Review, reconcile (especially `evidence_validation_results` with Member 2), promote to `supabase/migrations/`, and apply the tables + `create_evidence_proof_atomic` RPC in [20261229000000_atomic_proof_persistence.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql).
  - Confirm `proof_audit_events` immutability triggers (`UPDATE`/`DELETE` denied even if misused).
  - Confirm whether `evidence_disclosures.grantee_id` maps 1:1 to `auth.users.id` (assumed by `SupabaseDisclosureRepository` and `ProofOrchestrationService`) or an organization/principal entity.
- **Auth & environment provisioning:**
  - Provision `SUPABASE_ANON_KEY`, configure Supabase Auth test accounts with server-controlled `app_metadata.role` (`candidate`, `employer`, `reviewer`), seed initial SPKI public key into `crypto_signing_keys`, and provision server-only Ed25519 signing key env vars (`WORKFLOW_ATLAS_SIGNING_KEY_ID`, `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`) or external KMS boundary.
  - Provision Storage buckets/RLS and execute `docs/infrastructure-verification-plan.md` gates before any backfill/cutover.

---

## 11. Dependencies on Member 4 (Frontend Implementation)

- **Branch reconciliation (`origin/integration/frontend-reconciliation@ccd1fc6` vs `feature/crypto-integration@dc1f5be`):**
  - Member 4 diverged from `6cf3a0a` and replaced `package.json` (`node --test`, older `react`/`typescript`, no `zod`/`@supabase/supabase-js`/`vitest`) and removed `app/api/evidence/*` and backend docs. Reconcile UI routes/components cleanly on top of the combined backend branch without dropping `package.json` backend dependencies or tests.
- **Auth & error contract alignment:**
  - Add Supabase Auth login/session management and attach `Authorization: Bearer <token>` on all API calls in `components/api/`.
  - Update `components/api/evidence-contracts.ts` to handle `401 UNAUTHORIZED`, `403 FORBIDDEN`, `409 CONFLICT`, `503 AUTH_UNAVAILABLE` / `SIGNING_UNAVAILABLE` / `SERVICE_UNAVAILABLE`, and **suppress synthetic demo fallback on `401`/`403`**.
- **Live proof, disclosure, and verification UI wiring:**
  - Wire Candidate Passport (`/candidate/passport`) to `POST /api/proofs`, `GET /api/proofs`, and `POST /api/proofs/{id}/verify`.
  - Wire Candidate Disclosure (`/candidate/disclosure`) and Employer Overview (`/employer`) to Member 3/1 disclosure endpoints once implemented (removing synthetic-only lockouts only for backed capabilities).
  - Wire Employer Verify (`/employer/verify`) to `POST /api/proofs/{id}/verify` (or `POST /api/proofs/verify`), binding `ProofVerificationReport.viewSummary` to `VerificationViewModel` and **prominently displaying `trustBoundary.summary` and `issuerTrust: "not_assessed"`** so cryptographic validity is never presented as issuer identity or factual truth.
- **Feature flag safety:** Keep `NEXT_PUBLIC_EVIDENCE_API_READS=false` until Evidence API auth/RLS remediation is verified live.

---

## 12. Recommended File Ownership Matrix

| Member | Owned Paths (Exclusive / Primary) | Shared / Coordinated Paths |
| --- | --- | --- |
| **Member 1** (Integration & Crypto) | `types/crypto.ts`, `types/proof.ts`, `types/audit.ts`, `types/auth.ts`, `types/disclosure.ts`, `lib/crypto/**`, `lib/proof/**`, `lib/audit/**`, `lib/auth/**`, `lib/disclosure/**`, `lib/contracts/**`, `app/api/proofs/**`, `app/api/crypto/**`, `tests/crypto-*.test.ts`, `tests/signing-boundary.test.ts`, `tests/proof-*.test.ts`, `tests/key-resolver-precedence.test.ts`, `tests/atomic-proof-persistence.test.ts` | `app/api/evidence/**`, `lib/evidence/**` (with Member 3 for ownership/RLS), `lib/supabase/crypto-adapters.ts` (with Member 3), `docs/*integration*`, `docs/security-integration-gate.md`, `package.json` / `vitest.config.ts` |
| **Member 2** (Evidence Validation) | `types/validation.ts`, `lib/validation/evidence-metadata.ts` (after rename from `lib/validation/evidence.ts`), `lib/validation/http.ts`, `lib/validation/supabase.ts`, `app/api/v1/evidence/validate/**`, `docs/evidence-validation.md`, `tests/evidence-validation.test.ts`, `tests/route-integration.test.ts` | `types/evidence.ts`, `types/evidence-api.ts`, `lib/validation/evidence-creation.ts` (reconciled bounds with Member 1), `lib/contracts/evidence-reconciliation.ts` |
| **Member 3** (Database, Supabase & Infra) | `supabase/migrations/**`, `lib/supabase/server.ts`, `docs/database-schema-review.md`, `docs/infrastructure-*.md`, Supabase Auth/RLS/Storage configuration | `docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql` (review & promote), `lib/supabase/crypto-adapters.ts`, `lib/evidence/repository.ts` (ownership predicates) |
| **Member 4** (Frontend & UX) | `app/page.tsx`, `app/layout.tsx`, `app/globals.css`, `app/candidate/**`, `app/employer/**`, `app/reviewer/**`, `components/**`, `docs/frontend-api-integration.md` | `components/api/**` (aligned with Members 1 & 2 contracts), `package.json` (Next/React/UI deps merged without removing backend/Vitest deps) |

---

## 13. Integration Order (Required Safe Sequence)

1. **Stage 1 — Database Security & Schema Lock (Member 3 + Security Reviewer):**
   Revoke `anon`/`authenticated` `public` defaults; migrate `public.evidence_events` ownership (`candidate_id`, `actor_id`, `inserted_at`) + RLS; review and apply `crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`, `create_evidence_proof_atomic`, and reconciled `evidence_validation_results`.
2. **Stage 2 — Credentials & Protected Signing Provisioning (Infra / Ops + Member 3):**
   Configure `SUPABASE_ANON_KEY`, `WORKFLOW_ATLAS_SIGNING_KEY_ID`, and `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM` (server-only); seed active SPKI public key into `crypto_signing_keys`; configure `app_metadata.role` on Auth users.
3. **Stage 3 — Backend API Hardening & Reconciliation (Member 1 + Member 2):**
   Implement [evidence-api-security-remediation-plan.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/evidence-api-security-remediation-plan.md) on `/api/evidence*`; switch `createRuntimeProofHandlers` to `SupabaseAtomicProofRepository`; reconcile and port Member 2's validation route (`POST /api/v1/evidence/validate`) onto Vitest and aligned schemas; implement disclosure CRUD routes (Members 3/1).
4. **Stage 4 — Frontend Reconciliation & Client Integration (Member 4 + Member 1):**
   Merge Member 4 UI onto the reconciled backend branch; add Supabase Auth session handling and `/api/proofs*` + `/api/disclosures*` clients; bind `/employer/verify` to `ProofVerificationReport.viewSummary` with `issuerTrust` boundary notices.
5. **Stage 5 — Combined Verification & Acceptance (All Members):**
   Run full TypeScript, Vitest, live Supabase RLS, and E2E Playwright/API tests before enabling `NEXT_PUBLIC_EVIDENCE_API_READS=true` or merging into `main`.

---

## 14. Acceptance Tests Required Before Merging

| Gate | Required Verification | Evidence Required |
| --- | --- | --- |
| **1. Layer 1 Crypto Integrity** | 0 diff on the 6 `85c19c4` files; all 26 `crypto-verify.test.ts` vectors pass. | Clean `git diff 85c19c4` + passing Vitest output. |
| **2. Live Supabase RLS & Grants** | Automated test against live/staging Supabase verifying `anon` is denied on every `public` table, `candidate_id IS NULL` rows are unreadable by `anon`/`authenticated`, Candidate A cannot read/write Candidate B rows, Employer B cannot read unshared rows or partial-disclosure proofs, and `crypto_signing_keys` rejects `PRIVATE KEY` strings. | Observed SQL/PostgREST test run + zero `rls_disabled_in_public` advisors. |
| **3. Atomic Proof RPC & Concurrency** | Live Postgres execution of `create_evidence_proof_atomic`: rollback test on missing/unowned `evidence_id`, idempotent replay (`idempotent_replay = true`), `23505` conflict on modified `request_digest`, and concurrent duplicate request race test under `evidence_proofs_active_digest_uidx`. | Passing integration test against Postgres RPC. |
| **4. Evidence API Auth & Scoping** | `401` without valid Bearer JWT, `403` on cross-candidate or invalid `disclosureId`, accurate scoped `pagination.total`, and `candidate_id IS NULL` exclusion. | Passing API handler & route tests. |
| **5. Authoritative Key Lifecycle** | Live DB rotation & revocation tests proving DB `revoked`/`rotated` overrides any stale env JSON, historical proofs pre-rotation remain verifiable via `db_verified_at`, and DB outage fails closed. | Passing Vitest + live DB verification run. |
| **6. Validation-to-Proof E2E** | Reconciled Member 2 `POST /api/v1/evidence/validate` -> `POST /api/evidence` -> `POST /api/proofs` -> candidate `POST /api/disclosures` -> employer `GET /api/proofs` & `POST /api/proofs/{id}/verify` -> `proof_audit_events` populated. | Passing E2E test output with real Auth JWTs. |
| **7. Frontend & Build Verification** | Combined `npm run typecheck`, `npm test`, `npm run build` succeed; `.next/static` contains 0 server secrets/signing keys; UI displays `trustBoundary.summary` and `issuerTrust: "not_assessed"` accurately; `server-only` evaluation resolved if installed. | Passing CI/local build + E2E browser trace. |

---

## 15. Precise Task Lists Per Member

### Member 1 (Integration & Crypto Follow-Ups)
1. Coordinate schema/column approval with Member 3 and switch `createRuntimeProofHandlers` from `SupabaseProofRepository` to `SupabaseAtomicProofRepository` once `create_evidence_proof_atomic` is applied.
2. Implement [evidence-api-security-remediation-plan.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/evidence-api-security-remediation-plan.md) on `/api/evidence*` after Member 3 deploys `candidate_id` + RLS.
3. Add disclosure CRUD route handlers (with Member 3) and rate-limiting/caching on `GET /api/crypto/keys/[keyId]`.
4. Lead selective reconciliation of Member 2 and Member 4 branches and run combined acceptance tests; evaluate installing `server-only` with coordinated `vitest.config.ts` resolution ([server-only-evaluation.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/server-only-evaluation.md)).

### Member 2 (Evidence Validation Owner)
1. Confirm resolution of `durationMinutes` (`>= 1` vs `>= 0`), UUID `event.id`, offset ISO timestamp, and text length bounds against [evidence-reconciliation.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/contracts/evidence-reconciliation.ts).
2. Confirm whether `POST /api/v1/evidence/validate` precedes or follows `POST /api/evidence` and whether proof generation should gate on `EvidenceValidationResult.valid === true`.
3. Rename `lib/validation/evidence.ts` -> `lib/validation/evidence-metadata.ts` (coordinating with Member 1) and migrate tests (`evidence-validation.test.ts`, `route-integration.test.ts`) to Vitest extensionless imports.
4. Finalize `evidence_validation_results` schema (`uuid` resolved `event_id` vs text `submitted_event_id`, `issues` vs `failure_reasons`) and file/multipart storage requirements with Member 3.

### Member 3 (Database, Supabase & Infrastructure Owner)
1. **Urgent:** Revoke excessive `anon`/`authenticated` privileges on `public.evidence_events` and fix `public` `pg_default_acl` grants.
2. Author and apply `evidence_events` ownership + RLS migration (`candidate_id`, `actor_id`, `inserted_at`), ensuring legacy `candidate_id IS NULL` rows fail closed.
3. Review, finalize, and apply [20261229000000_atomic_proof_persistence.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql) (plus `proof_audit_events` immutability triggers and reconciled `evidence_validation_results`).
4. Configure `SUPABASE_ANON_KEY`, server-only Ed25519 signing env/KMS credentials, initial `crypto_signing_keys` public row, Auth user `app_metadata.role` claims, and live RLS verification tests; execute `docs/infrastructure-verification-plan.md`.

### Member 4 (Frontend & API Client Owner)
1. Reconcile `origin/integration/frontend-reconciliation` cleanly onto the combined backend branch without deleting backend dependencies, `vitest.config.ts`, or `app/api/**`.
2. Add Supabase Auth sign-in/session state and attach `Authorization: Bearer <token>` headers in `components/api/evidence-client.ts`.
3. Update `components/api/evidence-contracts.ts` to parse `401`, `403`, `409`, and `503` error envelopes and disable synthetic fallback on `401`/`403`.
4. Implement API clients for `POST/GET /api/proofs`, `POST /api/proofs/{id}/verify`, and disclosure endpoints; bind `/employer/verify` to `ProofVerificationReport.viewSummary` and render `trustBoundary.summary` / `issuerTrust: "not_assessed"` prominently; keep `NEXT_PUBLIC_EVIDENCE_API_READS=false` until Stage 5 acceptance passes.
