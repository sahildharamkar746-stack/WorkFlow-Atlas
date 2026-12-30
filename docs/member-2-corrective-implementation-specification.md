# Member 2 — Corrective Implementation Specification (Specification Only)

**Status:** **SPECIFICATION ONLY — MEMBER 2 IMPLEMENTATION REMAINS PAUSED**  
**Target Branch Baseline Audited:** `origin/feature/evidence-validation` @ `11fd7b9453c693a78dc7538b0a5aef3b1e3b7c24`  
**Integration Baseline:** `feature/crypto-integration` @ `04dc5a61b8cbc99e9eb04d20c840d5a529dc43bd` (preserving frozen Layer 1 core `85c19c4bfd3eae0b2a8e3e49763dde4e18485637`)  
**Authoritative Inputs:**
- [`docs/member-2-independent-audit.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-2-independent-audit.md)
- [`docs/member-2-audit-reconciliation.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-2-audit-reconciliation.md) (`R-01`–`R-21`)
- [`docs/member-1-final-architecture-decisions.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-final-architecture-decisions.md) (`AD-01`–`AD-07` — Architecture Freeze + Cycle 003 `A2 + I1 + L1` Reconciliation)
- [`docs/avrl/staging-migration-design.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-migration-design.md) (Migration 2 DDL & RPC)
- [`docs/member-1-infrastructure-decision-register.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-infrastructure-decision-register.md) (`M1-REG-01`–`M1-REG-22`, Part D verification checklist)

> **Strict Restrictions:**
> - **Do not implement any code or SQL changes under this specification** until staging Migration 2 succeeds and Project Lead explicitly lifts Member 2's implementation pause.
> - **Do not modify frozen Layer 1 crypto files** (`types/crypto.ts`, `lib/crypto/canonicalize.ts`, `lib/crypto/hash.ts`, `lib/crypto/key-resolver.ts`, `lib/crypto/verify.ts`, `tests/crypto-verify.test.ts`).
> - **Do not modify `types/evidence.ts:ValidationResult`** (reserved for Sentinel scoring) or alter `public.evidence_events` constraints.

---

## 1. Complete Summary of Required Corrections

| ID | Origin (`R-*` / `AD-*`) | Required Correction | Priority |
| --- | --- | --- | --- |
| **`M2-COR-01`** | `R-02`–`R-06`, `AD-01` | Enforce strict Member 1 `reconciledEvidenceEventSchema` bounds on `event` (`uuid` ID on validated events, `durationMinutes` `1..2147483647` safe int, offset ISO-8601 `<= ms`, trimmed bounded `title <= 200`, `description <= 4000`, `evidenceReference <= 2048`, `.strict()` unknown-key rejection, valid UTF-16). | `P1` |
| **`M2-COR-02`** | `AD-01`, `R-02` | Implement validation-before-ingestion with immutable `event.id` UUID + `payload_digest` (`SHA-256(JCS(NormalizedEvidencePayloadV1))`) binding; never emit `"unknown"` in persisted/resolved fields. | `P1` |
| **`M2-COR-03`** | `R-12`–`R-14`, `AD-02` | Reconcile `evidence_validation_results` schema and `SupabaseValidationRepository` to `submitted_event_id`, nullable `resolved_evidence_id`, `candidate_id`, `actor_id`, `payload_digest`, `request_digest`, and `issues` (removing `event_id text` / `failure_reasons` mismatch). | `P1` |
| **`M2-COR-04`** | `R-07`, `AD-03` | Implement `request_digest` idempotency replay (same `Idempotency-Key` + identical `request_digest` replays stored result; differing `request_digest` returns `409 CONFLICT`) and handle concurrent `23505` races cleanly. | `P1` |
| **`M2-COR-05`** | `R-09`, `AD-04` | Enforce explicit server-controlled singular `app_metadata.role === "candidate"` (removing `roles[]` first-string order sensitivity and failing closed `403` on missing/unknown roles) plus `z.uuid()` validation on `user.id`. | `P1` |
| **`M2-COR-06`** | `AD-05` | Return non-enumerating `404 NOT_FOUND` on cross-candidate or missing `GET /api/v1/evidence/validation?id=...` reads (and honor `candidate_id = actor.userId` + RLS). | `P1` |
| **`M2-COR-07`** | `R-15`, `R-16` | Normalize `submitted_event_id` and `evidence_reference` once prior to persistence for exact `POST`-vs-`GET` parity, and validate every `issues[]` element `{ field, code, message }` on DB read rather than unchecked casting. | `P1` |
| **`M2-COR-08`** | `R-08`, `R-10`, `AD-06` | Replace `contentType.startsWith("application/json")` with strict media-type token parsing (`415` on `application/jsonfoo`), deduplicate empty `text/plain` double `malformed_file` emission, and preserve metadata-only scope (no Storage/AV). | `P2` |
| **`M2-COR-09`** | `R-11`, `R-17`, `AD-07` | Resolve `lib/validation/evidence.ts` module collision (`lib/validation/evidence-metadata.ts`), remove `.ts` import suffixes for extensionless `@/*` imports, standardize on `Vitest`, and emit the unified uppercase `{ error: { code, message, issues? } }` envelope. | `P1` |
| **`M2-COR-10`** | `R-18`, `AD-06` | Update Member 2 docs (`docs/evidence-validation.md`, `docs/member-2-*.md`) to match reconciled endpoints, include `candidateId`, state metadata-only scope, and record only verified SHAs and `Vitest` run counts. | `P2` |

---

## 2. Exact Affected Files

### Member 2 Branch (`11fd7b9`) Files Requiring Modification or Migration
- **Move / rename module:** `11fd7b9:lib/validation/evidence.ts` -> `lib/validation/evidence-metadata.ts` (eliminates path collision with [`lib/validation/evidence.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/validation/evidence.ts))
- **Update HTTP & Supabase adapters (exact locked filenames per `AD-07`):**
  - `11fd7b9:lib/validation/http.ts` -> `lib/validation/metadata-http.ts`
  - `11fd7b9:lib/validation/supabase.ts` -> `lib/validation/metadata-supabase.ts` (sharing `SupabaseBearerAuthenticator` from [`lib/auth/authenticator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts) and calling `create_evidence_validation_atomic` RPC)
- **Update TypeScript contracts & routes:**
  - `11fd7b9:types/validation.ts` -> `types/validation.ts` (rename `EvidenceValidationResult` -> `EvidenceMetadataValidationResult` or keep clearly scoped distinct from `types/evidence.ts:ValidationResult`)
  - `11fd7b9:app/api/v1/evidence/validate/route.ts` -> `app/api/v1/evidence/validate/route.ts`
  - `11fd7b9:app/api/v1/evidence/validation/route.ts` -> `app/api/v1/evidence/validation/route.ts`
- **Replace draft SQL (via Member 3 migration workflow only):**
  - `11fd7b9:docs/evidence_validation_results.migration.sql` (remains draft until Member 3 promotes reconciled migration into `supabase/migrations/`)
- **Port & expand tests to Vitest:**
  - `11fd7b9:tests/evidence-validation.test.ts` -> `tests/validation-metadata.test.ts`
  - `11fd7b9:tests/route-integration.test.ts` -> `tests/validation-route-integration.test.ts`
  - `11fd7b9:tests/validation-boundaries.test.ts` -> `tests/validation-boundaries.test.ts`
- **Update documentation:**
  - `11fd7b9:docs/evidence-validation.md`, `11fd7b9:docs/member-2-contract-freeze.md`, `11fd7b9:docs/member-2-persistence-handoff.md`, `11fd7b9:docs/member-2-crypto-handoff.md`

### Coordinated Integration Touches (Member 1 / Member 3 / Member 4 — Out of Member 2 Solo Scope)
- [`lib/contracts/evidence-reconciliation.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/contracts/evidence-reconciliation.ts) (authoritative intersection schema)
- [`lib/auth/authenticator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts) & [`types/auth.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/auth.ts) (fail-closed `resolveServerRole`)
- [`lib/evidence/handlers.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts) & [`lib/proof/orchestrator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts) (`AD-01` validation gating + `AD-05` `404` non-enumeration)
- [`types/proof.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/proof.ts) / [`types/evidence-api.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/evidence-api.ts) (unified uppercase error union)
- `ccd1fc6:components/api/evidence-contracts.ts` & `evidence-client.ts` (Member 4 alignment)

---

## 3. Required API and Database Behavior

### 3.1 API Endpoints & Request/Response Semantics
1. **`POST /api/v1/evidence/validate` (Pre-Ingestion Validation):**
   - Requires `Authorization: Bearer <jwt>` (`401 UNAUTHORIZED` if absent/invalid, `503 AUTH_UNAVAILABLE` if auth unconfigured) and `app_metadata.role === "candidate"` (`403 FORBIDDEN` otherwise).
   - Requires `Idempotency-Key` header matching UUID syntax (`400 INVALID_REQUEST` if missing/malformed).
   - Requires exact media type `application/json` (valid optional parameters such as `; charset=utf-8` permitted) or `multipart/form-data; boundary=...` (`415 UNSUPPORTED_MEDIA_TYPE` for `application/jsonfoo`, `text/plain`, or missing boundary); enforces `64 KiB` JSON / `11 MiB` multipart body limits (`413 PAYLOAD_TOO_LARGE`).
   - Validates `submission.candidateId === actor.userId` (`403 FORBIDDEN` on mismatch).
   - Computes canonical `request_digest` (`AD-03` locked inputs: `{ route: "POST /api/v1/evidence/validate", validatorVersion, schemaVersion, candidateId, submission, file: { fileName, contentType, sizeBytes, sha256 } | null }`). Calls `create_evidence_validation_atomic` RPC (candidate-scoped partial unique index `(candidate_id, idempotency_key) WHERE source_operation = 'validate'` under `I1` and `'validate:'`-namespaced lock under `L1`):
     - Match + same `request_digest`: replays persisted result without re-running mutation/insert -> returns HTTP **`200 OK`** with `{ data: EvidenceMetadataValidationResult, idempotentReplay: true }` (including replayed `needs_review` attempts).
     - Match + different `request_digest`: returns `409 CONFLICT`.
     - If `submitted_event_id` references an existing event owned by another candidate or `NULL`, returns `404 NOT_FOUND` (`AD-05`).
   - On new submission:
     - Runs strict boundary validation (`Section 4`).
     - If `issues.length === 0`: constructs normalized `NormalizedEvidencePayloadV1`, computes `payload_digest = sha256Hex(canonicalizeToUtf8Bytes({ evidenceSchemaVersion: 1, events: [normalized] }))` using Layer 1 primitives, sets `status = 'validated'`, `valid = true`, `resolvedEvidenceId = null` (or owned event ID on revalidation), persists via `create_evidence_validation_atomic`, and returns **`201 Created`** with `{ data: EvidenceMetadataValidationResult, idempotentReplay: false }`.
     - If `issues.length > 0`: sets `status = 'needs_review'`, `valid = false`, `payload_digest = null` (when uncanonicalizable), persists diagnostic issues via `create_evidence_validation_atomic`, and returns **`422 Unprocessable Entity`** with `{ error: { code: "VALIDATION_FAILED", message, issues }, data: EvidenceMetadataValidationResult }`.
2. **`GET /api/v1/evidence/validation?id=<uuid>`:**
   - Requires Bearer auth (`401`/`503`) and `app_metadata.role === "candidate"` (`403 FORBIDDEN`).
   - Validates `id` is UUID (`400 INVALID_REQUEST` otherwise).
   - Queries via user-scoped client (`SUPABASE_ANON_KEY` + user Bearer JWT) so RLS enforces `candidate_id = (select auth.uid())` (`F01`/`A2`); if missing or owned by another candidate, returns `404 NOT_FOUND` (`AD-05`).
   - Returns `{ data: EvidenceMetadataValidationResult }` (`200 OK`) matching `POST` (`M2-COR-07`).
3. **Ingestion & Proof Integration (`AD-01`):**
   - `POST /api/evidence` commits `evidence_events` and an immutable `'ingest'` binding row in `evidence_validation_results` atomically via `ingest_validated_evidence_atomic` (`resolved_evidence_id = v_event_id`, `evidence_events.validation_id = v_val_id`).
   - `POST /api/proofs` confirms inside `create_evidence_proof_atomic` that every requested `evidenceId` is owned by `candidateId`, exists in `public.evidence_events`, and carries a matching `'validated'` binding (`v.resolved_evidence_id = e.id AND v.payload_digest = e.payload_digest`).
4. **Unified Uppercase Error Envelope (`AD-07`):**
   - Replace all Member 2 lowercase error codes (`unauthorized`, `auth_unavailable`, `forbidden_role`, `forbidden_candidate`, `invalid_idempotency_key`, `invalid_validation_id`, `unsupported_content_type`, `request_too_large`, `invalid_json`, `invalid_multipart`, `invalid_body`, `duplicate_submission`, `persistence_failed`, `persistence_unavailable`, `server_misconfigured`, `method_not_allowed`) with the shared `ApiErrorCode` union (`types/api-error.ts`):
     - `400 INVALID_REQUEST`
     - `401 UNAUTHORIZED`
     - `403 FORBIDDEN`
     - `404 NOT_FOUND`
     - `405 METHOD_NOT_ALLOWED`
     - `409 CONFLICT`
     - `413 PAYLOAD_TOO_LARGE`
     - `415 UNSUPPORTED_MEDIA_TYPE`
     - `422 VALIDATION_FAILED`
     - `503 AUTH_UNAVAILABLE` | `SIGNING_UNAVAILABLE` | `SERVICE_UNAVAILABLE`
     - `500 INTERNAL_ERROR`
   - Envelope shape: `{ error: { code, message, issues?: { field: string; message: string; code?: string }[] } }`.

---

## 4. Validation Boundary Cases (Exact Rules)

Every check below must be satisfied before `status` can evaluate to `"validated"`:

| Field / Surface | Rejected Cases (`needs_review` / `422` or `400`) | Accepted Cases | Reference |
| --- | --- | --- | --- |
| **Root & Envelope Keys** | Non-object, array, `null`, missing `schemaVersion`/`candidateId`/`event`, `schemaVersion !== 1`, **any unknown top-level key** (`extraEnvelopeField`), **any unknown key on `event`** (`extraEventField`) | Exact `.strict()` keys `{ schemaVersion: 1, candidateId, event, file? }` | `R-06`, `lib/contracts/evidence-reconciliation.ts:16-24` |
| **`candidateId`** | Non-UUID, empty/whitespace, non-string; mismatch against authenticated `actor.userId` fails fast with `403 FORBIDDEN` | Valid UUID matching `actor.userId` | `R-02`, `11fd7b9:http.ts:172-175` |
| **`event.id`** | Non-UUID strings (`"evt-1"`, `"unknown"`), empty/whitespace (`"   "`), missing `id` (`submitted_event_id` records trimmed opaque text if present, `NULL` if blank, **never** `"unknown"`, and **cannot** pass as `validated`) | Valid RFC 4122 / Zod `z.uuid()` matching `evidenceIdSchema` | `R-02`, `AD-01`, `AD-02`, `verify.ts:48` |
| **`event.persona`, `eventType`, `source`** | Arrays, objects, numbers, unknown strings, case mismatches | Exact enums from `createEvidenceSchema` | `lib/validation/evidence.ts:4-5,10` |
| **`event.title`** | Non-string, empty/whitespace-only (`"   "`), trimmed length `> 200`, unpaired UTF-16 surrogates | Trimmed string length `1..200`, valid UTF-16 | `R-05`, `canonicalize.ts:226-235` |
| **`event.description`** | Non-string, empty/whitespace-only, trimmed length `> 4000`, unpaired UTF-16 surrogates | Trimmed string length `1..4000`, valid UTF-16 | `R-05`, `verify.ts:61` |
| **`event.evidenceReference`** | Non-string, empty/whitespace-only, trimmed length `> 2048`, unpaired UTF-16 surrogates | Trimmed string length `1..2048`, valid UTF-16 | `R-05`, `verify.ts:65` |
| **`event.timestamp`** | Timezone-less (`"2026-12-28T12:00:00"`), date-only (`"2026-12-28"`), natural language (`"Dec 28, 2026"`), calendar rollover (`"2026-02-30T00:00:00Z"`), micro/nanoseconds (`".123456Z"`), non-ISO | Valid offset ISO-8601 (`Z` or `[+-]HH:MM`) with `0..3` fractional digits matching `MILLISECOND_OR_COARSER_OFFSET_ISO` | `R-04`, `lib/crypto/verify.ts:41-47` |
| **`event.durationMinutes`** | `0`, `-0`, `< 0`, floats (`1.5`), `NaN`, `Infinity`, `2147483648` (`> int4`), `Number.MAX_SAFE_INTEGER + 1`, `1e21`, numeric strings (`"15"`) | `Number.isSafeInteger(v) && v >= 1 && v <= 2147483647` | `R-03`, `lib/crypto/verify.ts:63` |
| **Canonical Bundle Size** | Normalized event payload failing `canonicalizeToUtf8Bytes(..., { maxBytes: MAX_PROOF_PAYLOAD_UTF8_BYTES })` | Valid canonical RFC 8785 UTF-8 byte sequence (`<= 1 MiB`) | `AD-01`, `lib/crypto/canonicalize.ts` |
| **File & Content-Type** | `application/jsonfoo`, missing multipart boundary, `file` metadata without multipart bytes, empty `0`-byte file (**emit single `malformed_file` issue on `text/plain`**, not duplicate), size `> 10 MiB`, path chars in `fileName`, MIME/extension/header mismatch | Valid `application/pdf`, `image/jpeg`, `image/png`, or UTF-8 `text/plain` (`1..10,485,760` bytes) with matching declared metadata | `R-08`, `R-10`, `AD-06` |

---

## 5. Idempotency and Concurrency Behavior (`AD-03`)

1. **Header & Key Scope (`I1`):** Every `POST /api/v1/evidence/validate` requires a valid UUID `Idempotency-Key` header (`400 INVALID_REQUEST` otherwise), scoped uniquely per candidate via partial unique index `(candidate_id, idempotency_key) WHERE source_operation = 'validate'` on `public.evidence_validation_results` (duplicate `'ingest'` uniqueness enforcement is removed from `evidence_validation_results` because `public.evidence_events` owns `'ingest'` idempotency exclusively per `I1`).
2. **Canonical `request_digest` Computation:** Compute `SHA-256` over RFC 8785 canonical JSON (`canonicalizeToUtf8Bytes`) of `{ route: "POST /api/v1/evidence/validate", validatorVersion: VALIDATOR_VERSION, schemaVersion: body.schemaVersion ?? null, candidateId: actor.userId, submission: parsedSubmission, file: uploadedFile ? { fileName, contentType, sizeBytes, sha256: sha256Hex(uploadedFile.bytes) } : null }` (`AD-03`).
3. **Atomic Duplicate Resolution (`L1`):**
   - **RPC locking:** `saveForUser` invokes `public.create_evidence_validation_atomic(...)`, which acquires domain-namespaced `pg_advisory_xact_lock(hashtextextended('validate:' || p_candidate_id::text, 0))` (`L1`), checks `(candidate_id, 'validate', idempotency_key)`, compares `request_digest` (`IS DISTINCT FROM` -> `23505`), and inserts atomically on first request (enforcing `p_candidate_id = p_actor_id` in MVP per `A2`).
   - **Constant-time verification:** Service compares `existing.request_digest` and `incoming.request_digest` using `constantTimeEqualSha256Hex` (`lib/crypto/hash.ts`).
   - **Match:** Returns `{ data: EvidenceMetadataValidationResult, idempotentReplay: true }` with HTTP **`200 OK`** without inserting or mutating state (applies identically to both `'validated'` and `'needs_review'` replays).
   - **Mismatch:** Throws conflict error -> HTTP `409 CONFLICT` (never mask `23505` or `409` as `503`).
   - **No silent overwrites:** Two concurrent `POST` requests sharing `(candidate_id, idempotency_key)` must result in **at most 1** persisted row (`1` original insert + `1` replay or `409`).

---

## 6. Authorization Requirements (`AD-04`, `AD-05`)

1. **Unified Authenticator (`SupabaseBearerAuthenticator`):** Reuse [`lib/auth/authenticator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts) once hardened under `AD-04` (or keep identical logic):
   - Require `Authorization: Bearer <token>` (`401 UNAUTHORIZED`).
   - Verify against `${SUPABASE_URL}/auth/v1/user` with `SUPABASE_ANON_KEY` (`503 AUTH_UNAVAILABLE` if unconfigured or auth service unreachable/5xx).
   - Validate `body.id` with `z.uuid()` (`401 UNAUTHORIZED` if missing or non-UUID).
   - Read singular `app_metadata.role` strictly (`"candidate" | "employer" | "reviewer"`); remove `app_metadata.roles[]` array guessing and remove any `"candidate"` fallback (`AD-04`).
   - Any missing, null, or non-`"candidate"` role fails closed with `403 FORBIDDEN`.
2. **Submission Candidate Binding:** On `POST /api/v1/evidence/validate`, enforce `submission.candidateId === actor.userId` (`403 FORBIDDEN` if different).
3. **Non-Enumerating Cross-Tenant Reads (`AD-05`):** On `GET /api/v1/evidence/validation?id=<uuid>`:
   - Enforce `actor.role === "candidate"` (`403 FORBIDDEN` if `"employer"` or missing role).
   - Execute `GET` with user-scoped PostgREST credentials (`apikey: SUPABASE_ANON_KEY`, `Authorization: Bearer <userJwt>`) so DB RLS enforces `candidate_id = (select auth.uid())` (`F01`/`A2`).
   - Return `404 NOT_FOUND` both when the UUID does not exist **and** when it belongs to another candidate (`AD-05`).

---

## 7. Persistence Requirements (`AD-02`, `M1-REG-18`)

Member 2's `SupabaseValidationRepository` must align 1:1 with the Member 3-approved migration for `public.evidence_validation_results`:

1. **Exact Columns Mapped:**
   - `id` (`uuid`, DB-generated)
   - `candidate_id` (`uuid`, `NOT NULL`, FK `auth.users(id) ON DELETE RESTRICT`)
   - `actor_id` (`uuid`, `NOT NULL`, FK `auth.users(id) ON DELETE RESTRICT` — attribution only; no permanent table `CHECK (candidate_id = actor_id)` constraint under `A2`; MVP self-submission enforced in API handlers + `create_evidence_validation_atomic` RPC)
   - `source_operation` (`text`, `'validate' | 'ingest'`)
   - `submitted_event_id` (`text`, trimmed `1..256` if supplied, `NULL` if blank/omitted)
   - `resolved_evidence_id` (`uuid`, nullable FK `public.evidence_events(id) ON DELETE RESTRICT`)
   - `evidence_reference` (`text`, trimmed `1..2048` if supplied, `NULL` if blank/omitted)
   - `schema_version` (`integer`, `CHECK (schema_version = 1)`)
   - `validator_version` (`text`)
   - `status` (`text`, `'validated' | 'needs_review'`)
   - `issues` (`jsonb`, `CHECK (jsonb_typeof(issues) = 'array')`, parity with `status`)
   - `payload_digest` (`text`, 64-hex SHA-256 required on `'validated'` rows, nullable on uncanonicalizable `'needs_review'`)
   - `request_digest` (`text`, `NOT NULL`, 64-hex SHA-256)
   - `idempotency_key` (`uuid`, `NOT NULL`, partial `UNIQUE (candidate_id, idempotency_key) WHERE source_operation = 'validate'` under `I1` — zero `'ingest'` uniqueness enforcement)
   - `created_at` (`timestamptz`, `NOT NULL DEFAULT now()`)
2. **Database Security & Immutability Controls:**
   - `ALTER TABLE public.evidence_validation_results ENABLE ROW LEVEL SECURITY;`
   - `REVOKE ALL ON public.evidence_validation_results FROM PUBLIC, anon, authenticated, service_role;`
   - `GRANT SELECT ON public.evidence_validation_results TO authenticated;`
   - `GRANT SELECT, INSERT ON public.evidence_validation_results TO service_role;` (writes performed via `create_evidence_validation_atomic` / `ingest_validated_evidence_atomic` `SECURITY DEFINER` RPCs)
   - RLS policy `evidence_validation_select_own`: `FOR SELECT TO authenticated USING (candidate_id IS NOT NULL AND candidate_id = (select auth.uid()))` (per reconciled `F01`/`A2`, plus restrictive role policy in `f01-rls-remediation-report.md`)
   - `BEFORE UPDATE OR DELETE` immutability trigger (`prevent_immutable_row_mutation()`) raising `42501` unconditionally.
3. **Round-Trip & Read Validation Parity (`M2-COR-07`):**
   - `saveForUser` stores normalized (`trimmed`, `null`-when-blank) values so `POST` result and subsequent `GET` return identical `submittedEventId` (`undefined` or trimmed string, never `"unknown"`), `evidenceReference`, `payloadDigest`, `status`, `valid`, `issues`, and `createdAt`.
   - `findForUser` validates every element of `row.issues` with Zod `{ field: string().min(1), code: validationIssueCodeSchema, message: string().min(1) }` and throws `500 INTERNAL_ERROR` if persisted JSONB is corrupted.

---

## 8. Required Unit, Integration, and Security Tests (Vitest)

All tests must run via `npm test` (`vitest run`) without `.ts` import suffixes or `node:test`:

1. **Boundary & Canonical Parity Unit Tests (`tests/validation-boundaries.test.ts`):**
   - Flip current `11fd7b9` boundary tests from documenting bugs to **asserting rejection (`needs_review` / `422`)** for: opaque `event.id` (`"evt-1"`), whitespace `event.id` (`"   "`), `durationMinutes` = `0` / `-0` / `-1` / `1.5` / `2147483648` / `Number.MAX_SAFE_INTEGER + 1` / `1e21`, timezone-less / date-only / natural-language / rollover / `>3`-fractional-digit timestamps, `title > 200`, `description > 4000`, `evidenceReference > 2048`, unpaired UTF-16 surrogates, and unknown envelope/event keys.
   - Assert exact trimming and `payload_digest` equality with Layer 1 `computeEvidenceDigest(canonicalizeToUtf8Bytes({ evidenceSchemaVersion: 1, events: [normalizeEvidenceEventV1(...)] }))`.
   - Assert single `malformed_file` emission on 0-byte `text/plain` and rejection of `application/jsonfoo` with `415 UNSUPPORTED_MEDIA_TYPE`.
2. **Idempotency & Concurrency Tests (`tests/validation-route-integration.test.ts`):**
   - First `POST` inserts row; identical retry with same `(candidate_id, idempotency_key)` + same `request_digest` returns `200` with stored result without second insert (`I1`, including persisted `needs_review` attempts).
   - Different payload (`request_digest` mismatch) with same `(candidate_id, idempotency_key)` returns `409 CONFLICT` (`I1`).
   - Cross-operation parity: sharing `Idempotency-Key = K1` between `'validate'` (`evidence_validation_results`) and `'ingest'` (`evidence_events`) for `CandA` does not collide (`I1`), and `CandB` using `K1` succeeds independently (`candidate_id`-scoped).
   - Simulated concurrent `23505` duplicate race executes `SELECT` + constant-time compare cleanly (replay or `409`, never `503`), and RPC tests confirm `'validate:' || p_candidate_id` lock isolation from `'ingest:'` / `'proof:'` (`L1`).
3. **Authorization & Non-Enumeration Security Tests:**
   - Missing/malformed/expired Bearer token -> `401 UNAUTHORIZED`; unconfigured env -> `503 AUTH_UNAVAILABLE`.
   - Missing `app_metadata.role`, unknown role, `"employer"`, `"reviewer"`, `user_metadata.role: "candidate"`, and `app_metadata.roles: ["candidate"]` -> `403 FORBIDDEN`.
   - Non-UUID `user.id` -> `401 UNAUTHORIZED` prior to DB call.
   - `submission.candidateId !== actor.userId` -> `403 FORBIDDEN`, and `create_evidence_validation_atomic` enforces `p_candidate_id = p_actor_id` -> `42501 CANDIDATE_OWNERSHIP_REQUIRED` (`A2`), while table DDL imposes no permanent `candidate_id = actor_id` `CHECK`.
   - `GET /api/v1/evidence/validation?id=<other_candidates_uuid>` -> `404 NOT_FOUND` (identical to absent UUID); `CANDIDATE_A` can still read delegated `candidate_id = CANDIDATE_A, actor_id != CANDIDATE_A` fixture rows under `F01`/`A2`.
4. **Persistence Round-Trip & Corruption Guard Tests:**
   - Valid, whitespace-omitted, and `422` rows produce identical fields on `POST` and `GET`.
   - Corrupted `row.issues` elements (missing `code`, unknown `code`, non-string `message`, non-object element) fail `findForUser` explicitly instead of casting.
5. **Combined Build & Integration Verification:**
   - `npm run typecheck` (`tsc --noEmit`), `npm test` (`vitest run`), and `npm run build` pass with zero errors on combined branch.
   - Live/staging integration suite (only after Member 3 migration & unpause): real Supabase Auth JWTs, live RLS `anon`/cross-user denial, `PUBLIC`/`anon` privilege denial, immutable trigger rejection of `UPDATE`/`DELETE`, and `AD-01` E2E `Validate -> Ingest -> Proof Sign -> Verify`.

---

## 9. Objective Acceptance Criteria

Member 2's corrective implementation can be accepted only when **all** of the following hold:
1. Zero files collide on `lib/validation/evidence.ts`, zero `.ts` import suffixes remain, and `npm run typecheck`, `npm test` (`vitest run`), and `npm run build` pass cleanly on the combined checkout.
2. Every boundary case in `Section 4` is enforced by code and verified by passing negative and positive Vitest assertions.
3. Canonical `payload_digest` produced by validation matches Layer 1 `computeEvidenceDigest` byte-for-byte.
4. `Idempotency-Key` replay vs `409 CONFLICT` passes sequential and concurrent race tests.
5. Auth fails closed (`401`/`403`) on missing/non-candidate roles and non-UUID subjects, and cross-candidate `GET` returns `404 NOT_FOUND`.
6. `SupabaseValidationRepository` matches the Member 3-approved migration schema (`submitted_event_id`, nullable `resolved_evidence_id`, `candidate_id`, `actor_id`, `payload_digest`, `request_digest`, `issues`), passes `POST`-to-`GET` parity tests, and rejects corrupted `issues` rows.
7. All Member 2 documentation accurately cites the final commit SHA, `npm test` (`vitest`), `candidateId` payloads, unified error codes, and metadata-only scope.

---

## 10. Dependencies on Member 3 Verification & Unresolved Pre-Resume Gates

Member 2 **cannot resume implementation** until:
1. **Member 3 completes Part D read-only live verification** ([`docs/member-1-infrastructure-decision-register.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-infrastructure-decision-register.md) Section 6) confirming `schema_migrations`, `pg_default_acl`, `public.evidence_events` row count (`0` rows / single writer for `AD-06`), and storage inventory.
2. **Architecture freeze (`AD-01`–`AD-07`) COMPLETED** in [`docs/member-1-final-architecture-decisions.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-final-architecture-decisions.md) (`AVRL-F26` resolved).
3. **Member 3 executes staging Migration 1 & Migration 2** from [`docs/avrl/staging-migration-design.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-migration-design.md) (`pg_default_acl` + `evidence_events` ownership/RLS + reconciled `evidence_validation_results` DDL & RPCs) and **Ops provisions staging `.env.staging.local` secrets & Auth principals**.
4. **Project Lead explicitly ends Member 2's pause** via a bounded implementation assignment referencing the locked specification.
