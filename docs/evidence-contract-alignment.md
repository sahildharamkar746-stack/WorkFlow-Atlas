# Evidence API contract baseline

## Branch reconciliation

All three reported commit objects exist locally. `ff2783cc8dad72d9a931129000f419f0a5a70457` is an ancestor of `2b036115e65c49d806925e43cae486d1126deb28`; `2b03611` is the current local HEAD on `feature/evidence-validation`. The cached remote tracking ref is `origin/feature/evidence-validation` at `47390ea`, so the local branch contains four commits beyond that cached ref. Fetch from `https://github.com/sahildharamkar746-stack/WorkFlow-Atlas.git` failed with `Could not resolve host: github.com`. The remote's current branch tip cannot be verified.

This document uses **Confirmed** for behavior represented in the local code/types, **Proposed** for a recommended contract not yet implemented/approved, **Unverified** for unavailable runtime evidence, and **Blocked** where another owner or unavailable infrastructure must decide.

## Current shared types and compatibility

### `EvidenceSubmission`

| Field | Current type | Current behavior | Compatibility note |
| --- | --- | --- | --- |
| `schemaVersion` | `number` | Must equal `EVIDENCE_SCHEMA_VERSION` (`1`). | **Confirmed.** |
| `candidateId` | `string` | Must equal the authenticated Supabase user UUID; app role must be candidate. | **Confirmed in route.** Whether this UUID is the project-wide candidate ID is **Unverified**. |
| `event` | `EvidenceEvent` | Metadata fields are validated. | **Confirmed.** See event matrix below. |
| `file` | optional `EvidenceFileMetadata` | If present, actual multipart bytes must also be present and metadata must agree. | **Confirmed.** Actual bytes are not part of `EvidenceSubmission`. |

`EvidenceFileMetadata` is `{ fileName: string, contentType: string, sizeBytes: number }`. Actual bytes arrive as multipart field `file` and are represented internally as `UploadedEvidenceFile { fileName, contentType, bytes: Uint8Array }`.

### `EvidenceEvent`

| Field | Type | Current validation |
| --- | --- | --- |
| `id` | `string` | Non-empty string; no UUID check or text-length cap. |
| `persona` | `"genuine" \| "padded" \| "scripted"` | Must match one of the three values. |
| `eventType` | four string literals | Must match the declared union. |
| `title` | `string` | Non-empty; no per-field length cap. |
| `description` | `string` | Non-empty; no per-field length cap. |
| `timestamp` | `string` | Must satisfy JavaScript `Date.parse`; currently no explicit timezone or RFC3339 requirement. |
| `durationMinutes` | `number` | `Number.isInteger` and `>= 0`; no upper bound. |
| `source` | `"synthetic" \| "rings"` | Must match one of the declared values. |
| `evidenceReference` | `string` | Non-empty; no per-field length cap or storage ownership check. |

### Result types

| Field | `EvidenceValidationResult` | Shared `ValidationResult` |
| --- | --- | --- |
| `id` | optional `string` | absent |
| `actorId` | optional `string` | absent |
| `eventId` | required `string` | required `string` |
| `evidenceReference` | optional `string` | absent |
| `schemaVersion` | required `number` | absent |
| `validatorVersion` | required `string` | absent |
| `status` | shared `EvidenceStatus` | shared `EvidenceStatus` |
| `valid` | required `boolean` | absent |
| `issues` | required `ValidationIssue[]` (`field`, `code`, `message`) | absent |
| `confidence` | absent | required `number` |
| `reasons` | absent | required `string[]` |
| `createdAt` | required `string` | absent |

**Confirmed incompatibility:** the structures are not assignment-compatible. Their shared `status` type does not give them shared semantics. This validator emits only `validated` and `needs_review`; `validated` means metadata/file validation passed, not crypto verification or trusted credential status. `SentinelResult` is also not a substitute for either result.

## Decision matrix

Each row states current behavior, recommended final behavior, evidence/owner, and files to change if that proposal is adopted.

