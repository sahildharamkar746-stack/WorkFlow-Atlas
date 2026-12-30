# WorkFlow-Atlas — Final Architecture Decisions (`AD-01` – `AD-07`)

**Status:** **`FINALIZED (ARCHITECTURE FREEZE)`** — Cycle 002 *(Reconciled in Cycle 003 for `A2 + I1 + L1`)*  
**Authority:** Member 1 (Technical Lead, Chief Architect & Final Acceptance Authority)  
**Supersedes Open Technical Details In:** [`docs/provisional-architecture-decisions.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/provisional-architecture-decisions.md)  
**Reconciles:** [`docs/member-1-infrastructure-decision-register.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-infrastructure-decision-register.md), [`docs/member-2-corrective-implementation-specification.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-2-corrective-implementation-specification.md), [`docs/crypto-integration-contract.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/crypto-integration-contract.md), [`docs/evidence-api-security-remediation-plan.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/evidence-api-security-remediation-plan.md), [`docs/avrl/f01-rls-remediation-report.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/f01-rls-remediation-report.md), [`docs/avrl/staging-migration-design.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-migration-design.md), `c1da04b:docs/database-schema-review.md`, `11fd7b9`, `ccd1fc6`, and the frozen Layer 1 cryptographic baseline (`85c19c4bfd3eae0b2a8e3e49763dde4e18485637`).

> **Freeze & Reconciliation Guardrails:**
> - All open technical details across `AD-01`–`AD-07` are locked below, including Member 1's Cycle 003 binding approvals **`A2`** (`candidate_id` authoritative ownership vs `actor_id` attribution; no permanent `actor_id = candidate_id` table constraints; MVP self-submission enforced in trusted API handlers + `F07` `SECURITY DEFINER` RPCs), **`I1`** (`public.evidence_events` sole uniqueness enforcer for `'ingest'` on `(candidate_id, idempotency_key)`; `public.evidence_validation_results` owns candidate-scoped `'validate'` uniqueness with duplicate `'ingest'` uniqueness removed), and **`L1`** (`validate:`, `ingest:`, and `proof:` namespaced advisory locks).
> - **Implementation remains unauthorized without explicit wave approval:** Frozen Layer 1 (`85c19c4`) remains untouched, Member 2 remains `PAUSED`, Member 3 remains `READ-ONLY`, and Member 4 remains on `HOLD` pending explicit wave authorization and staging verification.

---

## `AD-01` — Validation Before Ingestion with Immutable Event ID and Payload Digest Binding

### 1. Final Contract
1. **Strict Validation-Before-Ingestion Invariant:** No row may be committed into `public.evidence_events` without first passing strict metadata/canonicalization validation under `reconciledEvidenceEventSchema`, producing an immutable event UUID `id`, canonical `payload_digest`, and linked `'validated'` row in `public.evidence_validation_results`.
2. **Locked UUID Minting & Dual Entry Support:**
   - **Pre-Flight Endpoint (`POST /api/v1/evidence/validate`):** Accepts `schemaVersion: 1`, `candidateId` (`uuid`), strict `event` (with candidate-supplied `uuid` `event.id` to achieve `'validated'`), and optional bounded multipart `file`. Computes `payload_digest` and inserts an append-only record in `public.evidence_validation_results` (`source_operation = 'validate'`, `resolved_evidence_id = NULL`).
   - **Ingestion Endpoint (`POST /api/evidence`):** Preserves backwards compatibility for `CreateEvidenceRequest = Omit<EvidenceEvent, "id">` while adding optional `id?: uuid` and `validationId?: uuid` (`POST` body).
     - When `id` is omitted, the server mints `v_event_id := gen_random_uuid()`, runs full canonical validation synchronously **before** persistence, computes `payload_digest`, and commits **both** `public.evidence_events` and an immutable `'validated'` receipt row in `public.evidence_validation_results` (`source_operation = 'ingest'`, `resolved_evidence_id = v_event_id`) inside one PostgreSQL transaction (`public.ingest_validated_evidence_atomic`).
     - When pre-flight `id` + `validationId` are supplied, the handler verifies ownership (`candidate_id = actor.userId`), `'validated'` status, `submitted_event_id = event.id`, and exact `payload_digest` match before calling `public.ingest_validated_evidence_atomic` with that immutable UUID `event.id` (still binding an ingestion-time `validation_id` atomically without mutating the pre-flight row).
3. **Locked Immutable Linking Without Trigger Exceptions:**
   - `public.evidence_validation_results` remains **100% strictly immutable** (`BEFORE UPDATE OR DELETE` raises `42501` unconditionally — zero update exceptions).
   - `public.evidence_events` adds `validation_id uuid` (declared `REFERENCES public.evidence_validation_results(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED` once Migration 2 applies) and `payload_digest text NOT NULL`. Inside `ingest_validated_evidence_atomic`, PostgreSQL inserts `public.evidence_events` FIRST (`validation_id = v_validation_id` deferred until commit) and immediately inserts the `'ingest'` receipt into `public.evidence_validation_results` (`resolved_evidence_id = v_event_id`) in the same transaction, committing with mutual referential integrity and zero post-insert updates.
4. **Locked Canonical `payload_digest` Computation:**
   - Normalized 9-field payload using frozen Layer 1 `normalizeEvidenceEventV1(event)` (`id` UUID, trimmed `title` `1..200`, trimmed `description` `1..4000`, trimmed `evidenceReference` `1..2048`, UTC ISO-8601 `new Date(ts).toISOString()`, integer `durationMinutes` `1..2147483647`).
   - Digest = `sha256Hex(canonicalizeToUtf8Bytes({ evidenceSchemaVersion: 1, events: [normalized] }, { maxBytes: MAX_PROOF_PAYLOAD_UTF8_BYTES }))`, matching Layer 1 `computeEvidenceDigest` byte-for-byte.
5. **Locked Revalidation Policy:**
   - `POST /api/v1/evidence/validate` permits revalidation of an existing `event.id` owned by `actor.userId` when called with a **new** UUID `Idempotency-Key`, inserting a new immutable row (`source_operation = 'validate'`, `resolved_evidence_id = event.id` resolved atomically inside `create_evidence_validation_atomic`); if `event.id` already exists in `public.evidence_events` belonging to another candidate or legacy `NULL`, `create_evidence_validation_atomic` fails closed (`42501` -> HTTP `404 NOT_FOUND` under `AD-05`).
6. **Proof Generation Gate:** `create_evidence_proof_atomic` verifies inside PostgreSQL that every `evidence_id` in `p_evidence_ids` belongs to `p_candidate_id` (`candidate_id IS NOT NULL`), has `validation_id IS NOT NULL`, and references a `'validated'` validation row matching `resolved_evidence_id = e.id`, `candidate_id = p_candidate_id`, and `v.payload_digest = e.payload_digest`.

### 2. Exact API Behavior
- `POST /api/v1/evidence/validate`: Returns `201` on first `'validated'`, `422` on first `'needs_review'`, `200` on idempotent replay. Does **not** insert into `public.evidence_events`.
- `POST /api/evidence`: Requires `Authorization: Bearer <jwt>` and UUID `Idempotency-Key` header (recommended uniform ingestion idempotency). Fails closed before inserting `evidence_events` if validation produces any issue or if supplied `validationId`/`id` mismatches `payload_digest`. Returns `201` (`200` on idempotent replay) with `{ data: EvidenceEvent, idempotentReplay: boolean }` (note `EvidenceResponse` backwards-compatible `data`).
- `POST /api/proofs`: Enforces `AD-01` validation binding in orchestrator + atomic RPC before signing and persisting `ProofArtifact`.

### 3. Exact Schema Implications
- `public.evidence_events` (Migrations 1 + 2 / `F04` + `F07` Part 1): `candidate_id uuid` (authoritative ownership -> `auth.users(id) ON DELETE RESTRICT`), `actor_id uuid` (authenticated attribution -> `auth.users(id) ON DELETE RESTRICT`), `inserted_at timestamptz NOT NULL DEFAULT now()`, `payload_digest text`, `idempotency_key uuid`, `request_digest text`, and `validation_id uuid` (deferred FK added in Migration 2). Isolated `F04` enforces paired nullable ownership parity `((candidate_id IS NULL AND actor_id IS NULL) OR (candidate_id IS NOT NULL AND actor_id IS NOT NULL))`, unowned-row cleanliness (`candidate_id IS NOT NULL OR (actor_id IS NULL AND payload_digest IS NULL AND idempotency_key IS NULL AND request_digest IS NULL)`), and paired idempotency/request digests (`(idempotency_key IS NULL) = (request_digest IS NULL)`). Migration 2 adds `CHECK (candidate_id IS NULL OR (validation_id IS NOT NULL AND actor_id IS NOT NULL AND payload_digest ~ '^[0-9a-f]{64}$'))`. **No permanent table `CHECK (actor_id = candidate_id)` constraint is imposed (`A2`).** Partial `UNIQUE (candidate_id, idempotency_key) WHERE candidate_id IS NOT NULL AND idempotency_key IS NOT NULL` is the sole uniqueness enforcer for `'ingest'` idempotency (`I1`). Direct `INSERT`/`UPDATE`/`DELETE` grants are revoked from `PUBLIC`, `anon`, and `authenticated`; `SELECT` uses RLS (`candidate_id = (select auth.uid())`) via user-scoped JWT clients while validated writes go exclusively through `public.ingest_validated_evidence_atomic(...)`.
- `public.evidence_validation_results` (Migration 2): `resolved_evidence_id uuid REFERENCES public.evidence_events(id) ON DELETE RESTRICT`, `source_operation text CHECK (source_operation IN ('validate', 'ingest'))`, `payload_digest text`, without permanent `CHECK (candidate_id = actor_id)` (`A2`).

### 4. Error Behavior
- Uncanonicalizable / invalid ingestion payload: `400 INVALID_REQUEST` (malformed JSON / wrong root / missing required `CreateEvidenceRequest` fields) or `422 VALIDATION_FAILED` (`{ error: { code: "VALIDATION_FAILED", message, issues }, data? }`).
- Missing/invalid/mismatched `validationId` or unvalidated event during proof generation: `404 NOT_FOUND` if foreign `validationId`/`evidenceId` (`AD-05`), `422 VALIDATION_FAILED` / `400 INVALID_REQUEST` if owned event lacks valid `payload_digest` binding.

### 5. Idempotency Behavior
- `POST /api/evidence` enforces `'ingest'` idempotency exclusively through `(candidate_id, idempotency_key)` on `public.evidence_events` (`evidence_events_candidate_idempotency_uidx`, sole ingest uniqueness enforcer per `I1`) + `public.ingest_validated_evidence_atomic` under domain-namespaced advisory lock `pg_advisory_xact_lock(hashtextextended('ingest:' || p_candidate_id::text, 0))` (`L1`), using canonical `request_digest = sha256Hex(canonicalizeToUtf8Bytes({ route: "POST /api/evidence", schemaVersion: 1, candidateId, payload: { persona, eventType, title, description, timestamp, durationMinutes, source, evidenceReference }, suppliedEventId: body.id ?? null, preflightValidationId: body.validationId ?? null }))`. Excluding any server-minted random `id` ensures deterministic retries with the same `Idempotency-Key` yield an identical `request_digest` (`200` replay, `409 CONFLICT` on mismatch); any collision on supplied `id` belonging to another candidate or `NULL` returns `404 NOT_FOUND` (`AD-05`), while a same-candidate PK collision with a new `Idempotency-Key` returns `409 CONFLICT`. `'ingest'` receipt rows in `public.evidence_validation_results` retain `idempotency_key` and `request_digest` as immutable audit provenance with zero duplicate ingest uniqueness constraint (`I1`).
- `POST /api/v1/evidence/validate` scopes `(candidate_id, idempotency_key)` strictly under partial unique index `WHERE source_operation = 'validate'` on `public.evidence_validation_results` (`I1`) and namespaced lock `'validate:' || p_candidate_id::text` (`L1`), eliminating key collisions with `'ingest'` and cross-actor crashes.

### 6. Authorization Behavior
- In MVP (`A2`), only `actor.role === "candidate"` (`AD-04`) is authorized to validate or ingest evidence, and candidate self-submission (`candidate_id = actor_id = actor.userId`) is enforced in **both trusted API handlers AND `F07` `SECURITY DEFINER` RPCs** (`42501 CANDIDATE_OWNERSHIP_REQUIRED` on `NULL` or `p_candidate_id <> p_actor_id`), never as a permanent table `CHECK (actor_id = candidate_id)` constraint. Future delegation requires an explicit authorization-policy change across handlers, RPC policy guards, and audit/digest contracts.
- `candidate_id IS NULL` legacy rows can never be validated into ownership, read, disclosed, or signed.

### 7. Test Requirements
- Byte-for-byte digest parity test between validation `payload_digest` and Layer 1 `computeEvidenceDigest`.
- Atomic rollback test: injection failure between validation row creation and `evidence_events` creation leaves `0` rows in both tables.
- Pre-flight mismatch test: tampering any event field after `POST /api/v1/evidence/validate` before `POST /api/evidence` fails closed.
- Proof gating test: `create_evidence_proof_atomic` rejects any `evidence_events` row missing `validation_id` or `payload_digest` parity with `42501`/`422`.

### 8. Affected Files
- `lib/contracts/evidence-reconciliation.ts`, `lib/validation/evidence.ts`, `lib/validation/evidence-metadata.ts`
- `lib/evidence/handlers.ts`, `lib/evidence/repository.ts`, `lib/supabase/server.ts`
- `lib/proof/orchestrator.ts`, `lib/supabase/crypto-adapters.ts`
- `types/evidence-api.ts`, `types/validation.ts`

### 9. Migration Dependencies
- Requires **Migration 1** (`evidence_events` ownership/defaults) + **Migration 2** (`evidence_validation_results`, `validation_id` deferred FK, `ingest_validated_evidence_atomic`) + **Migration 3** (`create_evidence_proof_atomic` validation gate).

---

## `AD-02` — Canonical Validation Persistence Schema (`submitted_event_id`, Nullable `resolved_evidence_id`, `candidate_id`, Structured `issues`)

### 1. Final Contract
1. Table `public.evidence_validation_results` permanently standardizes on:
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT` *(authoritative evidence/validation ownership — `A2`)*
   - `actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT` *(authenticated actor attribution only; no permanent table `CHECK (candidate_id = actor_id)` constraint — `A2`)*
   - `source_operation text NOT NULL CHECK (source_operation IN ('validate', 'ingest')) DEFAULT 'validate'`
   - `submitted_event_id text` (`CHECK (submitted_event_id IS NULL OR (char_length(submitted_event_id) BETWEEN 1 AND 256 AND submitted_event_id = btrim(submitted_event_id)))`) — never `"unknown"`
   - `resolved_evidence_id uuid REFERENCES public.evidence_events(id) ON DELETE RESTRICT` (nullable on standalone pre-flight `validate`; populated for `'ingest'` or revalidation of an owned existing event)
   - `evidence_reference text` (`CHECK (evidence_reference IS NULL OR (char_length(evidence_reference) BETWEEN 1 AND 2048 AND evidence_reference = btrim(evidence_reference)))`)
   - `schema_version integer NOT NULL CHECK (schema_version = 1)`
   - `validator_version text NOT NULL CHECK (char_length(validator_version) BETWEEN 1 AND 100)`
   - `status text NOT NULL CHECK (status IN ('validated', 'needs_review'))`
   - `issues jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(issues) = 'array')`
   - `payload_digest text` (`CHECK (payload_digest IS NULL OR payload_digest ~ '^[0-9a-f]{64}$')` and `CHECK (status <> 'validated' OR payload_digest ~ '^[0-9a-f]{64}$')`)
   - `request_digest text NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$')`
   - `idempotency_key uuid NOT NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
2. **Resolved Technical Locks:**
   - **`payload_digest` on `422` (`needs_review`):** Locked nullable (`NULL` whenever `event` fails normalization/canonicalization; optionally populated if 9-field event is canonicalizable while file fails). `'validated'` requires non-null 64-hex lowercase SHA-256.
   - **Cardinality per `event.id`:** Historical multiple validation attempts (`validate` / `ingest`) per `event.id` are allowed (`resolved_evidence_id` indexed non-uniquely); `evidence_events.validation_id` pins the binding validation record at ingestion.
   - **Retention:** Orphaned `needs_review` rows (`resolved_evidence_id IS NULL`) are retained append-only during MVP for diagnostic auditability (no user delete routes; future TTL archival requires explicit post-MVP retention policy).
   - **JSONB `issues` Validation:** PostgreSQL enforces `jsonb_typeof(issues) = 'array'` and status cardinality `(status = 'validated' AND jsonb_array_length(issues) = 0) OR (status = 'needs_review' AND jsonb_array_length(issues) > 0)`; TypeScript `SupabaseValidationRepository.findForUser` validates every array element with strict Zod schema (`{ field: string().min(1), code: validationIssueCodeSchema, message: string().min(1) }`), throwing a repository retrieval error (`500 INTERNAL_ERROR`) if corrupted.
3. **Domain Type Separation:** `EvidenceMetadataValidationResult` (`types/validation.ts`) stays distinct from Sentinel `ValidationResult` (`types/evidence.ts`).

### 2. Exact API Behavior
- Persisted `submitted_event_id` and `evidence_reference` are normalized (`trimmed`, `undefined` when null) **before** computing the API return object on `POST`, ensuring identical representation on subsequent `GET /api/v1/evidence/validation?id=<uuid>`.
- API never substitutes `"unknown"` for absent/blank `submittedEventId` (`submittedEventId?: string`).

### 3. Exact Schema Implications
- Partial unique index `evidence_validation_candidate_validate_idempotency_uidx`: `UNIQUE (candidate_id, idempotency_key) WHERE source_operation = 'validate'` owns validation idempotency on `public.evidence_validation_results`, removing duplicate `'ingest'` uniqueness enforcement (`public.evidence_events` owns `'ingest'` idempotency exclusively per `I1`).
- `REVOKE ALL ON public.evidence_validation_results FROM PUBLIC, anon, authenticated, service_role;`, `GRANT SELECT ON ... TO authenticated;`, `GRANT SELECT, INSERT ON ... TO service_role;` (writes via `SECURITY DEFINER` RPCs owned by server), RLS `SELECT` policy `candidate_id = (select auth.uid())` (`candidate_id` authoritative per `A2`/`F01`), and `BEFORE UPDATE OR DELETE` trigger raising `42501`.

### 4. Error Behavior
- Database constraint violations (`23514` CHECK, `22P02`) map cleanly (input errors caught before DB return `422 VALIDATION_FAILED` or `400 INVALID_REQUEST`; corrupted DB reads return `500 INTERNAL_ERROR`).
- Missing or cross-candidate `GET` IDs return `404 NOT_FOUND` (`AD-05`).

### 5. Idempotency Behavior
- Enforced for `'validate'` per `(candidate_id, idempotency_key)` (`WHERE source_operation = 'validate'`) + constant-time `request_digest` check (`AD-03`, `I1`) under `'validate:'`-namespaced advisory lock (`L1`); `'ingest'` receipts preserve `idempotency_key` and `request_digest` as immutable audit context without duplicating uniqueness enforcement on `public.evidence_validation_results`.

### 6. Authorization Behavior
- Candidate-only `SELECT` via RLS (`candidate_id = (select auth.uid())` per `A2`/`F01`) using user-scoped client (`SUPABASE_ANON_KEY` + user JWT). Under MVP rule `A2`, trusted API handlers and `SECURITY DEFINER` RPCs reject `p_candidate_id <> p_actor_id` or `NULL` with `42501` while table schemas impose no permanent `actor_id = candidate_id` constraint. Future delegation requires an explicit authorization-policy change.

### 7. Test Requirements
- Round-trip `POST` vs `GET` parity tests across `'validated'`, `'needs_review'`, whitespace-omitted fields (`submittedEventId` / `evidenceReference` undefined), and `payloadDigest` null vs 64-hex.
- Corrupted `issues` DB read test verifying strict rejection instead of unsafe `as ValidationIssue[]` cast.
- Live trigger & privilege tests rejecting `UPDATE`/`DELETE` even as `service_role` and rejecting `anon` `SELECT`/`INSERT`.

### 8. Affected Files
- `types/validation.ts`, `lib/validation/evidence-metadata.ts`, `lib/validation/metadata-supabase.ts`, `lib/validation/metadata-http.ts`
- `11fd7b9:docs/evidence_validation_results.migration.sql` (superseded by Migration 2 in [`staging-migration-design.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-migration-design.md))

