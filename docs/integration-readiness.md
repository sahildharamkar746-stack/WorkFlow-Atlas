# Evidence integration readiness

This document records the compatibility review of Member 1's `3fdff07` implementation and Member 2's `feature/evidence-validation` at `47390ea`. It describes the implementations as reviewed. Proposed decisions remain subject to team agreement.

## Current responsibilities

| Endpoint | Owner | Current behavior |
| --- | --- | --- |
| `POST /api/evidence` | Member 1 | Accepts a flat evidence creation request and returns `201` with `{ data: EvidenceEvent }`. The server assigns the ID. |
| `GET /api/evidence` | Member 1 | Lists stored events with `limit` and `offset`. Returns `{ data, pagination: { limit, offset, total } }`. |
| `GET /api/evidence/{id}` | Member 1 | Retrieves a stored event by UUID. Returns `{ data: EvidenceEvent }` or `404` if absent. |
| `POST /api/v1/evidence/validate` | Member 2 | Accepts a versioned submission with candidate ID, nested event, and optional file metadata. Returns a persisted `EvidenceValidationResult` directly with `201` for valid metadata or `422` for validation issues when its database dependency is available. |

Member 1's routes return `EvidenceApiError` under `error` for invalid requests, missing records, and persistence failures. Member 2's validation route has its own HTTP contract, including an authenticated request and an idempotency key. Its `422` response contains a validation result, which clients should handle separately from an HTTP error envelope. Validation results describe metadata validation only.

The validation endpoint does not create an `evidence_events` record. The sequence for creating an event and submitting it for validation remains undecided.

## Confirmed compatibility findings

| Area | Finding |
| --- | --- |
| Shared event type | `types/evidence.ts` is identical on the reviewed branches. Persona, event type, and source values match. |
| Request shape | Member 1 accepts a flat `CreateEvidenceRequest` without `id`. Member 2 accepts `schemaVersion`, `candidateId`, `event` including `id`, and optional `file` metadata. Member 1's strict creation schema rejects the wrapper and additional fields. |
| Event IDs | Member 1 generates UUIDs and requires UUIDs for retrieval. Member 2's metadata validator accepts any nonempty string, such as `evt-1`. |
| Duration | Member 1 requires an integer from 1 through 2147483647. Member 2's metadata validator accepts nonnegative integers and does not apply that upper bound. |
| Timestamp | Member 1 requires an ISO datetime with a timezone. Member 2 checks whether `Date.parse` accepts the value. Member 1 returns timestamps normalized to UTC. |
| Text fields | Member 1 trims title, description, and reference and enforces maximum lengths of 200, 4000, and 2048. Member 2 checks for nonempty text without those length limits. |
| File metadata | Member 2 accepts optional metadata for PDF, JPEG, PNG, or plain text up to 10 MiB. Member 1's creation request has no file metadata field. |
| Result shape | Member 1 wraps events in `data` and uses `error` for failures. Member 2 returns `EvidenceValidationResult` with `valid`, `status`, version fields, and structured `issues`. A metadata result is not an evidence creation response. |
| Module path | Both branches add `lib/validation/evidence.ts` with different exports. Combining them requires a coordinated path decision. |
| Test and TypeScript setup | Member 1 uses Vitest and extensionless imports. Member 2's tests use `node:test` and its imports include `.ts` extensions. The combined test runner and TypeScript settings need verification. |

Member 2's example in `docs/evidence-validation.md` omits `candidateId`, although the submission contract and accompanying text require it. Include it in the example when the owners update that documentation.

## Proposed module ownership

| Proposed path | Owner | Responsibility |
| --- | --- | --- |
| `lib/validation/evidence-creation.ts` | Member 1 | Creation request schema, ID validation, and pagination input validation. |
| `lib/validation/evidence-metadata.ts` | Member 2 | Versioned submission metadata validation and validation result construction. |

These are proposed names. Both branches still use `lib/validation/evidence.ts` at the reviewed commits. Coordinate import and test updates with both owners before renaming either module.

## API decisions for team agreement

1. **Event identity** — Decide when the server assigns the event UUID and whether the validation submission must reference an existing stored event. Define how to handle a supplied ID that does not match a stored event.
2. **Candidate association** — Agree how a candidate relates to a stored evidence event and which API owns that association. The current creation request and table have no candidate field.
3. **Validation sequence** — Decide whether clients create an event before calling the validation endpoint or whether a future coordinated workflow should combine those steps. The existing endpoints perform separate operations.
4. **Accepted values** — Agree on duration bounds, timestamp format, text length limits, and normalization rules. Define how metadata validation handles values that creation would reject.
5. **Versioning and responses** — Agree on how schema versions evolve, which responses clients should handle for each endpoint, and how validation issues map to creation errors if needed. Preserve the distinct response shapes until an agreed contract changes them.
6. **Retry behavior** — Confirm how the validation endpoint's idempotency key is used across retries and whether creation needs a separate retry contract.

No shared types or endpoint behavior are changed by this document.

## Database dependencies

Member 1's migration creates `evidence_events` with a UUID primary key and the fields in the creation request. It has no candidate association. Member 2's documentation proposes an additive `evidence_validation_results` table with a text `event_id` and an actor reference. Its proposal is not an approved Member 3 schema.

Member 3's final proposal was not available in the reviewed branches. Before any schema work, obtain Member 3's decision on the table shape, event ID type and relationship, candidate association, and ownership of validation history. Confirm whether the proposed text ID should reference the UUID in `evidence_events` or serve a different purpose. Do not apply the proposal or alter the existing migration until the owners agree.

## Integration checkpoint

After agreement, coordinate the module names and imports, reconcile the test runners, and check the combined TypeScript configuration. Verify creation, retrieval, validation responses, and the agreed persistence relationship with synthetic data. Run TypeScript checks, the combined tests, and the production build before considering the branch ready for integration into `main`.
