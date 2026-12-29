# Member 2 -> Member 3 Persistence Handoff

**Author:** Member 2 (Evidence Validation Engineer)  
**Target Reviewer:** Member 3 (Database, Supabase & Infrastructure Owner)  
**Branch Context:** `feature/evidence-validation` (inspected against `feature/database-schema@5699131` and `feature/crypto-integration@7cc3fc3`)  
**Status:** Handoff specification for Member 3 review. **No migration in `supabase/migrations/` was created or modified; [docs/evidence_validation_results.migration.sql](evidence_validation_results.migration.sql) remains an unapplied draft.**

---

## 1. Persistence Scope & Non-Storage Guarantees

The validation subsystem (`POST /api/v1/evidence/validate`, `GET /api/v1/evidence/validation`) persists **validation metadata and structured failure issues only**.

- **Persisted:** Actor UUID, event reference identifiers, schema/validator versions, validation status, structured issues array, idempotency UUID, and DB validation timestamp.
- **Explicitly NOT persisted in `evidence_validation_results`:** Raw `submission` JSON bodies, raw uploaded file bytes, temporary file paths, client Bearer JWTs, or `user_metadata` claims.

---

## 2. Field-Level Persistence Matrix

> **Status Legend (per Member 3 handoff specification):** `Current` (exists in live DB or active code/draft), `Proposed` (recommended by Member 2 or Member 3), `Agreed` (shared in applied migration/types across branches), `Blocked` (conflicting branch contracts awaiting joint resolution).

### 2.1 `public.evidence_events` (Referenced Evidence Entity & Alignment Points)

Live table deployed by Member 1 (`supabase/migrations/20261227181308_create_evidence_events.sql` on `feature/crypto-integration@7cc3fc3`); ownership additions proposed by Member 3 (`docs/database-schema-review.md`, `docs/infrastructure-takeover-audit.md`).

| Field name | Data type | Nullable | Constraints | Relationship | Source | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `PRIMARY KEY DEFAULT gen_random_uuid()` | Referenced by `evidence_proof_items(evidence_id)` and proposed `evidence_validation_results(resolved_evidence_id)` | Member 1 migration / `EvidenceEvent.id` | `Blocked` *(UUID vs Member 2 non-empty text `event.id`)* |
| `persona` | `text` | No | `CHECK (persona IN ('genuine', 'padded', 'scripted'))` | None | `EvidenceEvent.persona` | `Agreed` |
| `event_type` | `text` | No | `CHECK (event_type IN ('task_completed', 'workflow_built', 'bug_resolved', 'artifact_produced'))` | None | `EvidenceEvent.eventType` | `Agreed` |
| `title` | `text` | No | `CHECK (char_length(title) BETWEEN 1 AND 200)` | None | `EvidenceEvent.title` | `Blocked` *(Member 2 validator has no 200-char cap)* |
| `description` | `text` | No | `CHECK (char_length(description) BETWEEN 1 AND 4000)` | None | `EvidenceEvent.description` | `Blocked` *(Member 2 validator has no 4000-char cap)* |
| `timestamp` | `timestamptz` | No | Client occurrence timestamp; Member 1 requires ISO-8601 offset `<= ms` | None | `EvidenceEvent.timestamp` | `Blocked` *(Member 2 currently uses permissive `Date.parse`)* |
| `duration_minutes` | `integer` | No | `CHECK (duration_minutes > 0)` (`int4` range `1..2147483647`) | None | `EvidenceEvent.durationMinutes` | `Blocked` *(Member 2 currently permits `0` and `> 2147483647`)* |
| `source` | `text` | No | `CHECK (source IN ('synthetic', 'rings'))` | None | `EvidenceEvent.source` | `Agreed` |
| `evidence_reference` | `text` | No | `CHECK (char_length(evidence_reference) BETWEEN 1 AND 2048)` | None *(descriptive text, not a Storage FK)* | `EvidenceEvent.evidenceReference` | `Blocked` *(Member 2 validator has no 2048-char cap or storage check)* |
| `candidate_id` | `uuid` | Yes *(legacy)* / No *(new rows)* | Parity with `actor_id` for self-submissions; legacy `NULL` rows fail closed | `auth.users(id) ON DELETE RESTRICT` | Member 3 P0 ownership proposal / Auth `sub` | `Blocked` *(missing in live Supabase)* |
| `actor_id` | `uuid` | Yes *(legacy)* / No *(new rows)* | `actor_id = candidate_id` for self-submissions | `auth.users(id) ON DELETE RESTRICT` | Member 3 P0 ownership proposal / Auth `sub` | `Blocked` *(missing in live Supabase)* |
| `inserted_at` | `timestamptz` | No | `DEFAULT now()` (authoritative DB insertion time) | None | PostgreSQL server clock | `Proposed` *(Member 3 P0)* |

