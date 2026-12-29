# WorkFlow-Atlas — Provisional Architecture Decisions (`AD-01` – `AD-07`)

**Status:** **`PROVISIONALLY APPROVED`** by Project Lead (`2026-12-29`)  
**Authority:** Member 1 (Technical Lead, Integration Lead & Cryptographic Workstream Owner)  
**Scope:** Reconciles [`docs/member-1-infrastructure-decision-register.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-infrastructure-decision-register.md), [`docs/member-2-audit-reconciliation.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-2-audit-reconciliation.md), [`docs/security-integration-gate.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/security-integration-gate.md), [`docs/infrastructure-takeover-audit.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/infrastructure-takeover-audit.md), `5699131:docs/database-schema-review.md`, and the frozen Layer 1 cryptographic baseline (`85c19c4`).  
**Governance Guardrails:**
- This document records architecture decisions only; **no application source code, SQL migration, or frozen Layer 1 contract has been edited**.
- **Member 2 remains implementation-paused** and the **branch merge prohibition remains in force** until the unresolved technical details listed below and Member 3's read-only live database verification are resolved.
- Live database state remains **`NOT VERIFIED`** in this session (no live SQL queries were executed).

---

## Decision Matrix Overview

| ID | Provisional Decision | Linked Register Findings | Unresolved Details Remaining Before Final Sign-Off |
| --- | --- | --- | --- |
| **`AD-01`** | Validation before ingestion, with immutable event ID and payload digest binding | `M1-REG-04`, `M1-REG-17`, `M1-REG-20` | UUID minting ownership (`POST /api/evidence` vs pre-ingest validate), `NULL`-to-UUID FK transition under append-only immutability, canonical `payload_digest` scope, revalidation policy |
| **`AD-02`** | Canonical validation schema using `submitted_event_id`, nullable `resolved_evidence_id`, `candidate_id`, and structured `issues` | `M1-REG-04`, `M1-REG-09`, `M1-REG-18`, `M1-REG-21` | `payload_digest` nullability on uncanonicalizable `422`s, 1-vs-many validated attempts per event, `submitted_event_id` length/retention rules |
| **`AD-03`** | Identical `Idempotency-Key` retries replay the original result; conflicting reuse returns HTTP `409` | `M1-REG-08`, `M1-REG-18`, `M1-REG-19`, `M1-REG-20` | Replay HTTP status for persisted `422` rows (`200` vs `422`), exact `request_digest` inputs (`file.bytes` hash / `validatorVersion`), concurrency lock pattern for validation |
| **`AD-04`** | Explicit server-controlled role claims only; unknown or missing roles fail closed | `M1-REG-10`, `M1-REG-11` | `AuthResult` `403` vs `"unassigned"` representation in `types/auth.ts`, formal retirement of `app_metadata.roles[]`, `"reviewer"` route scope |
| **`AD-05`** | Cross-candidate inaccessible resources return HTTP `404` | `M1-REG-03`, `M1-REG-12`, `M1-REG-14` | Updating `lib/proof/orchestrator.ts` & `docs/crypto-integration-contract.md` (`403` -> `404`), `POST /api/proofs` foreign `evidenceIds` code (`404` vs `403`), internal audit denial codes |
| **`AD-06`** | MVP remains metadata-only; defer Storage, CDC, and external KMS | `M1-REG-02`, `M1-REG-13`, `M1-REG-15`, `M1-REG-16`, `M1-REG-22` | Authorized live confirmation of `0` rows / `0` replication slots / `0` buckets, UI/doc heuristic disclaimer wording, `GET /api/crypto/keys/[keyId]` rate-limit timing |
| **`AD-07`** | Standardize module conventions, `Vitest`, and one API error envelope | `M1-REG-13`, `M1-REG-21` | `{ data }` wrapper vs unwrapped `201`/`422` on validation route, exact validation filename (`evidence.ts` vs `evidence-creation.ts`), `server-only` package enablement timing |

---

## `AD-01` — Validation Before Ingestion with Immutable Event ID and Payload Digest Binding