### 9. Migration Dependencies
- Requires **Migration 1** (`evidence_events` ownership baseline before `resolved_evidence_id` FK can be enforced alongside tenant RLS) and ships in **Migration 2**.

---

## `AD-03` — Idempotent Retry Replay and HTTP `409` Conflict on Key Reuse

### 1. Final Contract
1. All three write endpoints — `POST /api/evidence` (ingestion), `POST /api/v1/evidence/validate` (validation), and `POST /api/proofs` (proof signing) — require a valid UUID `Idempotency-Key` header (`400 INVALID_REQUEST` if absent/invalid), scoped per **`candidate_id`** (`I1` / `AD-03` §6).
2. **Locked Replay Status Code:** Identical `(candidate_id, idempotency_key)` + constant-time matching `request_digest` returns **HTTP `200 OK`** with `{ data: <stored resource>, idempotentReplay: true }` across **all three endpoints** — including replay of an earlier persisted `needs_review` validation result (`data.valid === false`, `data.status === "needs_review"`, `idempotentReplay === true`).
3. **Locked Canonical `request_digest` for Validation (`POST /api/v1/evidence/validate`):**
   `sha256Hex(canonicalizeToUtf8Bytes({ route: "POST /api/v1/evidence/validate", validatorVersion: VALIDATOR_VERSION, schemaVersion: body.schemaVersion ?? null, candidateId: actor.userId, submission: parsedSubmission, file: uploadedFile ? { fileName: uploadedFile.fileName, contentType: mimeBase(uploadedFile.contentType), sizeBytes: uploadedFile.bytes.byteLength, sha256: sha256Hex(uploadedFile.bytes) } : null }))`.
   Including `sha256(uploadedFile.bytes)` catches differing uploaded bytes under the same `Idempotency-Key` without persisting file contents (`AD-06`), and including `validatorVersion` prevents replaying obsolete validation rules after a validator upgrade (`409 CONFLICT`).