---

### 2.2 `public.evidence_validation_results` (Validation Attempt Persistence)

Draft DDL exists in [docs/evidence_validation_results.migration.sql](evidence_validation_results.migration.sql); read/write queries exist in [lib/validation/supabase.ts](../lib/validation/supabase.ts) (`SupabaseValidationRepository`).

| Field name | Data type | Nullable | Constraints | Relationship | Source | Status |
| --- | --- | --- | --- | --- | --- | --- |
| `id` | `uuid` | No | `PRIMARY KEY DEFAULT gen_random_uuid()` | None *(unique validation attempt identifier)* | DB generated -> `EvidenceValidationResult.id` | `Proposed` |
| `actor_id` | `uuid` | No | `NOT NULL`; server-derived from authenticated principal `sub` (never body `candidateId`) | `auth.users(id) ON DELETE RESTRICT` | `lib/validation/http.ts` (`principal.id`) -> `EvidenceValidationResult.actorId` | `Proposed` |
| `candidate_id` | `uuid` | No *(if adopted)* | `CHECK (candidate_id = actor_id)` while delegation is unsupported | `auth.users(id) ON DELETE RESTRICT` | `EvidenceSubmission.candidateId` (verified equal to `principal.id`) | `Blocked` *(absent in draft SQL; confirm parity with `evidence_events`)* |
| `event_id` *(current draft/code)* / `submitted_event_id` *(reconciled proposal)* | `text` | Yes | In current `supabase.ts`: raw `event.id` if `typeof === "string"`, else `NULL`. Recommended: trim/normalize whitespace-only to `NULL`; optional `char_length(...) BETWEEN 1 AND 128` or unbounded text for malformed attempts | None *(raw client-submitted event identifier)* | `EvidenceSubmission.event.id` -> `EvidenceValidationResult.eventId` | `Blocked` *(Member 3 §5/§9.6 requests split from UUID FK)* |
| `resolved_evidence_id` *(reconciled proposal)* | `uuid` | Yes | `NULL` when event is invalid, unlinked, or precedes `POST /api/evidence`; populated only for resolved persisted events | `public.evidence_events(id) ON DELETE RESTRICT` | Resolved `public.evidence_events.id` | `Blocked` *(depends on workflow order & UUID alignment)* |
| `evidence_reference` | `text` | Yes | Current draft: unconstrained nullable `text`. Recommended: normalize empty string to `NULL`; `CHECK (evidence_reference IS NULL OR char_length(evidence_reference) BETWEEN 1 AND 2048)` if aligned | None *(descriptive/external text, not a file FK)* | `EvidenceSubmission.event.evidenceReference` -> `EvidenceValidationResult.evidenceReference` | `Proposed` |
| `evidence_file_id` *(future storage link)* | `uuid` | Yes | Populate only if Member 3 enables Storage-backed `evidence_files` persistence | `public.evidence_files(id) ON DELETE RESTRICT` *(future table)* | Storage upload service (not yet built) | `Blocked` *(Storage scope deferred)* |
| `schema_version` | `integer` | No | `CHECK (schema_version > 0)` (currently always validator supported `1`) | None | `EVIDENCE_SCHEMA_VERSION` -> `EvidenceValidationResult.schemaVersion` | `Proposed` |
| `submitted_schema_version` *(optional audit column)* | `integer` | Yes | Records raw numeric `submission.schemaVersion` when different from supported `1` | None | `EvidenceSubmission.schemaVersion` | `Proposed` |
| `validator_version` | `text` | No | `CHECK (length(validator_version) BETWEEN 1 AND 100)` (currently `'evidence-metadata-v2'`) | None | `VALIDATOR_VERSION` -> `EvidenceValidationResult.validatorVersion` | `Proposed` |
| `status` | `text` | No | `CHECK (status IN ('validated', 'needs_review'))` *(subset of `EvidenceStatus`; `'suspicious'` is not emitted)* | None | `validateEvidenceSubmission()` -> `EvidenceValidationResult.status` | `Blocked` *(Member 3 §5 review of status vocabulary)* |
| `valid` *(optional stored boolean)* | `boolean` | No *(if stored)* | Currently omitted from draft SQL and derived on read as `row.status === "validated"`. If stored: `CHECK (valid = (status = 'validated'))` | None | `EvidenceValidationResult.valid` | `Proposed` |
| `failure_reasons` *(current draft/code)* / `issues` *(reconciled option)* | `jsonb` | No | `NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(failure_reasons) = 'array')`; elements conform to `{ field: string, code: ValidationIssueCode, message: string }` | None | `EvidenceValidationResult.issues` -> `SupabaseValidationRepository` | `Blocked` *(column name `failure_reasons` vs `issues` pending Member 3 + Member 2)* |
| `idempotency_key` | `uuid` | No | `NOT NULL`; paired with `actor_id` in unique constraint | None | HTTP `Idempotency-Key` header (`lib/validation/http.ts`) | `Proposed` |
| `request_digest` *(optional replay enhancement)* | `text` | Yes *(if optional)* | `CHECK (request_digest ~ '^[0-9a-f]{64}$')` if Member 1-style `200` idempotent replay is later adopted | None | Canonical SHA-256 of submission + file digest (if adopted) | `Proposed` |
| `created_at` | `timestamptz` | No | `NOT NULL DEFAULT now()` (DB-authoritative validation timestamp; overrides service-layer `now.toISOString()`) | None | Database clock -> `EvidenceValidationResult.createdAt` | `Proposed` |

