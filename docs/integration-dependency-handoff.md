# Integration dependencies and handoff

## Scope and evidence

This document consolidates the available branch documentation and the current evidence API. It is a coordination record, not approval to deploy or merge. No combined runtime or live database was tested for this assessment.

| Source | Inspected revision | Scope |
| --- | --- | --- |
| `feature/crypto-integration` | `019e765` | Evidence API, persistence mapping and local handoff documents |
| `feature/evidence-validation` | `47390ea` | Validation contract, implementation and proposal |
| `feature/database-schema` | `5699131` | Schema decision register and infrastructure verification plan |
| `integration/frontend-reconciliation` | `ccd1fc6` | Published frontend integration handoff |

These are separate revisions. The frontend handoff cites an earlier frontend baseline. A published branch or proposal does not establish that the components are deployed together. Reconfirm the revisions when recording team decisions.

## Confirmed interfaces in the inspected sources

| Owner | Interface | Observed contract |
| --- | --- | --- |
| Member 1 | `POST /api/evidence` | Flat `CreateEvidenceRequest` without `id`; returns HTTP 201 with `{ data: EvidenceEvent }` and a generated UUID. |
| Member 1 | `GET /api/evidence` | Optional `limit` and `offset`; returns `{ data, pagination: { limit, offset, total } }`. Defaults are 50 and 0. |
| Member 1 | `GET /api/evidence/{id}` | UUID lookup; returns `{ data: EvidenceEvent }` or 404 for a missing event. |
| Member 2 | `POST /api/v1/evidence/validate` | Versioned `EvidenceSubmission` with `candidateId`, a full nested event and optional file metadata in the inspected version. Returns a direct `EvidenceValidationResult` on 201 or 422. |
| Member 4 | Candidate dashboard and Evidence Passport | Read-only list/detail client behind a disabled-by-default flag. The frontend handoff describes synthetic fallback and distinct loading, empty and error states. |

Member 1's errors use `{ error: { code, message, issues? } }` with `INVALID_REQUEST`, `NOT_FOUND` or `INTERNAL_ERROR`. Member 2 documents separate error responses and a 422 validation result. `EvidenceValidationResult` includes `valid`, `issues` and version fields. Shared `ValidationResult` includes `confidence` and `reasons`; no conversion between the types is established.

The inspected validation version describes JSON and file metadata. A supplied later review reported multipart bytes, but that revision was unavailable in the inspected branch. Confirm the current request encoding and file fields with Member 2. A metadata result alone does not establish a stored file relationship.

## Open decisions and owners

| Dependency | Owner | Decision needed |
| --- | --- | --- |
| Event creation and validation | Members 1 and 2 | Agree when to create the event, whether validation references the generated UUID, and how to handle unresolved IDs or failed attempts. The create-then-validate handoff remains proposed. |
| Accepted values | Members 1 and 2 | Align duration bounds, timestamp format and text limits. The inspected validator permits zero duration and nonempty text IDs, while creation requires a positive duration and generates UUIDs. |
| Validation results | Member 2 with Member 1 | Confirm status and issue mapping, version meaning, retry/idempotency semantics and retention of incomplete attempts. Keep the direct 422 result distinct from an error envelope. |
| Ownership and history | Members 1 and 3 | Agree candidate versus actor fields, legacy exceptions and optional candidate filtering. The current creation contract has no ownership fields and listing is unfiltered. Proposed filters must cover page, count and fallback count together. |
| Files and retention | Member 3 with Members 1 and 2 | Decide file cardinality, sharing, removal, supersession and any validation-attempt links. `evidenceReference` is text and is not a registered-file identifier. |
| Frontend integration | Member 4 with the API owners | Confirm the combined API origin and response contracts. Keep live reads disabled for real candidate data until the separately required ownership and disclosure decisions are resolved. Agree error behavior and replace synthetic screens only when corresponding APIs are available. |
| Infrastructure and rollout | Member 3 and infrastructure owners | Verify snapshot/change capture, durable replay, retention, object lifecycle and rollback in an approved isolated environment before relying on the proposed migration plan. No capability is verified by this document. |
| Independent infrastructure security checkpoint | Unassigned | Remains pending an independently qualified reviewer. No security claims or approval are recorded here. |

## Branch and integration dependencies

- The backend branch contains evidence create/list/detail routes and shared API types. Member 2's branch independently adds validation and a different `lib/validation/evidence.ts`. Coordinate module names and imports before combining them.
- Member 3's branch contains proposed schema and verification documentation. The proposed ownership columns, file records and validation relationships require decisions and coordinated application mappings. Preserve existing UUIDs and reference strings.
- The frontend reconciliation handoff describes a read-only client and synthetic employer, reviewer and proof-status views. Review, disclosure and proof-status endpoints remain proposed dependencies in the inspected sources. No live integration for those screens is established here.
- Combining the branches requires agreement on shared types, TypeScript import conventions and test runners. Member 1 uses Vitest, while the inspected Member 2 and frontend notes describe Node test-runner usage. No combined test result is recorded by this handoff.

## Proposed handoff sequence

1. Members 1 and 2 record the event identity, accepted values, validation request and response contract, and retry decisions. Member 3 records the corresponding persistence and lifecycle decisions.
2. The API owners coordinate module names and additive contract changes. Confirm the implementation and migration order with the database owner before enforcing new fields.
3. Member 4 aligns clients with the agreed interfaces, including result versus error handling and empty states. Retain labeled synthetic data for capabilities without an agreed live API.
4. After the separate approvals and infrastructure evidence are available, verify the combined flow with synthetic data, including pagination, validation failures, retries and rollback reconciliation.
5. Record the exact combined revision, test results, unresolved exceptions and responsible owners before requesting integration approval.

## Documentation gaps and outstanding blockers

- No single agreed create-to-validate sequence, ID mapping or multipart contract is recorded. The older validation example also omits the required `candidateId`.
- No approved persistence contract links validation attempts, stored files and evidence events. The proposed schema and the inspected validation proposal use different event-ID and issue-column representations.
- Candidate history, disclosure, review decisions and proof-status APIs lack confirmed combined contracts. The frontend handoff describes their current demo or unavailable states.
- The infrastructure plan requires measured retention, capture continuity, replay recovery and object-lifecycle evidence. Those capabilities and the rollback path remain unverified.
- The independent infrastructure security checkpoint remains unassigned. Migration and integration approvals are not recorded in this document.