| Decision | Existing behavior | Proposed final behavior | Evidence and approval | Files required if proposal is adopted |
| --- | --- | --- | --- | --- |
| Event ID format | **Confirmed:** non-empty text; Postgres draft column is `event_id text`; no UUID check. | **Proposed:** keep as opaque text, not UUID. Set a 1–128 character bound to avoid unbounded identifiers. | Existing shared type and draft support text. Member 3 must approve the DB bound and any proof-ID mapping. | `lib/validation/evidence.ts`, `tests/evidence-validation.test.ts`, both evidence docs; SQL draft only after Member 3 approval. |
| Duration minimum/maximum | **Confirmed:** integer minutes, minimum 0, no domain maximum. `Number.isInteger` currently admits integers outside JS safe-integer range. | **Proposed:** minimum 0 and require `Number.isSafeInteger`; no business maximum until a domain owner supplies one. | Shared type says only `number`; no max policy found. Changing to safe integer is a numeric precision boundary; any business maximum needs project/domain owner approval. | `lib/validation/evidence.ts`, `tests/evidence-validation.test.ts`, API docs. |
| Timestamp | **Confirmed:** any non-empty string accepted by `Date.parse`, including some strings without explicit timezone. | **Proposed:** accept RFC3339 date-time with explicit `Z` or numeric offset; preserve the input offset in evidence metadata. Do not normalize bytes for hashing in this subsystem. | `EvidenceEvent.timestamp` is `string`. Member 1 must confirm how canonicalization treats offsets; project/domain owner should approve accepted syntax. | `lib/validation/evidence.ts`, tests, API docs. |
| Text lengths | **Confirmed:** `id`, title, description, and evidence reference only have non-empty checks; request limits are 64 KiB JSON and 11 MiB multipart. | **Proposed:** `event.id` 1–128, title 1–200, description 1–10,000, evidence reference 1–2,048 characters. | No shared limits exist. Member 3 must confirm storage/column limits; domain/product owner must approve user-facing limits. Until then current behavior remains authoritative. | `lib/validation/evidence.ts`, tests, API docs; SQL draft after Member 3 approval. |
| Candidate ID | **Confirmed:** required string, then exact equality with authenticated Supabase user UUID; role comes from `app_metadata`. | **Proposed:** document it as the authenticated subject UUID and reject non-UUID syntax explicitly. Do not accept a different candidate profile ID until a mapping exists. | Supabase user IDs are used in current route; no candidate profile table is in local checkout. Member 3 must confirm project-wide candidate ID/FK mapping. | `types/validation.ts` comment, `lib/validation/http.ts`, tests, docs; DB draft if identity FK changes. |
| JSON vs multipart | **Confirmed:** JSON without file is supported; JSON metadata without bytes is invalid. Multipart uses `submission` JSON and optional single `file`, with real bytes bounded in memory. | **Proposed/confirmed current contract:** retain JSON for metadata-only submissions; require multipart for actual files and compare optional declared metadata to actual upload. | Implemented route and tests. Member 4 should verify client form names and request encoding. | Docs only unless dashboard contract differs. |
| Result compatibility | **Confirmed:** API result is distinct from shared `ValidationResult`; no direct mapping exists. | **Proposed:** keep the API type separate. Map `eventId` directly only. Preserve `issues` structurally. Do not invent `confidence`; do not map status without accepting its metadata-only meaning. | Shared result has `confidence`/`reasons`, which API result lacks. Domain/Member 3 owner must approve any adapter. | Add a dedicated adapter/type and tests only after approval; avoid changing shared types without coordination. |
| Validation module path | **Confirmed:** `lib/validation/evidence.ts`, `lib/validation/http.ts`, `lib/validation/supabase.ts`; routes under `app/api/v1/evidence/...`. | **Proposed:** retain current paths and names (`validateEvidenceSubmission`, `EvidenceValidationService`). | Current implementation and tests import these paths. No move needed. | None. |
| Test runner | **Confirmed:** no package manifest or test script; Node 26 built-in `node:test` works with TS stripping. | **Proposed:** retain `node --experimental-strip-types --test tests/*.test.ts` until project establishes a shared package/test configuration. | Exact command runs the current suite. No project-wide test runner config exists locally. | `package.json` only if a project owner later standardizes tooling. |
| API error mapping | **Confirmed:** see status table below. Validation failures are result bodies with 422, not `{error}` bodies. | **Proposed:** freeze current codes/statuses; avoid changing error envelopes without Member 4 coordination. | Directly represented by `lib/validation/http.ts` and route tests. | Docs/tests when changes are coordinated; handler only if behavior changes. |

The above proposals are not silently treated as implemented decisions. Current code remains the behavior until any required review and code changes are completed.

## Request/response baseline

### Request

JSON metadata-only form:

```json
{
  "schemaVersion": 1,
  "candidateId": "<authenticated Supabase user UUID>",
  "event": {
    "id": "event-123",
    "persona": "genuine",
    "eventType": "task_completed",
    "title": "Completed review",
    "description": "Reviewed a workflow issue.",
    "timestamp": "2026-12-28T12:00:00Z",
    "durationMinutes": 25,
    "source": "rings",
    "evidenceReference": "<reference defined by evidence storage owner>"
  }
}
```