4. **Locked Proof Digest-Reuse Key Alias Tracking (`M1-REG-08`):**
   - Table `public.evidence_proof_idempotency_aliases (candidate_id uuid, idempotency_key uuid, request_digest text, proof_id uuid REFERENCES public.evidence_proofs(id) ON DELETE RESTRICT, PRIMARY KEY (candidate_id, idempotency_key))`.
   - Inside `create_evidence_proof_atomic`: under namespaced `pg_advisory_xact_lock(hashtextextended('proof:' || p_candidate_id::text, 0))` (`L1`), lookup checks **both** `evidence_proofs (candidate_id, idempotency_key)` and `evidence_proof_idempotency_aliases (candidate_id, idempotency_key)`. When `p_reuse_active_by_digest = true` returns an existing active proof for a new key, it inserts `(p_candidate_id, p_idempotency_key, p_request_digest, v_existing.id)` into `evidence_proof_idempotency_aliases` (strictly append-only) so any later request using that second key with a different payload reliably raises `23505` / `409 CONFLICT`.
5. **Locked Validation & Ingestion Concurrency & Lock Namespacing (`L1`):** Both `public.create_evidence_validation_atomic(...)` and `public.ingest_validated_evidence_atomic(...)` use domain-namespaced advisory locks keyed by `candidate_id` (`pg_advisory_xact_lock(hashtextextended('validate:' || p_candidate_id::text, 0))` and `pg_advisory_xact_lock(hashtextextended('ingest:' || p_candidate_id::text, 0))`), eliminating concurrent `23505` insert races cleanly without cross-blocking validation, ingestion, and proof generation.

