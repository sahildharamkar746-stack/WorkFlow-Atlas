# Member 2 Evidence Validation Contract Freeze

**Role:** Evidence Validation Engineer (Member 2)  
**Branch:** `feature/evidence-validation`  
**Baseline Commit Inspected:** `f6b534bda7bc4684d66f931f766b46ea2bbd6159` (`Freeze evidence API contract alignment`)  
**Remote Tracking Ref (`origin/feature/evidence-validation`):** `47390eafe967882a2c0989f461ea519c723b3a10` (`Wire authenticated evidence validation API`)  
**Authority Scope:** Independent validation contract freeze within Member 2 scope. Cross-member decisions remain explicitly unresolved until approved by designated owners.

---

## Classification Legend

Every decision in this document uses **exactly one** of the following classifications:

- **`CURRENT IMPLEMENTATION`**: Behavior implemented and observed in `feature/evidence-validation` source files and tests.
- **`PROPOSED`**: Recommended behavior documented by Member 2 or another member that is not yet implemented or cross-member approved.
- **`EXPLICITLY AGREED`**: Behavior verified as shared and unchanged across branches by recorded agreement or shared baseline merge.
- **`BLOCKED`**: Decision that cannot be finalized independently because another member owns the schema/contract or conflicting branch implementations remain unresolved.

---

## 1. Baseline & Cross-Branch Sources Inspected

### 1.1 Local Checkout (`feature/evidence-validation`)

- Working tree was clean at inspection (`HEAD` = `f6b534b`, 5 local commits ahead of `origin/feature/evidence-validation` `47390ea`: `d6a0e50`, `a55f3eb`, `ff2783c`, `2b03611`, `f6b534b`).
- Inspected files: [types/evidence.ts](../types/evidence.ts), [types/validation.ts](../types/validation.ts), [lib/validation/evidence.ts](../lib/validation/evidence.ts), [lib/validation/http.ts](../lib/validation/http.ts), [lib/validation/supabase.ts](../lib/validation/supabase.ts), [app/api/v1/evidence/validate/route.ts](../app/api/v1/evidence/validate/route.ts), [app/api/v1/evidence/validation/route.ts](../app/api/v1/evidence/validation/route.ts), [docs/evidence-contract-alignment.md](evidence-contract-alignment.md), [docs/evidence-validation.md](evidence-validation.md), [docs/evidence_validation_results.migration.sql](evidence_validation_results.migration.sql), [tests/evidence-validation.test.ts](../tests/evidence-validation.test.ts), [tests/route-integration.test.ts](../tests/route-integration.test.ts), [.env.example](../.env.example), [.gitignore](../.gitignore), [README.md](../README.md).
- Baseline test run (`node --experimental-strip-types --test tests/*.test.ts` on Node `v26.15.1`): **16 passed, 0 failed**. Note: no `package.json`, `tsconfig.json`, or `tsc` installation exists on `feature/evidence-validation`.

### 1.2 Referenced & Remote Cross-Member Documents (Read-Only Inspection)