For an upload, send the same JSON in multipart field `submission` and the raw file in multipart field `file`. Optional `submission.file` metadata must match actual filename, MIME, and byte count. Maximum actual file size is 10 MiB; request bounds are 64 KiB for JSON and 11 MiB for multipart.

### Result

Persisted POST responses have `id`, `actorId`, `eventId`, optional `evidenceReference`, `schemaVersion`, `validatorVersion`, `status`, `valid`, `issues`, and `createdAt`. Current runtime type marks `id`, `actorId`, and `evidenceReference` optional because it also represents the pre-persistence service result. Current response `schemaVersion` is the validator’s supported version, not an echo of an unsupported submitted value. Both are **Confirmed** implementation details; a separate persisted response type and separate submitted-version field are **Proposed** and require a coordinated contract revision.

## Error codes and HTTP statuses

| Status | Current codes / behavior |
| --- | --- |
| 201 | Valid metadata/file result body (`EvidenceValidationResult`). |
| 400 | `invalid_idempotency_key`, `invalid_json`, `invalid_multipart`, `invalid_body`, `invalid_validation_id`. |
| 401 | `unauthorized` for missing, invalid, or expired bearer token. Supabase Auth validates token expiry. |
| 403 | `forbidden_role`, `forbidden_candidate`. |
| 404 | `not_found` for unavailable/other-owner validation ID. |
| 405 | `method_not_allowed` in the handler factory for non-POST calls; mounted route exports POST only. |
| 409 | `duplicate_submission` for the unique idempotency conflict. |
| 413 | `request_too_large`. |
| 415 | `unsupported_content_type`. |
| 422 | Validation result body with `valid: false`, status `needs_review`, structured issues. Not an `error` envelope. Persistence must be available for a persisted 422 result. |
| 503 | `auth_unavailable`, `persistence_failed`, `persistence_unavailable`, `server_misconfigured`. |

## Persistence boundary

**Confirmed code:** POST derives `actor_id` from authenticated context and writes through a server-only service-role key. GET uses the caller JWT and anon key and filters by result ID and actor ID. The draft table is `evidence_validation_results`, with `event_id` and `evidence_reference` as text and a unique `(actor_id, idempotency_key)` constraint.

**Blocked on Member 3:** approve table and column names, candidate FK choice, evidence FK target, status/reason representation, indexes, RLS, and service-role grants before activation. The draft currently references `auth.users(id)`; no evidence-object table exists in the local checkout. No migration is applied and no live Postgres/RLS verification is claimed.

## Crypto integration boundary

This API can validate the schema and file bytes, but it does not currently receive a `ProofRecord` in `EvidenceSubmission`, retain uploaded bytes, or guarantee that client-supplied `evidenceReference` is immutable or points to those bytes.

**Proposed adapter input:** schema version, the unchanged validated `EvidenceEvent`, the actual `UploadedEvidenceFile` bytes during the request (or a durable storage object reference once storage provides one), and the corresponding shared `ProofRecord` if verification requires it. The exact canonical evidence structure, whether candidate ID/file metadata are hash inputs, serialization, normalization, and `ProofRecord.evidenceIds` mapping are **Blocked on Member 1**.

**Proposed adapter output:** typed `verified`/`invalid`/`unavailable` outcome, stable failure code, and retryability. Member 1 must approve the exact type and whether hash/signature/public-key values are returned or merely consumed. Member 2 must not calculate or verify them.

Metadata/file validation occurs first. Crypto verification, once specified, belongs after these checks and before any downstream trust decision. Its result must remain separate from `EvidenceValidationResult.status`; API `validated` is not a crypto result. File bytes are currently only available in memory for the duration of the request. An immutable, verifiable file reference and storage binding are **Blocked on the evidence-storage owner**.

## Test evidence and gaps

The local command is:

```sh
node --experimental-strip-types --test tests/*.test.ts
```

At this contract review, it reports **16 passed, 0 failed**. It covers current validator behavior, file signatures/basic structures, auth/role and candidate checks, duplicate conflicts, persistence error paths, and route shapes with mocked Supabase responses.

**Unverified:** live Supabase Auth expiration/role claims, real PostgREST schema, database uniqueness under concurrent requests, RLS cross-user isolation, evidence-reference ownership, and crypto integration. No Member 1/Member 3 branch changes are available in this local checkout to verify those contracts.