### 2. Exact API Behavior
- Missing / non-UUID `Idempotency-Key`: `400 INVALID_REQUEST`.
- First valid request: `201` (or `422 VALIDATION_FAILED` on new `needs_review` validation).
- Exact retry (same candidate scope, same key, constant-time equal `request_digest`): `200` with `{ data, idempotentReplay: true }`, zero new row inserts.
- Key reuse with different `request_digest`: `409 CONFLICT` (never masked as `503`).

### 3. Exact Schema Implications
- `public.evidence_validation_results`: `request_digest text NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$')`, partial unique index `(candidate_id, idempotency_key) WHERE source_operation = 'validate'` (duplicate `'ingest'` uniqueness enforcement removed per `I1`), RPC `create_evidence_validation_atomic` (`'validate:' || p_candidate_id` lock per `L1`).
- `public.evidence_events`: **sole uniqueness enforcer for `'ingest'` idempotency (`I1`)** via `idempotency_key uuid`, `request_digest text`, paired CHECK `((idempotency_key IS NULL) = (request_digest IS NULL))`, and partial `UNIQUE (candidate_id, idempotency_key) WHERE candidate_id IS NOT NULL AND idempotency_key IS NOT NULL`; RPC `ingest_validated_evidence_atomic` (`'ingest:' || p_candidate_id` lock per `L1`).
- `public.evidence_proof_idempotency_aliases`: `PRIMARY KEY (candidate_id, idempotency_key)`, RLS enabled, `REVOKE ALL FROM PUBLIC, anon, authenticated`.