---

## 3. Detailed Contract Semantics for Member 3 Review

### 3.1 Validation Status & `valid` Derivation
- Validation emits two statuses only:
  - `'validated'`: all metadata and optional uploaded-file syntax/signature checks passed (`issues.length === 0`, `valid === true`). **Does NOT imply cryptographic verification, Sentinel safety, or factual truth.**
  - `'needs_review'`: one or more structured validation issues occurred (`issues.length > 0`, `valid === false`).
- `'suspicious'` from shared `EvidenceStatus` (`types/evidence.ts`) is reserved for downstream Sentinel/review analysis and is **never** written by `SupabaseValidationRepository`. Note: `SupabaseValidationRepository.findForUser()` explicitly rejects any row whose `status` is not `'validated'` or `'needs_review'`.
- Recommended integrity constraint (once agreed):
  ```sql
  check (
    (status = 'validated' and jsonb_array_length(failure_reasons) = 0)
    or (status = 'needs_review' and jsonb_array_length(failure_reasons) > 0)
  )
  ```

### 3.2 Structured Issue & Failure Reason Storage
- `EvidenceValidationResult.issues` is an ordered array of `{ field, code, message }`:
  - `field`: dotted path (e.g. `"candidateId"`, `"schemaVersion"`, `"event.durationMinutes"`, `"file.fileName"`, `"file"`).
  - `code`: one of the 13 `ValidationIssueCode` enum literals in [types/validation.ts](../types/validation.ts).
  - `message`: deterministic human-readable description.
- **Discrepancy requiring Member 3/2 alignment:** [lib/validation/supabase.ts](../lib/validation/supabase.ts) and [docs/evidence_validation_results.migration.sql](evidence_validation_results.migration.sql) use column name `failure_reasons` (`jsonb` array), whereas TypeScript `EvidenceValidationResult` uses property name `issues` (`ValidationIssue[]`). Keep `failure_reasons` (updating DB only) or rename DB + `SupabaseValidationRepository` together to `issues` in one coordinated migration.

### 3.3 Creation vs. Validation Timestamps
- **Three distinct timestamps must not be conflated:**
  1. `evidence_events.timestamp` (`timestamptz`): Client-reported occurrence time of the work event.
  2. `evidence_events.inserted_at` (`timestamptz DEFAULT now()`): Database-generated time when the event record was created (Member 3 P0 addition).
  3. `evidence_validation_results.created_at` (`timestamptz DEFAULT now()`): Database-generated time when the validation attempt was persisted. (`validateEvidenceSubmission()` assigns `now.toISOString()` locally, and `SupabaseValidationRepository.saveForUser()` overwrites `createdAt` with the DB-returned `created_at`.)

### 3.4 Foreign Keys & Deletion Behavior
- `actor_id` -> `auth.users(id) ON DELETE RESTRICT` (preserves validation audit trail if user accounts exist).
- Optional `candidate_id` (if added alongside `actor_id`) -> `auth.users(id) ON DELETE RESTRICT`.
- Proposed nullable `resolved_evidence_id` -> `public.evidence_events(id) ON DELETE RESTRICT` (prevents deleting an evidence event that has persisted validation history; keeps unlinked/incomplete `422` validation attempts insertable with `NULL`).
- Future `evidence_file_id` (if Storage uploads are enabled) -> `public.evidence_files(id) ON DELETE RESTRICT` (`docs/database-schema-review.md` §4, §9.3).