### Provisionally Approved Decision
1. Evidence validation executes **before** row creation in `public.evidence_events`.
2. Every accepted (`status = 'validated'`) event carries an immutable UUID identifier and a deterministic SHA-256 `payload_digest` computed over the normalized canonical 9-field evidence payload (`NormalizedEvidencePayloadV1` via frozen [`lib/crypto/canonicalize.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/canonicalize.ts) and [`lib/crypto/hash.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/hash.ts)).
3. Ingestion (`POST /api/evidence`) and proof generation (`POST /api/proofs`) must fail closed if the event lacks a passing validation state matching the persisted payload digest and authenticated `candidate_id`.
4. Metadata validation status (`"validated"`) continues to signify schema/metadata completeness only; `ProofVerificationReport.issuerTrust` remains `"not_assessed"`.

### Unresolved Technical Details (Require Lock Before Coding / SQL Migration)
1. **Event UUID Minting & `CreateEvidenceRequest` Alignment:** Currently, [`types/evidence-api.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/evidence-api.ts#L3) defines `CreateEvidenceRequest = Omit<EvidenceEvent, "id">` (DB `gen_random_uuid()`), whereas `11fd7b9:types/validation.ts:15` receives `event: EvidenceEvent` (with client-supplied `event.id`). Project Lead / Member 1 / Member 2 must lock whether:
   - *(Option 1A — Unified validate-and-ingest or pre-ingest UUID)* `POST /api/v1/evidence/validate` validates a candidate-supplied UUID `event.id` (or server-mints it) and `POST /api/evidence` inserts with that exact immutable UUID, **or**
   - *(Option 1B — Validation embedded directly inside `POST /api/evidence` ingestion transaction)* `POST /api/evidence` assigns the UUID, runs validation before `INSERT INTO public.evidence_events`, and persists both rows in one PostgreSQL transaction while `POST /api/v1/evidence/validate` remains a pre-flight validation endpoint.
2. **Foreign-Key Timing vs Append-Only Immutability:** Under `AD-02`, `resolved_evidence_id` is a nullable FK referencing `public.evidence_events(id)`. Because `public.evidence_events` does not contain the row yet during standalone pre-ingestion validation, a strict `BEFORE UPDATE OR DELETE` immutability trigger on `evidence_validation_results` would block updating `resolved_evidence_id` from `NULL` to `evidence_events.id` at ingestion time unless solved by:
   - atomic creation inside an ingestion RPC, **or**
   - an explicit `evidence_events.validation_id uuid REFERENCES public.evidence_validation_results(id)` reverse link (keeping `evidence_validation_results` strictly immutable), **or**
   - a tightly constrained trigger exception allowing `OLD.resolved_evidence_id IS NULL -> NEW.resolved_evidence_id = <owned_event_id>` once with all other columns immutable.
3. **Canonical `payload_digest` Input Shape:** Confirm whether `payload_digest` hashes `{ evidenceSchemaVersion: 1, events: [NormalizedEvidencePayloadV1] }` (matching Layer 1 `computeEvidenceDigest` directly) or single-event `NormalizedEvidencePayloadV1`, and confirm timestamp representation (`new Date(ts).toISOString()` UTC normalized vs original offset ISO-8601).
4. **Revalidation Policy:** Decide whether `POST /api/v1/evidence/validate` may re-run on an already-ingested `event.id` (creating a new `validator_version` row) or rejects duplicate validation of an already-ingested UUID.

---

## `AD-02` — Canonical Validation Persistence Schema (`submitted_event_id`, Nullable `resolved_evidence_id`, `candidate_id`, Structured `issues`)

### Provisionally Approved Decision
1. `public.evidence_validation_results` adopts the reconciled schema columns:
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT`
   - `actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT` (with `CHECK (candidate_id = actor_id)` while delegation is unsupported)
   - `submitted_event_id text` (trimmed non-empty client-submitted identifier, or `NULL` when missing/whitespace; never `"unknown"`)
   - `resolved_evidence_id uuid REFERENCES public.evidence_events(id) ON DELETE RESTRICT` (`NULL` until ingested/resolved)
   - `evidence_reference text` (trimmed `1..2048` or `NULL`)
   - `schema_version integer NOT NULL CHECK (schema_version = 1)`
   - `validator_version text NOT NULL CHECK (char_length(validator_version) BETWEEN 1 AND 100)`
   - `status text NOT NULL CHECK (status IN ('validated', 'needs_review'))`
   - `issues jsonb NOT NULL DEFAULT '[]'::jsonb` (replaces `failure_reasons`)
   - `payload_digest text` (64-hex lowercase SHA-256)
   - `request_digest text NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$')`
   - `idempotency_key uuid NOT NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
2. Enforce status/issue cardinality: `CHECK ((status = 'validated' AND jsonb_array_length(issues) = 0) OR (status = 'needs_review' AND jsonb_array_length(issues) > 0))`.
3. Enforce append-only security: `REVOKE ALL ON public.evidence_validation_results FROM PUBLIC, anon, authenticated;`, `GRANT SELECT ON ... TO authenticated;`, `GRANT SELECT, INSERT ON ... TO service_role;` (or RPC), RLS `SELECT` policy (`candidate_id = (select auth.uid()) AND actor_id = (select auth.uid())`), and a `BEFORE UPDATE OR DELETE` immutability trigger raising SQLSTATE `42501` (subject to the `AD-01` linking choice).
4. Keep `EvidenceMetadataValidationResult` (`types/validation.ts`) distinct from Sentinel `ValidationResult` (`types/evidence.ts:28-33`).

### Unresolved Technical Details (Require Lock Before Coding / SQL Migration)
1. **`payload_digest` on Malformed `422` Submissions:** When a submission fails canonicalization (e.g., invalid UTF-16 unpaired surrogates, missing fields, non-object `event`), `NormalizedEvidencePayloadV1` cannot be constructed. Confirm `payload_digest` is `NULL` on `needs_review` rows (`CHECK (status <> 'validated' OR payload_digest ~ '^[0-9a-f]{64}$')`).
2. **Cardinality of Validated Rows per Event:** Decide whether `resolved_evidence_id` has a partial unique index `WHERE status = 'validated'` (`1` validated row per ingested event) or permits multiple historical rows across validator upgrades.
3. **`submitted_event_id` Bounds & Retention:** Lock a max byte/character bound on `submitted_event_id` (e.g., `CHECK (submitted_event_id IS NULL OR char_length(btrim(submitted_event_id)) BETWEEN 1 AND 256)`) and confirm retention period for orphaned `needs_review` rows (`resolved_evidence_id IS NULL`).
4. **JSONB Element Validation in SQL vs TS:** Decide whether PostgreSQL checks `jsonb_typeof(issues) = 'array'` plus element-shape validation in TypeScript (`SupabaseValidationRepository.findForUser`) or adds a PostgreSQL domain/check function over `issues` elements.

---

## `AD-03` — Idempotent Retry Replay and HTTP `409` Conflict on Key Reuse

### Provisionally Approved Decision
1. `POST /api/v1/evidence/validate` replaces its unconditional `409 duplicate_submission` on repeated `Idempotency-Key` with digest-verified replay matching `POST /api/proofs`:
   - Enforce `UNIQUE (actor_id, idempotency_key)` (or `(candidate_id, idempotency_key)`).
   - Identical `(actor_id, idempotency_key)` + matching `request_digest` (constant-time SHA-256 comparison) replays the original stored `EvidenceMetadataValidationResult` without inserting a duplicate row.
   - Identical `(actor_id, idempotency_key)` + differing `request_digest` returns HTTP `409` (`CONFLICT`).
2. `create_evidence_proof_atomic` ([`20261229000000_atomic_proof_persistence.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql#L346-L367)) must record/track secondary `idempotency_key` aliases when `p_reuse_active_by_digest = true` so subsequent different payloads using that second key still trigger `23505` / `409` (`M1-REG-08`).

### Unresolved Technical Details (Require Lock Before Coding / SQL Migration)
1. **HTTP Status on Replayed `422 needs_review` Validation:** Original validation returns `201` on `valid: true` and `422` on `valid: false`. Confirm whether an idempotent retry of a previously `422` attempt returns HTTP `200` (indicating idempotent replay) or HTTP `422` (replaying the exact original status code).
2. **Exact `request_digest` Inputs for Validation:** Lock whether validation `request_digest` hashes `{ route: "POST /api/v1/evidence/validate", schemaVersion, candidateId, event, fileMetadata?, uploadedFileSha256? }` and whether `validatorVersion` changes across deployments invalidate replay or still compare raw request canonical digests.
3. **Concurrent `23505` Race Handling in Validation Repository:** Define whether `SupabaseValidationRepository` executes via a transactional PostgreSQL RPC with `pg_advisory_xact_lock` (mirroring `create_evidence_proof_atomic`) or performs `INSERT` + catch `23505` -> `SELECT` existing row -> constant-time `request_digest` compare.

---

## `AD-04` — Explicit Server-Controlled Role Claims Only (Fail Closed on Missing or Unknown Roles)

### Provisionally Approved Decision
1. Authentication trusts **exclusively** server-controlled `app_metadata.role` (`"candidate" | "employer" | "reviewer"`) on `/auth/v1/user` responses with `z.uuid()` enforced on `user.id`.
2. Remove the default-to-`"candidate"` fallback in [`lib/auth/authenticator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts#L13-L19).
3. Any missing, null, malformed, or unrecognized `app_metadata.role` (and any `user_metadata.role` spoofing) must fail closed with HTTP `403` (`FORBIDDEN`).

### Unresolved Technical Details (Require Lock Before Coding)
1. **`AuthResult` Type Extension vs Handler Check:** [`types/auth.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/auth.ts#L10-L20) currently types `AuthResult` failure as `status: 401 | 503`. Lock whether `AuthResult` adds `status: 403, code: "FORBIDDEN"` directly in `SupabaseBearerAuthenticator`, or represents an internal `"unassigned"` role denied by route guards (if audit logging of `PROOF_ACCESS_DENIED` needs `actorId`).
2. **Retirement of `app_metadata.roles[]`:** Confirm no Auth accounts or Supabase hooks rely on `app_metadata.roles` array (`11fd7b9:lib/validation/supabase.ts:29`) so Member 2 adopts the single shared `SupabaseBearerAuthenticator`.
3. **Reviewer Role Boundaries:** Define exact endpoints and RLS `SELECT` scope permitted to `app_metadata.role === "reviewer"` before implementing any reviewer route.

---

## `AD-05` — Non-Enumerating HTTP `404` for Cross-Candidate Inaccessible Resources

### Provisionally Approved Decision
1. Any resource-by-ID lookup or mutation targeting another candidate's resource, a legacy `candidate_id IS NULL` row, or an unshared/revoked/expired disclosure scope returns **HTTP `404` (`NOT_FOUND`)** to prevent cross-tenant UUID existence probing (`GET /api/evidence/[id]`, `GET /api/v1/evidence/validation?id=...`, `GET /api/proofs/[id]`, `POST /api/proofs/[id]/verify`, `GET/DELETE /api/disclosures/[id]`).
2. Explicit caller-side authorization errors that do not reveal foreign row existence (e.g., `employer` hitting a candidate-only route, `?candidateId=` or body `candidateId` differing from authenticated `actor.userId`, employer omitting `disclosureId`) continue returning **HTTP `403` (`FORBIDDEN`)**.

### Unresolved Technical Details (Require Lock Before Coding)
1. **Updating Existing Proof Endpoints & Tests (`lib/proof/orchestrator.ts`):** Currently `ProofOrchestrationService.authorizeProofRead` ([`lib/proof/orchestrator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L525-L632)) and [`docs/crypto-integration-contract.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/crypto-integration-contract.md#L30) return `403` for cross-candidate `getProof` and `verifyStoredProof` (vs `404` when absent). Confirm authorizing updates to `orchestrator.ts`, contract docs, and `tests/proof-*.test.ts` so cross-candidate/revoked-disclosure single-ID proof requests emit `404 NOT_FOUND` (including `employer` requests with a nonexistent or unowned `disclosureId`).
2. **`POST /api/proofs` with Foreign `evidenceIds`:** Confirm whether `POST /api/proofs` ([`lib/proof/orchestrator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L225-L253)) collapses `unauthorizedIds` and `missingIds` into `404 NOT_FOUND` so callers cannot distinguish "evidence UUID belongs to another candidate" from "evidence UUID does not exist."
3. **Internal Audit Granularity:** Confirm that `proof_audit_events` continues recording internal denial causes (`FORBIDDEN` / `DISCLOSURE_REVOKED` / `DISCLOSURE_EXPIRED` / `EVIDENCE_NOT_SHARED`) even when the HTTP boundary returns `404 NOT_FOUND`.

---

## `AD-06` — Metadata-Only MVP Scope (Defer Storage, CDC, and External KMS)

### Provisionally Approved Decision
1. MVP evidence persistence remains strictly metadata-only: `public.evidence_events.evidence_reference` (`1..2048` text) and `evidence_validation_results` validation metadata/diagnostics (`issues`, optional declared metadata alignment checks); uploaded file bytes in `POST /api/v1/evidence/validate` are inspected in bounded memory and discarded without persisting objects or computing file digests for v1 proofs.
2. Defer Supabase Storage buckets, `public.evidence_files`, `public.file_removal_jobs`, §7 deletion-gate workflows, logical-replication CDC snapshots / 7-day WAL spooling (`infrastructure-verification-plan.md` §§2–6), and external KMS/HSM adapters (`lib/crypto/signing-boundary.ts` closure + `crypto_signing_keys` remains active).

### Unresolved Technical Details (Require Lock / Verification Before Migration)
1. **Live Precondition for Skipping CDC (`M1-REG-02`, `M1-REG-15`):** Deferring CDC backfill depends strictly on Member 3 confirming via authorized read-only live queries that `public.evidence_events` currently holds `0` rows, `0` replication slots exist, and Next.js routes are the sole writers.
2. **Metadata-Only Disclaimer Copy:** Lock exact user-facing disclaimer text for Member 2 API responses/docs and Member 4 UI stating that uploaded bytes are neither stored nor malware-scanned nor cryptographically attested in v1 (`evidenceSchemaVersion = 1`).
3. **Future Upgrade Triggers:** Record explicit Phase 5 triggers for `evidenceSchemaVersion = 2` (binary Storage + byte SHA-256 attestation), KMS/HSM key custody, and `GET /api/crypto/keys/[keyId]` rate limiting.

---

## `AD-07` — Standardized Module Conventions, `Vitest`, and One API Error Envelope

### Provisionally Approved Decision
1. Standardize all workspace TypeScript modules on extensionless `@/*` path imports matching `tsconfig.json` (`"moduleResolution": "bundler"`).
2. Eliminate the `lib/validation/evidence.ts` file collision by separating evidence ingestion validation from Member 2's metadata validation module (`lib/validation/evidence-metadata.ts`).
3. Consolidate all tests onto `Vitest` (`vitest run`) under a single reconciled `package.json`, deprecating standalone `node --test` scripts for combined integration.
4. Adopt one unified uppercase error envelope `{ error: { code, message, issues? } }` derived from [`types/proof.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/proof.ts#L119-L138) across Member 1, Member 2, and Member 4.

### Unresolved Technical Details (Require Lock Before Coding)
1. **Validation Endpoint Payload Envelope (`201` / `200` / `422`):** Member 2 currently returns raw `EvidenceValidationResult` JSON directly on `201` and `422`, whereas Member 1 `/api/evidence*` and `/api/proofs*` wrap `{ data, idempotentReplay? }`. Lock whether:
   - `201` / `200` validation responses wrap `{ data: EvidenceMetadataValidationResult, idempotentReplay: boolean }`, **and**
   - `422` validation failure responses return `{ data: EvidenceMetadataValidationResult }` vs `{ error: { code: "VALIDATION_FAILED", message, issues }, data: EvidenceMetadataValidationResult }`.
2. **Unified `ApiErrorCode` Set:** Confirm adding `UNSUPPORTED_MEDIA_TYPE` (`415`), `METHOD_NOT_ALLOWED` (`405`), and (if used) `VALIDATION_FAILED` (`422`) to a shared `types/api-error.ts` / `ProofApiErrorCode` union, replacing Member 2's lowercase codes (`unauthorized`, `forbidden_role`, `duplicate_submission`, `persistence_failed`, etc.) and widening Member 4's `parseEvidenceApiError` (`ccd1fc6:components/api/evidence-contracts.ts:60`).
3. **Member 1 Validation Filename:** Decide whether Member 1 keeps `lib/validation/evidence.ts` (zero churn on existing ingestion/proof imports) while Member 2 uses `lib/validation/evidence-metadata.ts`, or renames both (`evidence-creation.ts` + `evidence-metadata.ts`).
4. **`server-only` Package Timing:** Once all branches run under `Vitest`, decide whether to configure `vitest.config.ts` `resolve.conditions` (`react-server`) and install `server-only` immediately per [`docs/server-only-evaluation.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/server-only-evaluation.md) or keep runtime `assertServerOnlyExecution` through MVP.