### 4. Error Behavior
- Constant-time comparison (`constantTimeEqualSha256Hex`) always runs in TypeScript alongside exact `IS DISTINCT FROM` equality inside domain-namespaced advisory-locked PostgreSQL transactions (`L1`).
- Distinct PostgreSQL RPC error mapping (never masked into generic `503`):
  - `23505` (`IDEMPOTENCY_CONFLICT` / same-candidate `EVENT_ID_CONFLICT`) -> `409 CONFLICT`.
  - `42501` (`EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED` / `PREFLIGHT_VALIDATION_NOT_FOUND`) -> `404 NOT_FOUND` (`AD-05`), or `403 FORBIDDEN` on `CANDIDATE_OWNERSHIP_REQUIRED`.
  - `22023` (`EVIDENCE_NOT_VALIDATED` / `PREFLIGHT_VALIDATION_MISMATCH`) -> `422 VALIDATION_FAILED`, or `400 INVALID_REQUEST` on `INVALID_EVIDENCE_IDS_LENGTH` / `DUPLICATE_EVIDENCE_IDS` / `INVALID_*_BINDING`.
  - `55000` (`SIGNING_KEY_NOT_ACTIVE`) -> `503 SIGNING_UNAVAILABLE`.

### 5. Idempotency Behavior
- Strict `1` row created per distinct valid submission; secondary digest-deduplicated proof keys recorded atomically in `evidence_proof_idempotency_aliases`.

### 6. Authorization Behavior
- Idempotency keys are tenant-isolated by authoritative **`candidate_id`** (`I1`; in MVP handlers + RPCs `p_candidate_id = p_actor_id` derived from verified JWT under `A2`). Candidate B using the same UUID `Idempotency-Key` as Candidate A creates Candidate B's own independent resource and never leaks or collides with Candidate A's record.

### 7. Test Requirements
- Dual-key conflict test (`k1` creates active proof -> `k2` reuses by digest `200` -> `k2` reused with modified payload MUST return `409`).
- Validation replay test (`201 -> 200` and `422 -> 200` with `idempotentReplay: true`) and byte-tampered multipart retry test (`409`).
- Parallel concurrency race tests verifying exactly `1` active proof and `1` validation row across simultaneous identical requests.

### 8. Affected Files
- `lib/supabase/crypto-adapters.ts`, `lib/proof/orchestrator.ts`, `lib/validation/metadata-supabase.ts`, `lib/validation/metadata-http.ts`, `lib/evidence/handlers.ts`, `lib/evidence/repository.ts`

### 9. Migration Dependencies
- Requires **Migration 2** (`create_evidence_validation_atomic`, `ingest_validated_evidence_atomic`) and **Migration 3** (`evidence_proof_idempotency_aliases`, hardened `create_evidence_proof_atomic`).

---

## `AD-04` — Explicit Server-Controlled Role Claims Only (Fail Closed on Missing or Unknown Roles)

### 1. Final Contract
1. **Strict Single Claim (`app_metadata.role`):** Valid roles are strictly `"candidate" | "employer" | "reviewer"` in `app_metadata.role` from `/auth/v1/user` (with `user.id` verified against `z.uuid()`).
2. **`AuthResult` Extension (`types/auth.ts`):** Extend failure branch directly in `SupabaseBearerAuthenticator.authenticate`:
   `{ ok: false; status: 401 | 403 | 503; code: "UNAUTHORIZED" | "FORBIDDEN" | "AUTH_UNAVAILABLE"; message: string }`.
   When a Bearer token authenticates a valid UUID `user.id` whose `app_metadata.role` is missing, `null`, non-string, array-only, `"service"`, or any unknown value (even if `user_metadata.role` is set), `SupabaseBearerAuthenticator` returns **`{ ok: false, status: 403, code: "FORBIDDEN", ... }`**. Remove `"candidate"` default fallback completely.
3. **Complete Retirement of `app_metadata.roles[]`:** `app_metadata.roles` array parsing is permanently removed; both Member 1 and Member 2 use the unified `SupabaseBearerAuthenticator`.
4. **Locked `"reviewer"` Role Scope for MVP:**
   - `"reviewer"` may call `POST /api/proofs/verify` (stateless verification of supplied proof payload + events without disclosure DB reads) and `GET /api/crypto/keys/[keyId]`.
   - `"reviewer"` is **denied (`403 FORBIDDEN`)** on candidate routes (`POST /api/evidence`, `POST /api/v1/evidence/validate`, `GET /api/v1/evidence/validation`, `POST /api/proofs`, `/api/disclosures*`), on employer disclosure routes (`GET /api/evidence`, `GET /api/proofs`), and when supplying `disclosureId` to `POST /api/proofs/verify` (preventing foreign `disclosureId` audit FK probing).
   - No `/api/reviewer/*` endpoints or reviewer RLS policies ship in MVP (`reviewer` DB audit/compliance views require a separate future ADR & RLS specification).

