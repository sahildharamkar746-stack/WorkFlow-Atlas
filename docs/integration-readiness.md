# Evidence integration readiness

This document records the compatibility review of Member 1's `3fdff07` implementation and the accessible Member 2 implementation at `47390ea`. Member 2's supplied review describes `a55f3eb`, which was unavailable locally and through GitHub during this review. Findings from that review are labeled as supplied below. Proposed decisions remain subject to team agreement.

## Current responsibilities

| Endpoint | Owner | Behavior in inspected code |
| --- | --- | --- |
| `POST /api/evidence` | Member 1 | Accepts a flat evidence creation request and returns `201` with `{ data: EvidenceEvent }`. The server assigns the ID. |
| `GET /api/evidence` | Member 1 | Lists stored events with `limit` and `offset`. Returns `{ data, pagination: { limit, offset, total } }`. |
| `GET /api/evidence/{id}` | Member 1 | Retrieves a stored event by UUID. Returns `{ data: EvidenceEvent }` or `404` if absent. |
| `POST /api/v1/evidence/validate` | Member 2 | Accepts a versioned submission with candidate ID, nested event, and optional file metadata. Returns a persisted `EvidenceValidationResult` directly with `201` for valid metadata or `422` for validation issues when its database dependency is available. |

Member 1's routes return `EvidenceApiError` under `error` for invalid requests, missing records, and persistence failures. Member 2's validation route has its own HTTP contract, including an authenticated request and an idempotency key in the inspected version. Its `422` response contains a validation result, which clients should handle separately from an HTTP error envelope. The supplied review describes the scope of `validated` as metadata and file checks.

The inspected validation endpoint does not create an `evidence_events` record. The sequence for creating an event and submitting it for validation remains undecided.

## Compatibility findings from inspected code

The following findings describe the accessible `47390ea` implementation. They have not been independently verified against `a55f3eb`.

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

## Evidence submission relationship

In the inspected types, `EvidenceEvent` describes the shared event fields. Member 1's `CreateEvidenceRequest` omits `id`, and creation returns the event under `data` with a generated ID. Member 2's `EvidenceSubmission` wraps an `EvidenceEvent` with `schemaVersion` and `candidateId`, with optional file metadata in the inspected version. Member 2's supplied review confirms the wrapper relationship.

The supplied review describes `evidenceReference` as a client-supplied string. It does not establish an association with a stored file. The creation request has no candidate field or file bytes.

## Evidence ID mapping

**Proposed handoff requiring team approval** — use `data.id` from `POST /api/evidence` as `event.id` in the validation submission. Member 1 generates a UUID and its retrieval route expects a UUID. The inspected Member 2 validator accepts any nonempty event ID.

The team still needs to decide whether validation must refer to an existing event, how candidate association is represented, and how to handle missing or mismatched IDs. No cross-endpoint mapping is established by the current contracts.

## Validation response differences

The inspected shared `ValidationResult` has `eventId`, `status`, `confidence`, and `reasons`. The API's `EvidenceValidationResult` has `eventId`, `status`, `valid`, `issues`, `schemaVersion`, `validatorVersion`, and `createdAt`, with optional `id`, `actorId`, and `evidenceReference`. The supplied review confirms these result types differ.

The API result provides structured issues with field, code, and message. It does not provide the shared result's `confidence` or `reasons` fields. Clients should not substitute one type for the other. Member 2's supplied review states that `validated` means metadata and file checks passed. Any future conversion between result types needs an agreed mapping.

## Multipart handling

Member 2's supplied review reports that actual file bytes arrive through multipart data. The accessible `47390ea` documentation describes JSON and optional file metadata. The newer multipart implementation could not be inspected.

Confirm the multipart field names, how the submission is encoded, whether a file is optional, accepted media types and byte limits, and error responses with Member 2. The exact field names and current limits are unverified. Also confirm how uploaded bytes are associated with `evidenceReference` and which component owns the stored file lifecycle. Member 1's current creation endpoint accepts JSON only.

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

## Member 3 dependencies

Member 1's migration creates `evidence_events` with a UUID primary key and the fields in the creation request. It has no candidate association. Member 2's documentation proposes an additive `evidence_validation_results` table with a text `event_id` and an actor reference. Its proposal is not an approved Member 3 schema.

Member 3's final proposal was not available in the reviewed branches. Before any schema work, obtain Member 3's decision on the table shape, event ID type and relationship, candidate association, and ownership of validation history. Confirm whether the proposed text ID should reference the UUID in `evidence_events` or serve a different purpose. Do not apply the proposal or alter the existing migration until the owners agree.

Also confirm which fields identify stored file objects, how they relate to `evidenceReference`, and who owns file and validation-record lifecycle decisions. No storage schema or relationship is assumed here.

## Proposed handoff

The following sequence requires team approval.

1. Create an event with Member 1's JSON API and receive the stored event and its UUID.
2. Use that event in Member 2's validation submission with the agreed candidate association and schema version.
3. Submit the event and any file using the multipart contract confirmed by Member 2.
4. Handle the validation result and HTTP errors according to the agreed response contract.
5. Confirm the relationship between stored events, files, and validation results with Member 3.

This sequence leaves open how to handle a stored event when validation fails or a submission is retried. Resolve those cases before adopting the handoff.

## Integration checklist

- [ ] Obtain access to `a55f3eb` or a newer agreed commit and verify the supplied review against the implementation.
- [ ] Agree on event ID mapping, candidate association, accepted values, and retry behavior.
- [ ] Confirm multipart field names, encoding, limits, file association, and error responses with Member 2.
- [ ] Agree how clients handle each response type and validation status.
- [ ] Obtain Member 3's approval for the schema and persistence relationships.
- [ ] Coordinate validation module names and imports, and reconcile test runners and TypeScript settings.
- [ ] Verify creation, retrieval, validation responses, and the agreed persistence relationship with synthetic data.
- [ ] Run TypeScript checks, combined tests, and the production build before integration into `main`.