| Document / Interface | Location / Branch | Availability & Revision | Key Relevance |
| --- | --- | --- | --- |
| `docs/member-integration-handoff.md` | `origin/feature/crypto-integration` | **Available** (`394fe76`, tree `7cc3fc3`) | Authoritative Member 1 API, ProofArtifact, signing boundary, security gaps, and Member 2 dependencies. |
| `docs/infrastructure-takeover-audit.md` | `origin/feature/crypto-integration` | **Available** (`7cc3fc3`) | Read-only live Supabase audit (`avpyrhawufdxgzbnqfhd`) and compatibility conflicts with Member 2 (`durationMinutes`, `event.id`, `evidence_validation_results`). |
| `docs/database-schema-review.md` | `origin/feature/database-schema` | **Available** (`5699131`) | Member 3 database decision register; §5 and §9.6 list open validation persistence decisions reserved for Member 2. |
| `docs/member-3-resumption-handoff.md` | N/A | **Unavailable** | Confirmed absent from local workspace and all remote GitHub branches (`main`, `feature/*`, `integration/*`). Contents not invented. |
| `docs/member-3-infrastructure-reconciliation.md` | N/A | **Unavailable** | Confirmed absent from local workspace and all remote GitHub branches. Contents not invented. |
| Member 1 crypto/evidence interfaces | `origin/feature/crypto-integration` | **Available** (`7cc3fc3`) | `lib/contracts/evidence-reconciliation.ts`, `lib/validation/evidence.ts`, `lib/crypto/verify.ts`, `lib/crypto/canonicalize.ts`, `lib/crypto/hash.ts`, `types/crypto.ts`, `types/proof.ts`, `types/evidence-api.ts`, `supabase/migrations/20261227181308_create_evidence_events.sql`, `docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql`. |
| Member 4 frontend handoff | `origin/integration/frontend-reconciliation` | **Available** (`ccd1fc6`, PR #1) | `docs/frontend-api-integration.md`, `components/api/evidence-contracts.ts`; notes unaligned validation contract and synthetic fallback state. |

### 1.3 Explicitly Agreed Decisions and Evidence of Approval

| Item | Classification | Evidence of Approval | Scope Boundary |
| --- | --- | --- | --- |
| Shared domain interfaces in `types/evidence.ts` (`Persona`, `EvidenceStatus`, `EvidenceEvent`, `ValidationResult`, `SentinelResult`, `ProofRecord`) | `EXPLICITLY AGREED` | Committed to `main` (`6cf3a0acc28c0fe8f946f3ca3361e9dba5538098`, `Add evidence types`) and preserved identically across `feature/evidence-validation`, `feature/crypto-integration`, `feature/database-schema`, and `integration/frontend-reconciliation`. | Covers TypeScript property names and enum union literals only; does **not** establish runtime field constraints (UUID syntax, duration min/max, text bounds, timestamp precision). |
| Cross-member validation/API/DB reconciliation contracts | `BLOCKED` | **No cross-member sign-offs exist.** `docs/database-schema-review.md` states *"No approval to implement migrations has been recorded"*; `docs/frontend-api-integration.md` states *"No direct confirmation from Members 1, 2, or 3 is recorded here"*; `docs/member-integration-handoff.md` and `docs/infrastructure-takeover-audit.md` record all Member 2 alignment items as open dependencies. | Member 2 does not treat any proposal in `docs/evidence-contract-alignment.md` as approved until Member 1, Member 3, and Member 4 record agreement. |

---

## 2. Ten Validation Contract Areas

### Area 1 — Evidence ID Type and Format

- **Classification:** `BLOCKED`
- **Current behavior:**
  - `validateEvidenceSubmission()` (`lib/validation/evidence.ts`) validates `event.id` via `nonEmpty(event.id)` (`typeof value === "string" && value.trim().length > 0`). It accepts any non-empty, non-whitespace string (including `"evt-1"`, leading/trailing spaces `" evt-1 "`, and unbounded length), with no UUID check.
  - When `event.id` is missing, non-string, empty, or whitespace-only, `validateEvidenceSubmission()` adds `{ field: "event.id", code: "required_field", message: "id is required." }` and sets `EvidenceValidationResult.eventId = "unknown"`.
  - `SupabaseValidationRepository.saveForUser()` (`lib/validation/supabase.ts`) writes `event_id: typeof event.id === "string" ? event.id : null` to Postgres `event_id text`, meaning whitespace-only strings persist as `""` / `"   "` while missing/non-string values persist as `null`. `findForUser()` reads `event_id` back as `"unknown"` only when `row.event_id === null`.
- **Proposed behavior:**
  - **Previously proposed by Member 2** (`docs/evidence-contract-alignment.md`): Keep `event.id` as opaque bounded text (`1..128` chars) in `lib/validation/evidence.ts`.
  - **Member 1 / Live DB contract** (`feature/crypto-integration`): `public.evidence_events.id` (`supabase/migrations/20261227181308_create_evidence_events.sql`) is `uuid primary key default gen_random_uuid()`, and `lib/validation/evidence.ts` (`evidenceIdSchema`), `lib/contracts/evidence-reconciliation.ts` (`reconciledEvidenceEventSchema`), and Layer 1 `lib/crypto/verify.ts` (`evidenceEventSchema`) all require UUID `event.id`.
  - **Member 3 recommendation** (`docs/database-schema-review.md` §5, §9.6): Separate `submitted_event_id text` (preserving arbitrary/malformed client IDs on failed attempts) from a nullable resolved foreign key (`event_id uuid references public.evidence_events(id)` or `resolved_evidence_id uuid`).
  - **Recommended compatible resolution (awaiting approval):** Adopt Member 3's dual representation in persistence (`submitted_event_id text` + nullable resolved `event_id uuid`), and confirm with Member 1/3 whether `/api/v1/evidence/validate` validates pre-creation drafts (allowing bounded opaque draft IDs or omitting server UUID) or post-creation `evidence_events` rows (requiring UUID `event.id`). Do **not** unilaterally pick UUID vs text.
- **Relevant source files and tests:**
  - [types/evidence.ts](../types/evidence.ts), [types/validation.ts](../types/validation.ts), [lib/validation/evidence.ts](../lib/validation/evidence.ts), [lib/validation/supabase.ts](../lib/validation/supabase.ts), [docs/evidence_validation_results.migration.sql](evidence_validation_results.migration.sql), [tests/evidence-validation.test.ts](../tests/evidence-validation.test.ts), [tests/route-integration.test.ts](../tests/route-integration.test.ts).
  - External refs: `feature/crypto-integration`: `lib/contracts/evidence-reconciliation.ts`, `lib/crypto/verify.ts`, `supabase/migrations/20261227181308_create_evidence_events.sql`; `feature/database-schema`: `docs/database-schema-review.md`.
- **Compatibility implications:**
  - Member 2 currently passes non-UUID IDs (`"evt-1"`) as `valid: true`, which fails PostgreSQL `uuid` insertion (`evidence_events`) and Layer 1 `verifyEvidenceProof()` (`INVALID_INPUT`).
  - Requiring a strict `NOT NULL` UUID `event_id` FK in `evidence_validation_results` would break persistence of HTTP `422` validation attempts where `event.id` is missing, malformed, or predates `POST /api/evidence`.
- **Decision owner:** Joint decision by **Member 1** (evidence/proof identity), **Member 3** (DB primary/foreign keys), and **Member 2** (validation lifecycle).
- **Outstanding dependencies:**
  1. Decide workflow sequence: validate-before-create vs create-then-validate (`POST /api/evidence` -> `POST /api/v1/evidence/validate`).
  2. Agree whether `EvidenceEvent.id` is always server-assigned UUID or allows client-supplied draft text before ingestion.
  3. Reconcile `evidence_validation_results` column names (`event_id` text vs `submitted_event_id` text + nullable `resolved_evidence_id` uuid).

---

### Area 2 — Candidate Ownership Representation

- **Classification:** `BLOCKED`
- **Current behavior:**
  - `EvidenceSubmission.candidateId` (`types/validation.ts`) is documented as the authenticated Supabase user UUID. `EvidenceEvent` (`types/evidence.ts`) has **no** `candidateId` or `actorId` field.
  - **Pure validator (`validateEvidenceSubmission`):** Checks only `nonEmpty(body.candidateId)` (`required_field`). It does **not** verify UUID syntax and does **not** know the authenticated caller.
  - **HTTP POST (`createEvidenceValidationPostHandler` in `lib/validation/http.ts`):** Authenticates Bearer JWT via `SupabaseValidationAuthenticator` (`/auth/v1/user` with `SUPABASE_ANON_KEY`), derives role strictly from server-controlled `app_metadata.role` (or first string in `app_metadata.roles`), ignores `user_metadata`, requires `principal.role === "candidate"` (`403 forbidden_role`), and checks `candidateId !== principal.id` (`403 forbidden_candidate`) **before** calling `EvidenceValidationService.validateAndPersist()`.
  - **HTTP GET (`createEvidenceValidationGetHandler` in `lib/validation/http.ts`):** Requires `principal.role === "candidate"`, validates `validationId` UUID format (`400 invalid_validation_id`), and queries PostgREST using the caller's Bearer JWT + `SUPABASE_ANON_KEY` with both `id=eq.${validationId}` and `actor_id=eq.${principal.id}`, plus defensive `row.actor_id !== userId` check (`404 not_found` on mismatch/absence).
  - **Persistence (`lib/validation/supabase.ts` & `docs/evidence_validation_results.migration.sql`):** Stores `actor_id uuid not null references auth.users(id)` derived solely from `principal.id` (never trusting client `submission.candidateId` as proof of ownership). Table has no separate `candidate_id` column.
- **Proposed behavior:**
  - Explicitly validate `candidateId` UUID syntax in `validateEvidenceSubmission()` (or make `candidateId` optional in submission body and derive candidate ownership exclusively from `principal.id`, rejecting mismatched explicit `candidateId` with `403`, matching Member 1's `POST /api/proofs` pattern).
  - Distinguish `candidate_id` (evidence owner) and `actor_id` (authenticated caller) in schema/service contracts while enforcing `candidate_id = actor_id` for self-submissions until delegation is designed (matching Member 3's `docs/database-schema-review.md` §2 and Member 1's `evidence_proofs` / `create_evidence_proof_atomic`).
  - Verify ownership of `evidenceReference` (if referencing stored files/evidence objects) against `principal.id` once Member 3 provisions storage/ownership tables.
- **Relevant source files and tests:**
  - [types/validation.ts](../types/validation.ts), [lib/validation/evidence.ts](../lib/validation/evidence.ts), [lib/validation/http.ts](../lib/validation/http.ts), [lib/validation/supabase.ts](../lib/validation/supabase.ts), [docs/evidence_validation_results.migration.sql](evidence_validation_results.migration.sql), [tests/evidence-validation.test.ts](../tests/evidence-validation.test.ts), [tests/route-integration.test.ts](../tests/route-integration.test.ts).
- **Compatibility implications:**
  - Currently, `POST` rejects missing/null/empty/non-string `submission.candidateId` with `403 forbidden_candidate` (because `candidateId !== principal.id` runs before `validateEvidenceSubmission`), whereas direct calls to `validateEvidenceSubmission` report `required_field` (`422`) and accept arbitrary strings like `"candidate-1"`.
  - Live `public.evidence_events` in Supabase currently has **no** `candidate_id` or `actor_id` columns and **RLS disabled** (`docs/infrastructure-takeover-audit.md`), and `auth.users` has `0` rows, so live ownership across tables cannot be enforced yet.
  - Note: `SupabaseValidationAuthenticator` falls back to `app_metadata.roles[0]` if `app_metadata.role` is absent and defaults missing roles to `"unassigned"` (fail-closed `403`), whereas Member 1's `SupabaseBearerAuthenticator` (`feature/crypto-integration:lib/auth/authenticator.ts`) defaults missing `app_metadata.role` to `"candidate"`! Wait — **critical security incompatibility if combined carelessly:** Member 2's fail-closed `"unassigned"` default is strictly safer than defaulting missing roles to `"candidate"`.
- **Decision owner:** **Member 3** (DB ownership columns, `auth.users` vs candidate profile entity, RLS) and **Team / Security Reviewer** (role provisioning in `app_metadata`, optional vs required `candidateId`, delegation policy).
- **Outstanding dependencies:**
  1. Member 3 P0 migration adding `candidate_id`, `actor_id`, and RLS to `public.evidence_events`.
  2. Provisioning `SUPABASE_ANON_KEY` and `app_metadata.role` claims on Supabase Auth users.
  3. Storage/reference ownership binding for `evidenceReference`.
  4. Reconciling `actor_id`-only vs `(candidate_id, actor_id)` columns in `evidence_validation_results`.

---

### Area 3 — Timestamp Format and Timezone Requirements

- **Classification:** `BLOCKED`
- **Current behavior:**
  - `validateEvidenceSubmission()` checks `nonEmpty(event.timestamp)` (`required_field`) and `!Number.isFinite(Date.parse(event.timestamp))` (`invalid_field`).
  - Because JavaScript `Date.parse` is permissive, current code **accepts**:
    - Explicit UTC (`"2026-12-28T12:00:00.000Z"`) and numeric offsets (`"2026-12-28T12:00:00+05:30"`).
    - **Timezone-less ISO strings** (`"2026-12-28T12:00:00"` — parsed in server local timezone; `"2026-12-28"` — date-only parsed as UTC midnight).
    - **Non-ISO human strings** (e.g., `"Dec 28, 2026"`, `"Mon, 28 Dec 2026 12:00:00 GMT"`).
    - **Sub-millisecond fractions** (e.g., `"2026-12-28T12:00:00.123456Z"` — silently truncated by `Date.parse`).
    - **Calendar overflows** in some non-ISO forms (e.g., `"2026-02-30"` is parsed as `NaN` in some V8 inputs or rolled over in others — tested directly in Loop 3).
  - The validator does **not** normalize or mutate `event.timestamp` and imposes no past/future window bounds.
- **Proposed behavior:**
  - Require strict ISO-8601 / RFC3339 date-time with explicit `Z` or `±HH:MM` offset and at most millisecond precision (`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$` + calendar validity via `z.iso.datetime({ offset: true })` or equivalent), matching Member 1's `lib/crypto/verify.ts` (`isoDatetimeWithOffsetSchema`).
  - Decide explicitly with Member 1 whether validation/API preserves the input offset string or normalizes to canonical UTC `.toISOString()` (which Member 1's `POST /api/evidence` and `normalizeEvidenceEventV1` already do for DB `timestamptz` and JCS hashing).
- **Relevant source files and tests:**
  - [lib/validation/evidence.ts](../lib/validation/evidence.ts), [tests/evidence-validation.test.ts](../tests/evidence-validation.test.ts), [docs/evidence-contract-alignment.md](evidence-contract-alignment.md).
  - External refs: `feature/crypto-integration`: `lib/validation/evidence.ts` (`z.iso.datetime({ offset: true })`), `lib/crypto/verify.ts` (`MILLISECOND_OR_COARSER_OFFSET_ISO`, `normalizeEvidenceEventV1`), `lib/contracts/evidence-reconciliation.ts` (`normalizeReconciledEvidenceEvent`).
- **Compatibility implications:**
  - Timestamps without offsets (`"2026-12-28T12:00:00"`), date-only strings (`"2026-12-28"`), non-ISO dates (`"Dec 28, 2026"`), or microsecond/nanosecond timestamps (`.123456Z`) currently pass Member 2 validation but are **rejected** by Member 1's `createEvidenceSchema` and Layer 1 `verifyEvidenceProof()`.
  - Furthermore, `"2026-12-28T12:00:00"` evaluates relative to server process timezone (`TZ`), creating non-deterministic cross-environment validation and digest drift if passed onward.
- **Decision owner:** **Member 2** and **Member 1** (with **Member 4** confirming UI timestamp serialization).
- **Outstanding dependencies:**
  1. Approval to tighten `validateEvidenceSubmission()` from `Date.parse` to explicit-offset RFC3339/ISO-8601 (`<= ms` precision).
  2. Confirmation from Member 1/4 whether client offset must be preserved on echo or normalized to UTC `.toISOString()`.
  3. Any domain policy on maximum future clock skew or historical cutoff dates.

---

### Area 4 — Duration Validation and Upper Bounds

- **Classification:** `BLOCKED`
- **Current behavior:**
  - `validateEvidenceSubmission()` checks:
    `typeof event.durationMinutes !== "number" || !Number.isInteger(event.durationMinutes) || event.durationMinutes < 0`
  - Accepts `0` (and `-0`) as valid (`valid: true`).
  - Rejects negative integers (`-1`), fractional values (`1.5`), `NaN`, `Infinity`, `-Infinity`, and non-number types (`"25"`, `null`).
  - Has **no upper bound** and does **not** check `Number.isSafeInteger()`: values such as `2147483648` (exceeds PostgreSQL signed 32-bit `integer`), `Number.MAX_SAFE_INTEGER` (`9007199254740991`), `9007199254740992` (`MAX_SAFE_INTEGER + 1`), and `1e21` all satisfy `Number.isInteger(...) === true` and currently pass validation!
- **Proposed behavior:**
  - Require `Number.isSafeInteger(event.durationMinutes)` immediately upon approval, and reconcile minimum/maximum bounds with Member 1 and live DB constraints (`public.evidence_events` enforces `duration_minutes integer not null check (duration_minutes > 0)`, i.e., `1..2147483647`; Member 1 `createEvidenceSchema` and `verify.ts` enforce `z.number().int().min(1).max(2147483647)`).
  - **Recommended compatible rule:** Align validation with `1..2147483647` (`Number.isSafeInteger` + `>= 1` + `<= 2147483647`) if every validated event maps to `public.evidence_events`; **or** if zero-duration events (e.g., instant milestone `"artifact_produced"`) must be supported by product rules, Member 1 and Member 3 must update `createEvidenceSchema`, Layer 1 `verify.ts`, and `evidence_events_duration_minutes_check` together. Do **not** alter `>= 0` in Member 2 unilaterally without agreement.
- **Relevant source files and tests:**
  - [lib/validation/evidence.ts](../lib/validation/evidence.ts), [tests/evidence-validation.test.ts](../tests/evidence-validation.test.ts), [docs/evidence-contract-alignment.md](evidence-contract-alignment.md).
  - External refs: `feature/crypto-integration`: `supabase/migrations/20261227181308_create_evidence_events.sql`, `lib/validation/evidence.ts`, `lib/contracts/evidence-reconciliation.ts`, `lib/crypto/verify.ts`.
- **Compatibility implications:**
  - Submitting `durationMinutes: 0` passes Member 2 validation (`201`) but fails `POST /api/evidence` (`400 INVALID_REQUEST`), `public.evidence_events` SQL CHECK (`duration_minutes > 0`), and Layer 1 proof verification (`INVALID_INPUT`).
  - Submitting `durationMinutes > 2147483647` (or `> Number.MAX_SAFE_INTEGER` such as `9007199254740992`) passes Member 2 validation (`201`) but overflows PostgreSQL `int4` (`22003`) and loses JSON/number precision.
- **Decision owner:** **Product / Domain Owner**, **Member 1**, **Member 3**, and **Member 2**.
- **Outstanding dependencies:**
  1. Domain decision on whether `0`-minute events are valid or disallowed.
  2. Agreement on exact `int4` ceiling (`2147483647`) vs tighter domain cap (e.g., max minutes per task/day).

---

### Area 5 — Text Field Limits

- **Classification:** `BLOCKED`
- **Current behavior:**
  - `validateEvidenceSubmission()` checks only `nonEmpty(value)` (`typeof value === "string" && value.trim().length > 0`) on `candidateId`, `event.id`, `event.title`, `event.description`, and `event.evidenceReference`.
  - No per-field maximum character length is enforced; strings are **not trimmed** before persistence or echo.
  - Only total request payload size is bounded (`64 KiB` JSON / `11 MiB` multipart in `lib/validation/http.ts`).
  - Uploaded file names (`validateUploadedEvidenceFile`) have an explicit cap: `fileName.length <= 255`, trimmed (`fileName.trim() === fileName`), and no `/`, `\`, or ASCII control characters (`\u0000-\u001f\u007f`).
  - `validator_version` in `evidence_validation_results.migration.sql` is checked `between 1 and 100`.
- **Proposed behavior:**
  - **Conflict across existing proposals:**
    - `docs/evidence-contract-alignment.md` (earlier Member 2 proposal) suggested: `event.id` `1..128`, `event.title` `1..200`, `event.description` `1..10,000`, `event.evidenceReference` `1..2,048`.
    - Live `public.evidence_events` (`20261227181308_create_evidence_events.sql`) and Member 1 (`createEvidenceSchema`, `reconciledEvidenceEventSchema`, Layer 1 `evidenceEventSchema`) enforce: `title` `1..200`, `description` `1..4000`, `evidenceReference` `1..2048` (with `createEvidenceSchema` trimming strings and `verify.ts` rejecting whitespace-only strings and checking UTF-16 code-unit length bounds + unpaired surrogates in `canonicalizeJson`).
  - **Recommended compatible resolution:** Align `title` (`1..200`), `description` (`1..4000`), and `evidenceReference` (`1..2048`) to live `public.evidence_events` / Member 1 bounds (instead of `10,000`), reject unpaired UTF-16 surrogates or document canonicalization failure risk, and settle trimming semantics (`trim()` vs preserve original whitespace while checking non-empty) with Member 1/4 before changing code.
- **Relevant source files and tests:**
  - [lib/validation/evidence.ts](../lib/validation/evidence.ts), [lib/validation/http.ts](../lib/validation/http.ts), [docs/evidence-contract-alignment.md](evidence-contract-alignment.md), [tests/evidence-validation.test.ts](../tests/evidence-validation.test.ts).
  - External refs: `feature/crypto-integration`: `supabase/migrations/20261227181308_create_evidence_events.sql`, `lib/validation/evidence.ts`, `lib/crypto/verify.ts`, `lib/crypto/canonicalize.ts`.
- **Compatibility implications:**
  - `description` between `4001` and `64 KiB` (or `10,000` under the older proposal), `title > 200`, or `evidenceReference > 2048` pass Member 2 validation today, then fail `POST /api/evidence`, Postgres `CHECK (char_length(...) between ...)`, and Layer 1 proof verification.
  - Because `createEvidenceSchema` trims strings (`"  Title  "` -> `"Title"`) while Member 2 preserves raw untrimmed strings, hashing/signing canonical payloads would differ unless trimming behavior is consistent or the stored canonical record is used for proof generation.
- **Decision owner:** **Member 1**, **Member 2**, **Member 3**, and **Member 4**.
- **Outstanding dependencies:**
  1. Approval of `1..200` / `1..4000` / `1..2048` (and `event.id` bounds if text remains allowed).
  2. Agreement on whether validation trims inputs or validates exact stored strings, plus control-character/surrogate rules.

---

### Area 6 — Validation Result Schema

- **Classification:** `BLOCKED`
- **Current behavior:**
  - `EvidenceValidationResult` (`types/validation.ts`):
    ```ts
    {
      id?: string;
      actorId?: string;
      eventId: string;
      evidenceReference?: string;
      schemaVersion: number;
      validatorVersion: string;
      status: EvidenceStatus; // emits only "validated" | "needs_review"
      valid: boolean;         // issues.length === 0
      issues: ValidationIssue[];
      createdAt: string;
    }
    ```
  - `validateEvidenceSubmission()` omits `id` and `actorId`; `SupabaseValidationRepository.saveForUser()` populates `id` (DB UUID), `actorId` (`userId`), and `createdAt` (DB `timestamptz`), and omits `idempotencyKey`.
  - `schemaVersion` in the result is hardcoded to `EVIDENCE_SCHEMA_VERSION` (`1`), even when the request submitted an unsupported `schemaVersion` (e.g., `2`).
  - `validatorVersion` is hardcoded to `"evidence-metadata-v2"`.
  - `status` is `"validated"` when `issues.length === 0` and `"needs_review"` otherwise; `"suspicious"` is never emitted by this validator.
  - **Shared `ValidationResult` (`types/evidence.ts`):** `{ eventId: string; status: EvidenceStatus; confidence: number; reasons: string[] }`. These two types are **not** assignment-compatible.
- **Proposed behavior:**
  - Keep `EvidenceValidationResult` as the dedicated validation API/persistence result type; **never** cast between `EvidenceValidationResult` and shared `ValidationResult`, never synthesize a fake numeric `confidence`, and never drop structured `issues` (`field`, `code`, `message`).
  - If a downstream adapter to `ValidationResult` is later required (e.g. for Sentinel/UI aggregation), require an explicit contract owner rule for deriving `confidence` and mapping `issues` -> `reasons` (and keep `status: "validated"` scoped strictly to metadata/file format checks).
  - Consider separate persisted result type (`PersistedEvidenceValidationResult` with required `id` and `actorId`) and echoing `submittedSchemaVersion` separately from `supportedSchemaVersion` if clients need to audit unsupported submitted versions.
- **Relevant source files and tests:**
  - [types/evidence.ts](../types/evidence.ts), [types/validation.ts](../types/validation.ts), [lib/validation/evidence.ts](../lib/validation/evidence.ts), [lib/validation/supabase.ts](../lib/validation/supabase.ts), [docs/evidence_validation_results.migration.sql](evidence_validation_results.migration.sql), [docs/evidence-contract-alignment.md](evidence-contract-alignment.md).
- **Compatibility implications:**
  - Persistence draft (`docs/evidence_validation_results.migration.sql`) stores `failure_reasons jsonb` instead of `issues`, omits `valid` (reconstructed on `GET` as `row.status === "validated"`), and uses `actor_id` without `candidate_id`. Member 3 (`docs/database-schema-review.md` §5, §9.6) flagged `issues` vs `failure_reasons`, `valid` derivation, status vocabulary, and `schema_version` semantics as open decisions.
  - `EvidenceStatus = "validated"` in Member 2 means **metadata and file-signature syntax checks passed only**—it does **not** verify factual truth, Sentinel behavioral risk, or Ed25519 signature validity.
- **Decision owner:** **Member 2** (API shape), **Member 3** (persisted table schema), **Member 1 / Sentinel Owner** (any shared `ValidationResult` adapter), and **Member 4** (UI consumption).
- **Outstanding dependencies:**
  1. Member 3 approval of column mapping (`issues` vs `failure_reasons`, nullable `valid`, `submitted_schema_version`).
  2. Contract owner decision on whether any adapter to shared `ValidationResult` is needed.

---

### Area 7 — Structured Validation Issue Representation

- **Classification:** `CURRENT IMPLEMENTATION` *(persisted DB column naming remains `BLOCKED` on Member 3 — see Area 6 & Member 3 Handoff)*
- **Current behavior:**
  - `ValidationIssue` (`types/validation.ts`): `{ field: string; code: ValidationIssueCode; message: string }`.
  - `ValidationIssueCode` union (13 codes):
    `"unsupported_schema_version" | "required_field" | "invalid_field" | "unsupported_event_type" | "unsupported_source" | "unsupported_file_type" | "file_too_large" | "file_bytes_required" | "file_mime_mismatch" | "file_extension_mismatch" | "invalid_file_signature" | "malformed_file" | "invalid_file_name"`.
  - Field paths used: `"candidateId"`, `"schemaVersion"`, `"event.id"`, `"event.title"`, `"event.description"`, `"event.timestamp"`, `"event.evidenceReference"`, `"event.eventType"`, `"event.source"`, `"event.persona"`, `"event.durationMinutes"`, `"file"`, `"file.sizeBytes"`, `"file.fileName"`, `"file.contentType"`.
  - Multiple failures accumulate into `issues[]` without short-circuiting metadata checks (except `validateUploadedEvidenceFile()` returns early after `unsupported_file_type` before running extension/signature/declared-metadata checks).
  - Observed implementation nuance: if an uploaded `text/plain` file has `0` bytes, `validateUploadedEvidenceFile()` emits two `malformed_file` issues on `"file"` (one from `byteLength === 0`, one from `signatureIsValid`), and an empty `application/pdf` emits both `malformed_file` and `invalid_file_signature`.
- **Proposed behavior:**
  - Preserve `{ field, code, message }` structurally without collapsing into plain `string[]` reasons.
  - Note for Member 1/4 alignment: Member 1's `EvidenceApiError.issues` (`types/evidence-api.ts`) uses `{ field: string; message: string }[]` without `code`; retain `code` in `EvidenceValidationResult.issues` so clients and persistence have machine-readable failure codes.
  - If additional failure codes are later introduced (e.g., `text_too_long`, `missing_timezone`, `duration_out_of_range`), version `VALIDATOR_VERSION` or extend `ValidationIssueCode` in coordination with Member 4.
- **Relevant source files and tests:**
  - [types/validation.ts](../types/validation.ts), [lib/validation/evidence.ts](../lib/validation/evidence.ts), [lib/validation/supabase.ts](../lib/validation/supabase.ts), [tests/evidence-validation.test.ts](../tests/evidence-validation.test.ts).
- **Compatibility implications:**
  - `SupabaseValidationRepository` serializes `result.issues` into DB column `failure_reasons` (`jsonb` array). `findForUser()` reads `failure_reasons` directly back into `issues` without item-level schema validation beyond `Array.isArray(row.failure_reasons)`.
- **Decision owner:** **Member 2** (issue structure & codes), **Member 3** (DB column name & constraint), **Member 4** (UI issue rendering).
- **Outstanding dependencies:**
  1. Member 3 confirmation of column name (`failure_reasons` vs `issues`).
  2. Member 4 confirmation of code/field rendering expectations.

---

### Area 8 — Evidence-to-Proof ID Mapping

- **Classification:** `BLOCKED`
- **Current behavior:**
  - No mapping between `EvidenceValidationResult`, `EvidenceSubmission`, and `ProofRecord` (`types/evidence.ts`) or `ProofArtifact` (`types/proof.ts`) exists in `feature/evidence-validation`.
  - `EvidenceValidationResult` stores `id` (validation attempt UUID), `eventId` (text), and optional `evidenceReference` (text).
  - On `feature/crypto-integration` (`7cc3fc3`), `ProofArtifact` (`evidence_proofs` + `evidence_proof_items`) references `public.evidence_events(id)` via ordered `evidence_ids uuid[]` and join table `evidence_proof_items (proof_id uuid, evidence_id uuid references public.evidence_events(id), position integer)`. `ProofRecord.evidenceIds` (`types/evidence.ts`) projects `ProofArtifact.evidenceIds`.
- **Proposed behavior:**
  - Member 1 owns the cryptographic and proof-record contract (`ProofArtifact`, `ProofRecord`, `create_evidence_proof_atomic`).
  - As proposed in `docs/member-integration-handoff.md` and `docs/integration-readiness.md`, `EvidenceEvent.id` (the UUID of a persisted `public.evidence_events` row) is the stable identifier linking:
    1. `public.evidence_events.id` (`uuid`)
    2. `EvidenceValidationResult` (resolved `event_id uuid` once linked)
    3. `ProofArtifact.evidenceIds[]` / `evidence_proof_items.evidence_id` (`uuid`)
    4. `ProofRecord.evidenceIds[]`
  - **Do not** use `EvidenceValidationResult.id` or `evidenceReference` in `ProofRecord.evidenceIds`, and **do not** interpret `EvidenceValidationResult.status === "validated"` as cryptographic verification.
- **Relevant source files and tests:**
  - [types/evidence.ts](../types/evidence.ts), [types/validation.ts](../types/validation.ts), [docs/evidence-validation.md](evidence-validation.md), [docs/evidence-contract-alignment.md](evidence-contract-alignment.md).
  - External refs: `feature/crypto-integration`: `types/proof.ts`, `lib/proof/orchestrator.ts`, `docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql`.
- **Compatibility implications:**
  - Currently, `POST /api/proofs` queries `public.evidence_events` by UUID `evidenceIds` and enforces `candidate_id === actor.userId`, with **no** check against `evidence_validation_results`.
  - Meanwhile, Member 2 accepts non-UUID `event.id` strings and creates no `public.evidence_events` row, so validated events on Member 2's branch cannot directly enter `POST /api/proofs` until event creation and ID reconciliation are agreed.
- **Decision owner:** **Member 1** (owns final crypto/proof contract), with **Member 2** and **Member 3**.
- **Outstanding dependencies:**
  1. Member 1 decision on whether `POST /api/proofs` requires a `validated` record in `evidence_validation_results` (and whether validation runs before or after `POST /api/evidence`).
  2. Resolution of Area 1 (`event.id` UUID linkage).
  3. Member 1 & Member 3 confirmation on whether binary file hashes from multipart uploads ever enter proof payloads or remain outside `EvidenceEvent`.

---

### Area 9 — JSON and Multipart Submission Behavior

- **Classification:** `CURRENT IMPLEMENTATION` *(file storage lifecycle & `evidenceReference` binding remain `BLOCKED` on Member 3 and storage owner)*
- **Current behavior:**
  - `POST /api/v1/evidence/validate` (`lib/validation/http.ts`) inspects `Content-Type` (case-insensitive prefix match):
    - **`application/json`** (`JSON_BODY_LIMIT = 64 * 1024` bytes): Streams bounded body into memory (`readBoundedBody`), decodes fatal UTF-8, parses JSON (`400 invalid_json`), requires plain JSON object (`400 invalid_body`), and verifies `candidateId === principal.id` (`403 forbidden_candidate`). Rejects `submission.file !== undefined` with `422` (`code: "file_bytes_required"`) because JSON requests carry no file bytes.
    - **`multipart/form-data;`** (`MULTIPART_BODY_LIMIT = 11 * 1024 * 1024` bytes): Streams bounded body into memory, parses `FormData`. Strictly requires **exactly 1** string `submission` field, **0 or 1** `file` `File` entry, and **no** other form keys (`400 invalid_multipart` otherwise). Parses `submission` as JSON (`400 invalid_json`).
    - If `file` is present (`MAX_EVIDENCE_FILE_BYTES = 10 * 1024 * 1024` bytes): reads bytes in memory (`UploadedEvidenceFile { fileName, contentType, bytes }`), checks `byteLength > 0` and `<= 10 MiB`, plain `fileName <= 255` without paths/control chars, MIME allowlist (`application/pdf`, `image/jpeg`, `image/png`, `text/plain`), extension-to-MIME match (`pdf`, `jpg`/`jpeg`, `png`, `txt`), content signature/basic structure (`%PDF-`..`%%EOF`, JPEG `FFD8FF`..`FFD9`, PNG signature + `IHDR` + `IDAT` + exact-end `IEND`, UTF-8 text without disallowed control chars), and exact equality against optional `submission.file` metadata (`fileName`, base `contentType`, `sizeBytes`).
  - No temporary disk files are created, no bytes are persisted to Storage or `evidence_validation_results`, and no malware scanning is performed.
- **Proposed behavior:**
  - Retain the implemented JSON vs multipart request structure for validation.
  - Note two minor edge cases documented for hardening when coordinated:
    1. `contentType.startsWith("application/json")` currently matches any suffix like `application/jsonfoo` unless exact MIME token (`application/json` or `application/json;`) is checked.
    2. `declaredLength` check (`Number(content-length)`) ignores `NaN` (falls through to `readBoundedBody`, which still enforces `maximumBytes` safely).
  - Once binary file uploads are enabled in Storage (`Member 3` Phase 2 P4), coordinate whether validation links to an immutable `evidence_files` row or storage object key instead of client-supplied `evidenceReference`.
- **Relevant source files and tests:**
  - [lib/validation/http.ts](../lib/validation/http.ts), [lib/validation/evidence.ts](../lib/validation/evidence.ts), [tests/evidence-validation.test.ts](../tests/evidence-validation.test.ts), [tests/route-integration.test.ts](../tests/route-integration.test.ts), [docs/evidence-validation.md](evidence-validation.md).
- **Compatibility implications:**
  - Member 1 (`docs/integration-readiness.md`) and Member 4 (`docs/frontend-api-integration.md`) previously only inspected `47390ea` before multipart parsing (`d6a0e50`) was pushed to GitHub. **Member 2 must push/share `d6a0e50+` (when approved) and Member 4 must align client `FormData` field names (`submission`, optional `file`) if dashboard uploads target `/api/v1/evidence/validate`.**
  - Member 1's `POST /api/evidence` is JSON-only (`CreateEvidenceRequest`) and has no `file` field.
  - `docs/infrastructure-takeover-audit.md` confirms live Supabase `storage.buckets` is empty (`0` buckets, `0` policies).
- **Decision owner:** **Member 2** (validation request parsing), **Member 3** (Storage buckets, `evidence_files` lifecycle), **Member 4** (client upload encoding).
- **Outstanding dependencies:**
  1. Member 3/Team decision on metadata-only MVP vs Storage-backed binary file persistence.
  2. Member 4 client verification against `submission` + `file` multipart form names.

---

### Area 10 — Error Codes and HTTP Status Mappings

- **Classification:** `CURRENT IMPLEMENTATION` *(cross-branch harmonization with Member 1/4 envelopes is `BLOCKED`)*
- **Current behavior:**
  - **Success / validation negative responses** return `EvidenceValidationResult` directly (no `{ data }` wrapper):
    - `201`: Persisted validation passed (`valid: true, status: "validated", issues: []`).
    - `422`: Persisted validation failed (`valid: false, status: "needs_review", issues: [...]`). **Note:** `422` uses `EvidenceValidationResult`, **not** `{ error: ... }`, and requires persistence availability.
    - `200` (`GET /api/v1/evidence/validation?id=...`): Persisted owner-scoped `EvidenceValidationResult`.
  - **Error responses** return `{ error: { code, message } }` with lowercase snake_case codes:
    - `400`: `invalid_idempotency_key` (POST missing/non-UUID header), `invalid_json` (bad UTF-8 or JSON), `invalid_multipart` (malformed multipart or unexpected/missing parts), `invalid_body` (non-object or array submission), `invalid_validation_id` (GET non-UUID `?id=`).
    - `401`: `unauthorized` (missing/malformed Bearer token or rejected by Supabase Auth).
    - `403`: `forbidden_role` (`app_metadata.role !== "candidate"`), `forbidden_candidate` (POST `submission.candidateId !== principal.id`, including missing/null/malformed `candidateId`).
    - `404`: `not_found` (GET record absent or owned by another actor).
    - `405`: `method_not_allowed` (POST handler factory if called with non-POST).
    - `409`: `duplicate_submission` (PostgREST `409` on `(actor_id, idempotency_key)` conflict).
    - `413`: `request_too_large` (`> 64 KiB` JSON or `> 11 MiB` multipart).
    - `415`: `unsupported_content_type` (not `application/json` or `multipart/form-data;`).
    - `503`: `auth_unavailable` (Auth request throws), `persistence_failed` (POST insert fails), `persistence_unavailable` (GET query/row parse fails), `server_misconfigured` (missing `SUPABASE_URL`, `SUPABASE_ANON_KEY`, or POST `SUPABASE_SERVICE_ROLE_KEY`).
- **Proposed behavior:**
  - Freeze Member 2's current error codes and `422` result envelope for `/api/v1/evidence/validat*` unless cross-member API harmonization explicitly changes them.
  - Coordinate with Member 1 & Member 4 on cross-API differences before Member 4 implements clients:
    - Member 2 uses direct `EvidenceValidationResult` (`201`/`200`/`422`) and lowercase error codes (`unauthorized`, `forbidden_candidate`, `duplicate_submission`, `persistence_failed`).
    - Member 1 `/api/proofs*` and `/api/evidence*` use `{ data }` wrappers, `200` idempotent replay for matching `requestDigest` (`409` only on differing `requestDigest`), and uppercase codes (`INVALID_REQUEST`, `UNAUTHORIZED`, `AUTH_UNAVAILABLE`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `PAYLOAD_TOO_LARGE`, `SERVICE_UNAVAILABLE`).
  - Also clarify with Member 1/3 whether `403 forbidden_candidate` when `submission.candidateId` is omitted/null should remain `403` (fail-closed auth check) or return `400`/`422` (`required_field`) while only genuine cross-candidate mismatches return `403`.
- **Relevant source files and tests:**
  - [lib/validation/http.ts](../lib/validation/http.ts), [lib/validation/supabase.ts](../lib/validation/supabase.ts), [app/api/v1/evidence/validate/route.ts](../app/api/v1/evidence/validate/route.ts), [app/api/v1/evidence/validation/route.ts](../app/api/v1/evidence/validation/route.ts), [tests/evidence-validation.test.ts](../tests/evidence-validation.test.ts), [tests/route-integration.test.ts](../tests/route-integration.test.ts).
  - External refs: `feature/crypto-integration`: `types/evidence-api.ts`, `types/proof.ts`, `lib/proof/handlers.ts`; `integration/frontend-reconciliation`: `components/api/evidence-contracts.ts`, `docs/frontend-api-integration.md`.
- **Compatibility implications:**
  - Member 4's `parseEvidenceApiError` currently accepts only `"INVALID_REQUEST" | "NOT_FOUND" | "INTERNAL_ERROR"` and will fall back to `"HTTP_ERROR"` for all Member 2 error responses and `422` validation result bodies until Member 4 adds a dedicated validation client.
  - Member 2's `409 duplicate_submission` triggers on **any** repeated `(actor_id, idempotency_key)` regardless of whether the body matched; Member 1's `/api/proofs` returns `200 idempotentReplay: true` when `requestDigest` matches and `409 CONFLICT` only when it differs.
- **Decision owner:** **Member 2** (validation endpoints), **Member 1** (API error conventions), **Member 4** (frontend error parsing).
- **Outstanding dependencies:**
  1. Confirm whether `/api/v1/evidence/validate` keeps lowercase error codes & direct `422` body vs `{ data }` / uppercase harmonization.
  2. Decide idempotent retry semantics (`409` on any replay vs `200` replay on matching request digest).

---

## 3. Deep-Dive Investigation: Five Critical Unresolved Issues

### 3.1 Evidence ID (`event.id` vs `evidence_events.id` vs `evidence_validation_results`)
- **The exact conflict:**
  - Member 2 (`lib/validation/evidence.ts`): accepts any trimmed non-empty string (`"evt-1"`), falls back to `"unknown"` in `EvidenceValidationResult.eventId`, and writes `typeof event.id === "string" ? event.id : null` to Postgres `event_id text`.
  - Member 1 (`feature/crypto-integration`): `POST /api/evidence` takes no `id` and lets Postgres `evidence_events` generate a `uuid`; `GET /api/evidence/{id}`, `lib/contracts/evidence-reconciliation.ts`, and Layer 1 `lib/crypto/verify.ts` strictly require `z.uuid()`.
  - Member 3 (`docs/database-schema-review.md` §5, §9.6; `docs/infrastructure-takeover-audit.md` §3, §6): requires `uuid` linkage to `public.evidence_events(id)` for resolved events while preserving client-submitted text IDs for failed/unlinked attempts.
- **Why unilateral resolution is forbidden:** Choosing UUID unilaterally breaks pre-creation validation of arbitrary client IDs unless the validation workflow runs strictly post-`POST /api/evidence`; choosing text unilaterally prevents foreign-key integrity with `evidence_events` and breaks Layer 1 canonical proof construction.
- **Compatible recommendation:** Adopt Member 3's split persistence columns (`submitted_event_id text` + nullable `resolved_evidence_id uuid references public.evidence_events(id) on delete restrict`), and confirm with Member 1/3 whether `validateEvidenceSubmission()` enforces UUID syntax once `POST /api/evidence` precedes validation.

### 3.2 Duration (`durationMinutes`)
- **The exact conflict:**
  - Member 2 (`lib/validation/evidence.ts`): accepts `typeof v === "number" && Number.isInteger(v) && v >= 0`. Permits `0`, `-0`, integers `> 2147483647` (`int4` overflow), and integers outside JS safe range (`Number.MAX_SAFE_INTEGER + 1` = `9007199254740992`, `1e21`).
  - Live Supabase `public.evidence_events` (`20261227181308_create_evidence_events.sql`): `duration_minutes integer not null check (duration_minutes > 0)` (PostgreSQL `int4` range `1..2147483647`).
  - Member 1 (`createEvidenceSchema`, `reconciledEvidenceEventSchema`, Layer 1 `verify.ts`): `z.number().int().min(1).max(2147483647)`.
- **Compatible recommendation:**
  1. Immediately upon approval, add `Number.isSafeInteger(v)` and `v <= 2147483647` (to eliminate silent precision loss and Postgres `int4` overflow).
  2. Resolve `>= 1` vs `>= 0` with Domain Owner + Member 1 + Member 3: default recommendation is **`1..2147483647`** to match already-applied migration `20261227181308_create_evidence_events.sql` and Layer 1 `verify.ts` without needing a destructive/breaking crypto/DB change.

### 3.3 Validation Result (`EvidenceValidationResult` vs Shared `ValidationResult`)
- **The exact structural divergence:**
  - `EvidenceValidationResult` (`types/validation.ts`): `{ id?, actorId?, eventId, evidenceReference?, schemaVersion, validatorVersion, status, valid, issues: ValidationIssue[], createdAt }`.
  - Shared `ValidationResult` (`types/evidence.ts`): `{ eventId, status, confidence: number, reasons: string[] }`.
  - Shared `EvidenceStatus`: `"validated" | "suspicious" | "needs_review"`; Member 2 emits only `"validated"` (`issues.length === 0`) or `"needs_review"` (`issues.length > 0`).
  - `docs/evidence_validation_results.migration.sql` persists `failure_reasons jsonb` (not `issues`) and derives `valid` on read rather than storing a boolean column.
- **Safety rules:**
  - Never cast `EvidenceValidationResult` to `ValidationResult`.
  - Never invent numeric `confidence` (e.g., `1.0` / `0.0`) without an explicit domain-owner rule.
  - Never discard `ValidationIssue.field` or `ValidationIssue.code` by flattening solely into `reasons: string[]`.
  - Never treat `EvidenceValidationResult.status === "validated"` as Sentinel trust or cryptographic proof verification.

### 3.4 Ownership (`candidateId`, `principal.id`, `actor_id`, `evidenceReference`)
- **Current verification path:**
  1. `SupabaseValidationAuthenticator` validates `Authorization: Bearer <token>` against Supabase Auth `/auth/v1/user` (using `SUPABASE_ANON_KEY`, **missing** from live `.env.local`).
  2. Role comes exclusively from server-managed `app_metadata.role` (or `app_metadata.roles` array); `user_metadata` is ignored. Must equal `"candidate"`.
  3. `POST` verifies `submission.candidateId === principal.id` (`403 forbidden_candidate`).
  4. Persistence writes `actor_id = principal.id` via `SUPABASE_SERVICE_ROLE_KEY`, never using `submission.candidateId` for row ownership.
  5. `GET` queries with the user's own Bearer JWT + `SUPABASE_ANON_KEY` + RLS `actor_id = (select auth.uid())` + explicit `actor_id=eq.${principal.id}`.
- **Identified authorization gaps (documented separately from pure input validation):**
  1. **Unauthenticated direct calls to `validateEvidenceSubmission()`** perform zero ownership checks and accept arbitrary non-empty `candidateId` strings (`"candidate-1"`).
  2. **Missing/null/malformed `submission.candidateId` on `POST`** returns `403 forbidden_candidate` instead of `400`/`422` `required_field` because `candidateId !== principal.id` precedes schema validation.
  3. **`evidenceReference` is unverified client text:** no check proves the authenticated candidate owns the referenced storage object or evidence record.
  4. **Live `public.evidence_events` has no `candidate_id`/`actor_id` and RLS disabled** (`docs/infrastructure-takeover-audit.md`), and `evidence_validation_results` currently has `actor_id` only without a separate `candidate_id` column.
  5. **`app_metadata.role` fallback discrepancy:** Member 2 fails closed to `"unassigned"` when role claims are absent (`403`), whereas Member 1's `SupabaseBearerAuthenticator` defaults absent `app_metadata.role` to `"candidate"`—this must be reconciled fail-closed before branch merge.

### 3.5 Proof Mapping (`EvidenceEvent` / `EvidenceValidationResult` -> `ProofRecord` / `ProofArtifact`)
- **Member 1's authoritative proof model (`feature/crypto-integration`):**
  - `ProofArtifact` (`evidence_proofs`) signs canonical `SigningEnvelopeV1` over ordered `evidenceIds: uuid[]` and normalized `events: NormalizedEvidencePayloadV1[]` (`lib/crypto/verify.ts`), storing `evidenceDigest`, `signedMessageDigest`, `proofArtifactDigest`, `signature`, `keyId`, and DB-assigned `verifiedAt` (`db_verified_at`), plus relational join rows in `evidence_proof_items (proof_id, evidence_id, position)`.
  - `toLegacyProofRecord(artifact, publicKey)` (`types/proof.ts`) projects `ProofArtifact` to shared `ProofRecord` (`types/evidence.ts`).
- **Open Member 2 -> Member 1 boundaries:**
  - `EvidenceSubmission` contains neither `ProofRecord` nor `ProofArtifact`.
  - `EvidenceValidationResult` contains neither `proofId` nor cryptographic validity fields (`cryptographicValidity`, `issuerTrust`).
  - It is undecided whether `POST /api/proofs` must gate on a `validated` row in `evidence_validation_results` or whether validation and proof generation remain independent steps over `public.evidence_events`.

---

## 4. Explicit Summary of Unresolved Integration Decisions

| # | Decision | Current / Divergent States | Required Owner(s) | Recommended Resolution |
| --- | --- | --- | --- | --- |
| 1 | Module path collision on `lib/validation/evidence.ts` | Member 1 (`createEvidenceSchema`) vs Member 2 (`validateEvidenceSubmission`) | Member 1 & Member 2 | Rename Member 2 to `lib/validation/evidence-metadata.ts` and Member 1 to `lib/validation/evidence-creation.ts` during branch integration. |
| 2 | Test runner & TS import convention | Member 1 uses `vitest` + `@/` extensionless imports; Member 2 uses `node --test` + `.ts` imports | Member 1 & Member 2 | Reconcile Member 2 tests onto `vitest` + `@/` when merging into `feature/crypto-integration`. |
| 3 | `event.id` format & FK linkage | Member 2 accepts non-empty text (`"evt-1"`); Member 1/DB require UUID | Member 1, Member 3, Member 2 | Store `submitted_event_id text` + nullable `resolved_evidence_id uuid` FK; require UUID if validation runs post-creation. |
| 4 | `durationMinutes` bounds | Member 2 allows `>= 0`, no max; Member 1/DB require `1..2147483647` | Domain Owner, Member 1, Member 3, Member 2 | Enforce `Number.isSafeInteger` and adopt `1..2147483647` (or explicitly revise DB + crypto together if `0` is needed). |
| 5 | Timestamp syntax & normalization | Member 2 uses `Date.parse`; Member 1 requires offset ISO `<= ms` + UTC `.toISOString()` | Member 1, Member 2, Member 4 | Require RFC3339/ISO-8601 with explicit `Z` or `±HH:MM` and `<= ms` precision; agree offset preservation vs UTC normalization. |
| 6 | Text field max bounds & trimming | Member 2 unbounded untrimmed; Member 1/DB `200`/`4000`/`2048` trimmed; earlier proposal `10,000` | Member 1, Member 2, Member 3, Member 4 | Align to `200`/`4000`/`2048` (and bounded `event.id` if text persists); agree trimming rule. |
| 7 | `evidence_validation_results` schema | Draft has `event_id text`, `failure_reasons`, `actor_id` only; Member 3 proposed resolved UUID + `issues` vs `failure_reasons` | Member 3 & Member 2 | Finalize column names, add `submitted_event_id` + nullable `resolved_evidence_id`, confirm `candidate_id` parity, promote to `supabase/migrations/`. |
| 8 | Workflow order & proof gating | Independent endpoints today; undecided if `POST /api/v1/evidence/validate` precedes/follows `POST /api/evidence` or gates `POST /api/proofs` | Member 1, Member 2, Member 3 | Define `create -> validate -> proof` or `validate -> create -> proof` pipeline and whether `valid === true` gates proof creation. |
| 9 | File upload storage & `evidenceReference` binding | Member 2 parses bytes in memory without Storage; `evidenceReference` is untrusted text; `storage.buckets` is empty | Member 3, Data Owner, Member 2, Member 4 | Keep metadata-only for MVP or provision private `evidence-files` bucket + `evidence_files` table + ownership check before binding uploads. |
| 10 | Error envelope, `403` vs `422` on missing `candidateId`, & idempotency replay | Member 2 lowercase codes, direct `422`, `409` on any key reuse; Member 1 uppercase codes, `{ data }`, `200` replay on matching digest | Member 1, Member 2, Member 4 | Keep `/api/v1/evidence/validat*` documented codes or agree a unified envelope; clarify missing `candidateId` status (`403` vs `400/422`) and replay behavior. |
| 11 | Absent Auth role default | Member 2 defaults absent `app_metadata.role` to `"unassigned"` (`403`); Member 1 defaults to `"candidate"` | Member 1, Member 2, Security Reviewer | Standardize on Member 2's fail-closed `"unassigned"` default (`403`). |

---

## 5. Related Handoff Documents

- **Member 3 Persistence Handoff (LOOP 4):** [docs/member-2-persistence-handoff.md](member-2-persistence-handoff.md)
- **Member 1 Crypto Handoff (LOOP 5):** [docs/member-2-crypto-handoff.md](member-2-crypto-handoff.md)