### 2. Exact API Behavior
- Missing / malformed / invalid / expired Bearer token or non-UUID `user.id`: `401 UNAUTHORIZED`.
- Unconfigured `SUPABASE_URL`/`SUPABASE_ANON_KEY` or auth upstream 5xx/network error: `503 AUTH_UNAVAILABLE`.
- Valid JWT lacking valid singular `app_metadata.role` in `{"candidate", "employer", "reviewer"}`: `403 FORBIDDEN`.
- Wrong role for endpoint (e.g., `"employer"` calling `POST /api/evidence` or `POST /api/proofs`): `403 FORBIDDEN`.

### 3. Exact Schema Implications
- `auth.users`: Every active test/MVP user account must carry server-set `raw_app_meta_data.role IN ('candidate', 'employer', 'reviewer')`.
- `proof_audit_events.actor_role` keeps `CHECK (actor_role IN ('candidate', 'employer', 'reviewer', 'service'))`. Authenticator-level `403` blocks invalid-role accounts before domain routes without storing unmapped role values.

### 4. Error Behavior
- Always returns `{ error: { code: "UNAUTHORIZED" | "FORBIDDEN" | "AUTH_UNAVAILABLE", message } }` with matching HTTP status `401`/`403`/`503`.

### 5. Idempotency Behavior
- Auth & role checks execute **before** parsing `Idempotency-Key` or touching DB state; unauthorized retries never inspect or pollute idempotency records.

### 6. Authorization Behavior
- Zero client-controlled metadata (`user_metadata`, headers, query/body roles) is ever trusted.

### 7. Test Requirements
- Unit + live `/auth/v1/user` tests covering: missing token (`401`), non-UUID `user.id` (`401`), missing `app_metadata.role` (`403`), unknown `app_metadata.role: "admin"` (`403`), `app_metadata.role: "service"` spoof (`403`), `app_metadata.roles: ["candidate"]` (`403`), `user_metadata.role: "candidate"` without `app_metadata.role` (`403`), `"reviewer"` denied on candidate/employer endpoints (`403`) and allowed on standalone `POST /api/proofs/verify` (`200`).

### 8. Affected Files
- `types/auth.ts`, `lib/auth/authenticator.ts`
- `lib/evidence/handlers.ts`, `lib/proof/handlers.ts`, `lib/validation/metadata-http.ts`, `lib/validation/metadata-supabase.ts`

### 9. Migration Dependencies
- Requires live `auth.users` provisioning (`LV-05`) and `SUPABASE_ANON_KEY` (`AVRL-F15`); zero blocking SQL migrations.

---

## `AD-05` — Non-Enumerating HTTP `404` for Cross-Candidate Inaccessible Resources

### 1. Final Contract
1. **Single-Resource Lookup / Mutation Non-Enumeration Rule:** Any endpoint targeting a specific resource by ID (`evidenceId`, `validationId`, `proofId`, `disclosureId`, or an evidence array containing foreign `evidenceIds` in `POST /api/proofs`) **MUST return HTTP `404 NOT_FOUND`** (`{ error: { code: "NOT_FOUND", message: "<Resource> not found" } }`) when the target:
   - does not exist,
   - belongs to another candidate (`candidate_id !== actor.userId`),
   - has legacy `candidate_id IS NULL`, or
   - (for `"employer"`) lacks an active, non-revoked, unexpired disclosure (`grantee_id === actor.userId`, full proof coverage).
2. **`POST /api/proofs` Foreign `evidenceIds` Locked Behavior:** [`ProofOrchestrationService.createProof`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L224-L259) collapses `unauthorizedIds` and `missingIds` into **HTTP `404 NOT_FOUND`** (`"One or more requested evidence records were not found"`), eliminating UUID probing via `POST /api/proofs`.
3. **Where `403 FORBIDDEN` Remains Scoped (Caller Policy Rejections Without Existence Leak):**
   - Wrong `actor.role` for the operation (e.g., `"employer"` calling `POST /api/proofs`, `"candidate"` or `"reviewer"` passing `?disclosureId=` / `{ disclosureId }`).
   - Explicit body/query candidate claim mismatch before lookup (`request.candidateId !== actor.userId` or `?candidateId= !== actor.userId`).
   - `"employer"` calling an employer-scoped route without `?disclosureId=` / `{ disclosureId }`.
4. **Locked Employer Read Routes:** Symmetric disclosure-scoped querying on `GET /api/evidence?disclosureId=<uuid>`, `GET /api/evidence/[id]?disclosureId=<uuid>`, `GET /api/proofs?disclosureId=<uuid>`, `GET /api/proofs/[id]?disclosureId=<uuid>`, `POST /api/proofs/[id]/verify`, and `POST /api/proofs/verify` — plus candidate disclosure management routes `POST /api/disclosures`, `GET /api/disclosures`, `GET /api/disclosures/[id]`, `DELETE /api/disclosures/[id]` (soft revoke setting `status = 'revoked'`, `revoked_at = now()`).
5. **Internal Audit Granularity Preserved:** `proof_audit_events` continues recording exact internal denial codes (`FORBIDDEN`, `DISCLOSURE_NOT_FOUND`, `DISCLOSURE_REVOKED`, `DISCLOSURE_EXPIRED`, `DISCLOSURE_GRANTEE_MISMATCH`, `EVIDENCE_NOT_SHARED`) even though the external HTTP response collapses inaccessible target lookups to `404 NOT_FOUND`.