### 3.5 Uniqueness & Integrity Constraints
- `CONSTRAINT evidence_validation_actor_idempotency_unique UNIQUE (actor_id, idempotency_key)`: Atomic database guard against concurrent duplicate submissions (PostgREST surfaces SQLSTATE `23505` as HTTP `409`, mapped by `SupabaseValidationRepository` to `DuplicateValidationSubmissionError` -> HTTP `409 duplicate_submission`).
- `CHECK (schema_version > 0)`
- `CHECK (length(validator_version) BETWEEN 1 AND 100)`
- `CHECK (status IN ('validated', 'needs_review'))`
- `CHECK (jsonb_typeof(failure_reasons) = 'array')`
- Recommended additions on approval:
  - Status/issues cardinality parity check (§3.1 above).
  - Non-empty string checks (if non-null) on `submitted_event_id` and `evidence_reference` (`char_length(btrim(...)) > 0`).

### 3.6 Expected Indexes (with Justification)
| Index name | Definition | Justification | Status |
| --- | --- | --- | --- |
| Primary key | `PRIMARY KEY (id)` | Point lookup for `GET /api/v1/evidence/validation?id=<uuid>` | `Proposed` |
| Idempotency uniqueness | `UNIQUE (actor_id, idempotency_key)` | Atomic duplicate guard on `POST /api/v1/evidence/validate` | `Proposed` |
| Owner history | `(actor_id, created_at DESC)` | Candidate history queries ordered newest-first | `Proposed` |
| Reference lookup (partial) | `(evidence_reference) WHERE evidence_reference IS NOT NULL` | Correlating validation records by `evidence_reference` while skipping null rows | `Proposed` |
| Review queue | `(status, created_at DESC)` | Reviewer/triage filtering by `'needs_review'` / `'validated'` | `Proposed` |
| Resolved event lookup (partial) | `(resolved_evidence_id) WHERE resolved_evidence_id IS NOT NULL` | Fast lookup if `POST /api/proofs` or `GET /api/evidence` joins latest validation state per event | `Proposed` |

### 3.7 Security, RLS & Grants Alignment (`docs/infrastructure-takeover-audit.md`)
- Member 3's takeover audit discovered that `pg_default_acl` in schema `public` automatically grants `ALL` to `anon` and `authenticated` unless revoked.
- **Required migration hardening:**
  - `ALTER TABLE public.evidence_validation_results ENABLE ROW LEVEL SECURITY;`
  - `REVOKE ALL ON public.evidence_validation_results FROM PUBLIC, anon, authenticated;`
  - `GRANT SELECT ON public.evidence_validation_results TO authenticated;`
  - `GRANT SELECT, INSERT ON public.evidence_validation_results TO service_role;` (not `ALL` — enforce append-only; optionally add `BEFORE UPDATE OR DELETE` trigger raising `42501` matching `proof_audit_events`).
  - `CREATE POLICY evidence_validation_select_own ON public.evidence_validation_results FOR SELECT TO authenticated USING (actor_id = (select auth.uid()));`
- **Important live gap:** `public.evidence_events` currently has RLS disabled and no `candidate_id`/`actor_id`. Apply Member 3 P0 hardening before any live `POST /api/v1/evidence/validate` -> `evidence_events` linkage is activated.

---

## 4. Open Persistence Questions Reserved for Member 3

1. **Workflow order & FK linkage:** Does validation precede `POST /api/evidence` (so `resolved_evidence_id` starts `NULL` or is unused) or follow `POST /api/evidence` (passing `evidence_events.id` as `event.id`)?
2. **Column naming:** Confirm whether DB retains `failure_reasons` + `event_id` (matching existing `SupabaseValidationRepository`), or shifts to `issues` + `submitted_event_id` + nullable `resolved_evidence_id` (updating `SupabaseValidationRepository` in lockstep).
3. **`candidate_id` column:** Confirm whether `evidence_validation_results` adds `candidate_id uuid` alongside `actor_id uuid` or keeps `actor_id` only while delegation is unsupported.
4. **Input constraint alignment:** Confirm alignment of `duration_minutes > 0`, `event.id` UUID, `title <= 200`, `description <= 4000`, `evidence_reference <= 2048` before tightening `lib/validation/evidence.ts`.
5. **File persistence:** Confirm whether MVP remains metadata-only (with in-memory upload validation) or requires `evidence_files` + Storage bucket + `evidence_file_id` FK.
6. **Immutability & retention:** Confirm whether `evidence_validation_results` should add a `BEFORE UPDATE OR DELETE` immutability trigger and what retention period governs `needs_review` / failed attempts.