### 2. Exact API Behavior
- `GET /api/evidence/[id]`: Absent, foreign, `candidate_id IS NULL`, or outside employer `disclosureId` -> `404 NOT_FOUND` (employer missing `?disclosureId=` -> `403 FORBIDDEN`).
- `GET /api/v1/evidence/validation?id=<uuid>`: Absent or foreign -> `404 NOT_FOUND`.
- `GET /api/proofs/[id]` & `POST /api/proofs/[id]/verify`: Absent, foreign, or failed `authorizeProofRead` disclosure check -> `404 NOT_FOUND` (employer missing `disclosureId` or candidate passing `disclosureId` -> `403 FORBIDDEN`).
- `GET /api/proofs?disclosureId=<uuid>` & `GET /api/evidence?disclosureId=<uuid>` (for employer): Invalid/foreign/revoked/expired `disclosureId` -> `404 NOT_FOUND`.
- `GET/DELETE /api/disclosures/[id]`: Absent or foreign `candidate_id` (or non-party read) -> `404 NOT_FOUND`.

### 3. Exact Schema Implications
- PostgreSQL RLS policies for `authenticated` naturally produce `0` rows (matching `404 NOT_FOUND`) for foreign/revoked/`NULL` rows; `proof_audit_events` RLS likewise excludes `PROOF_ACCESS_DENIED` rows from attacker `actor_id` queries so PostgREST cannot be used to enumerate denied foreign `candidate_id`s.
- `SupabaseAtomicProofRepository` maps `42501` (`EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED`) cleanly to `404 NOT_FOUND` when invoked for evidence selection checks.

### 4. Error Behavior
- External HTTP bodies return `{ error: { code: "NOT_FOUND", message: ... } }` (`404`) with identical phrasing whether the UUID does not exist or belongs to another candidate.

### 5. Idempotency Behavior
- Denied `404` requests do not consume or mutate idempotency state.

### 6. Authorization Behavior
- Candidate isolation enforced symmetrically by API handlers + PostgreSQL RLS (`candidate_id = (select auth.uid())`).

### 7. Test Requirements
- Update existing assertions in `tests/proof-orchestration.test.ts` and `tests/proof-api.test.ts` where cross-candidate `getProof` / `verifyStoredProof` / `createProof(foreignEvidenceId)` expect `403` -> assert `404 NOT_FOUND` + verify audit event still records internal `errorCode` (`FORBIDDEN` / `DISCLOSURE_REVOKED`).
- Equivalence test asserting byte-identical HTTP status (`404`) and error shape between random nonexistent UUID and Candidate B's valid UUID.

### 8. Affected Files
- `lib/proof/orchestrator.ts` (`createProof`, `authorizeProofRead`, `listProofs`, `verifyStandaloneProof`)
- `lib/evidence/handlers.ts`, `lib/evidence/repository.ts`
- `app/api/disclosures/**` (new routes)
- `docs/crypto-integration-contract.md`, `tests/proof-orchestration.test.ts`, `tests/proof-api.test.ts`

### 9. Migration Dependencies
- Requires **Migration 1** (`evidence_events` ownership + RLS) & **Migration 3** (`evidence_disclosures` + `proof_audit_events` + `evidence_events_select_disclosed`).

---

## `AD-06` — Metadata-Only MVP Scope (Defer Storage Buckets, CDC Backfill, and External KMS)

### 1. Final Contract
1. **Strict Metadata-Only Runtime & Storage Scope:** MVP stores only `evidence_reference` (`1..2048` char string) and validation diagnostics (`issues`, `payload_digest`, `request_digest`). Uploaded multipart file bytes in `POST /api/v1/evidence/validate` are bounded-read into memory for syntax/magic-byte verification + transient `request_digest` SHA-256 and **immediately discarded**. No binary blobs, Supabase Storage buckets, `evidence_files`, or `file_removal_jobs` exist in MVP (`LV-08` confirmed `0` buckets, `0` objects).
2. **Locked Precondition for Deferring CDC / 7-Day WAL Spool (`M1-REG-15` / `LV-07`):**
   - Logical-replication CDC and external 7-day WAL spooling (`docs/infrastructure-verification-plan.md` §§2–6) stay deferred **if and only if** at the authorized cutover window on target DB: (a) `anon` and `authenticated` write grants on `public.evidence_events` are revoked under a write barrier, (b) `SELECT count(*) = 0` on `public.evidence_events` immediately prior to DDL application, and (c) `0` replication slots exist. If `count(*) > 0` at cutover, DDL halts immediately and triggers legacy ownership reconciliation.
3. **Locked User-Facing Metadata Disclaimer:** Both validation API documentation (`docs/evidence-validation.md`) and Member 4 UI verification/submission surfaces must explicitly display:
   > *"MVP validation verifies request metadata and transient file syntax in memory only. Uploaded files are not persisted, malware-scanned, or included in v1 cryptographic digests; issuer identity and factual truth remain not assessed."*
4. **Deferred Post-MVP Upgrades (Explicit Gates):**
   - Binary uploads (`evidenceSchemaVersion: 2`, Storage buckets, `evidence_files`, `file_removal_jobs`, §7 deletion gate).
   - External KMS / HSM custody (replaces `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM` closure in `lib/crypto/signing-boundary.ts`).
   - `GET /api/crypto/keys/[keyId]` CDN cache headers / rate-limiting & `server-only` compile-time enforcement (`AVRL-F23`).

### 2. Exact API Behavior
- No binary upload/download or Storage signed-URL endpoints exist in MVP (`503`/`404`).
- `ProofVerificationReport.issuerTrust.status` remains permanently `"not_assessed"`.

### 3. Exact Schema Implications
- `0` Storage buckets (`storage.buckets`), `0` replication slots (`pg_replication_slots`), zero `evidence_files` / `file_removal_jobs` tables in Migrations 1–3.

### 4. Error Behavior & 5. Idempotency Behavior & 6. Authorization Behavior
- Multipart file rejection stays `413` (`> 11 MiB` / `> 10 MiB` file), `415 UNSUPPORTED_MEDIA_TYPE`, or `422 VALIDATION_FAILED` (`malformed_file`, `invalid_file_signature`, `file_mime_mismatch`, `file_extension_mismatch`). File bytes SHA-256 enters `request_digest` transiently and is never stored.

### 7. Test Requirements
- Live post-migration check verifying `storage.buckets` remains `0` rows, `pg_replication_slots` remains `0`, and Member 4 E2E DOM check confirming `trustBoundary.summary` / metadata-only disclaimer visibility.

### 8. Affected Files
- `docs/infrastructure-verification-plan.md`, `11fd7b9:docs/evidence-validation.md`
- `ccd1fc6:app/employer/verify/page.tsx`, `ccd1fc6:components/employer/demo-data.ts`, `ccd1fc6:app/candidate/**`

### 9. Migration Dependencies
- Pre-cutover gate in [`staging-migration-design.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-migration-design.md) Migration 1 (`count(*) = 0` assertion block).

---

## `AD-07` — Standardized Module Conventions, Vitest Runner, and Unified API Error Envelope

### 1. Final Contract
1. **Unified Error & Validation Payload Envelopes:**
   - **Shared Error Envelope (all API routes):**
     `{ error: { code: ApiErrorCode, message: string, issues?: { field: string; message: string; code?: string }[] } }` (optional `code` on `issues[]` supports structured validation issue codes alongside `{ field, message }`).
   - **Locked Shared `ApiErrorCode` Union (defined in new `types/api-error.ts`, re-exported by `types/evidence-api.ts` & `types/proof.ts`):**
     `"INVALID_REQUEST" | "UNAUTHORIZED" | "AUTH_UNAVAILABLE" | "FORBIDDEN" | "NOT_FOUND" | "METHOD_NOT_ALLOWED" | "CONFLICT" | "PAYLOAD_TOO_LARGE" | "UNSUPPORTED_MEDIA_TYPE" | "VALIDATION_FAILED" | "SIGNING_UNAVAILABLE" | "SERVICE_UNAVAILABLE" | "INTERNAL_ERROR"`.
   - **Validation Endpoint Response Wrappers (`POST /api/v1/evidence/validate` & `GET /api/v1/evidence/validation`):**
     - `201` (new `'validated'`) & `200` (replay of `'validated'` or `'needs_review'`): `{ data: EvidenceMetadataValidationResult, idempotentReplay: boolean }`.
     - `422` (new `'needs_review'`): `{ error: { code: "VALIDATION_FAILED", message: "Evidence submission requires review due to validation issues", issues: result.issues.map(i => ({ field: i.field, code: i.code, message: i.message })) }, data: EvidenceMetadataValidationResult }`.
     - `GET /api/v1/evidence/validation?id=<uuid>` (`200`): `{ data: EvidenceMetadataValidationResult }`.
     - All Member 2 lowercase error codes (`unauthorized`, `duplicate_submission`, `persistence_failed`, etc.) are permanently retired.
2. **Locked Validation Module Filenames (Zero Collisions):**
   - Preserve [`lib/validation/evidence.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/validation/evidence.ts) for ingestion/list/UUID Zod schemas (`createEvidenceSchema`, `evidenceListQuerySchema`, `evidenceIdSchema`) — zero churn on existing Member 1 files.
   - Member 2 metadata validation lives exclusively in:
     - `types/validation.ts` (`EvidenceMetadataValidationResult`, keeping `types/evidence.ts:ValidationResult` untouched)
     - `lib/validation/evidence-metadata.ts`
     - `lib/validation/metadata-http.ts`
     - `lib/validation/metadata-supabase.ts`
     - `app/api/v1/evidence/validate/route.ts` and `app/api/v1/evidence/validation/route.ts`
   - All workspace files use extensionless `@/*` imports compatible with [`tsconfig.json`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/tsconfig.json) (`"moduleResolution": "bundler"`). Zero `.ts` extensions in imports.
3. **Locked Test Runner & Dependencies:**
   - Root [`package.json`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/package.json) (`zod`, `@supabase/supabase-js`, `vitest`, `next`, `react`, `typescript`) is authoritative; Member 4 `ccd1fc6:package.json` overwrites are prohibited.
   - All tests (`Member 1`, `Member 2`, `Member 4`) run under `npm test` (`vitest run`) matching [`vitest.config.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/vitest.config.ts).
4. **Locked `server-only` Package Timing:**
   - Deferred to Wave 6 (`AVRL-F23`) post-Vitest unification so coordinated `resolve.conditions: ["react-server"]` can land in `vitest.config.ts` alongside `import "server-only";`; meanwhile `assertServerOnlyExecution`, `export const runtime = "nodejs";`, and automated `.next/static` secret scans remain mandatory CI/AVRL gates.

### 2. Exact API Behavior
- Consistent `{ data, idempotentReplay? }` on success, `{ error: { code, message, issues? } }` on failures, and `422` `{ error, data }` on validation review across `/api/evidence*`, `/api/v1/evidence/validat*`, `/api/proofs*`, and `/api/disclosures*`.
- Frontend `parseEvidenceApiError` (`ccd1fc6:components/api/evidence-contracts.ts`) recognizes every code in `ApiErrorCode` and suppresses `demoEvents` fallback in live mode (`AVRL-F17`).

### 3. Exact Schema Implications & 4–6. Error/Idempotency/Auth Behavior
- None beyond `AD-01`–`AD-06`; unifies error mapping across `http.ts`, `handlers.ts`, and UI clients.

### 7. Test Requirements
- Combined branch `npm run typecheck` (`0` errors), `npm test` (`vitest run`, `0` failed/skipped), `npm run build` (`0` errors), and `.next/static` `0` secret hits.
- Contract tests verifying `parseEvidenceApiError` across every `ApiErrorCode` (`400`, `401`, `403`, `404`, `405`, `409`, `413`, `415`, `422`, `503`).

### 8. Affected Files
- New `types/api-error.ts`; updated `types/evidence-api.ts`, `types/proof.ts`, `types/validation.ts`
- `lib/validation/*`, `lib/proof/handlers.ts`, `lib/evidence/handlers.ts`
- `ccd1fc6:components/api/evidence-contracts.ts`, `ccd1fc6:components/api/evidence-client.ts`, `ccd1fc6:package.json`, `11fd7b9:tests/*`, `ccd1fc6:tests/*`

### 9. Migration Dependencies
- None (code/contract alignment unblocks combined build and Wave 3/Wave 5 integration).
