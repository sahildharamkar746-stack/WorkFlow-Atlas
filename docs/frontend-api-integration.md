# Frontend API integration handoff

## Status and evidence

Frontend baseline: `integration/frontend-reconciliation` at `b27fdde2e291ce315a144edd56ccd2dfe43c92a1`.

The frontend reads below were inspected in the fetched backend refs `feature/crypto-integration` at `a979f22`, `feature/evidence-validation` at `47390ea`, and `feature/database-schema` at `5699131`. These are implementation observations, not direct sign-off from the members or confirmation that the refs are deployed together. No direct confirmation from Members 1, 2, or 3 is recorded here.

Live evidence reads remain disabled by default (`NEXT_PUBLIC_EVIDENCE_API_READS=false`). The frontend branch contains no backend route handlers.

## Current frontend behavior and expectations

The evidence API client is read-only. Candidate Dashboard and Evidence Passport call the list endpoint only when the flag is exactly `true`. The list request uses `limit=100&offset=0`. Evidence Passport can request one event by ID when the user selects “Fetch details.” The client sends no authentication header today.

The frontend domain event shape is `EvidenceEvent`: `id`, `persona`, `eventType`, `title`, `description`, `timestamp`, `durationMinutes`, `source`, and `evidenceReference`. The current runtime parser requires these fields and an integer duration, but does not enforce a UUID ID, a positive duration, or the backend's text-length limits.

### Evidence list

**Observed Member 1 contract at `a979f22`:** `GET /api/evidence` accepts optional `limit` and `offset`. Defaults are 50 and 0; limit is 1–100. A successful response is HTTP 200:

```json
{
  "data": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "persona": "genuine",
      "eventType": "task_completed",
      "title": "Completed task",
      "description": "Finished the weekly report",
      "timestamp": "2026-12-27T10:00:00.000Z",
      "durationMinutes": 30,
      "source": "synthetic",
      "evidenceReference": "report-1"
    }
  ],
  "pagination": { "limit": 100, "offset": 0, "total": 1 }
}
```

The list is ordered by timestamp descending, then ID descending. `total` is the count before pagination. A page beyond the end returns an empty array. The frontend expects the `data` array and numeric pagination fields and rejects malformed envelopes.

**Authorization status:** the inspected handler does not authenticate or scope results. This is not safe for real candidate data. A future live contract must define how the authenticated candidate is selected and enforce that scope server-side for both returned records and `total`. Whether scope comes from the session or a query parameter is not agreed; the frontend must not invent it.

### Evidence detail

**Observed Member 1 contract at `a979f22`:** `GET /api/evidence/{id}` expects a UUID and returns HTTP 200 `{ "data": EvidenceEvent }`. An absent ID returns HTTP 404 with the existing error envelope. The inspected detail handler does not authenticate or check candidate ownership.

The frontend expects the wrapped `data` object. Before live use, the backend must verify ownership for the requested ID. An unauthorized record must not be returned. The response status and whether an out-of-scope ID is represented as 403 or as a scope-safe 404 remain unconfirmed.

### Errors and authorization failures

**Observed Member 1 read/create error convention:** `{ "error": { "code", "message", "issues?" } }`. Inspected codes are `INVALID_REQUEST`, `NOT_FOUND`, and `INTERNAL_ERROR`, corresponding to 400, 404, and 500. The frontend parser currently recognizes only those codes. It preserves HTTP status but maps an unrecognized error envelope to a generic `HTTP_ERROR`.

The current read API has no observed 401 or 403 behavior because it has no authentication or ownership checks. For an authenticated contract, 401 for missing/invalid session and 403 for an authenticated but unauthorized request are reasonable **proposals**, not confirmed behavior. Confirm status codes, error codes, envelope, and any non-enumerating 404 behavior with Member 1 before changing the frontend parser. Do not expose database or service-role errors to the client.

### Loading, empty, and error behavior

- Flag off: no list request; use clearly labeled synthetic demo events.
- Flag on, request pending: show loading state and no demo events.
- Successful non-empty response: show API events. Do not attach synthetic validation, Sentinel, skill, or proof results to them.
- Successful empty response: show the empty state; do not substitute demo rows.
- List request failure: show the error and clearly labeled synthetic fallback. If authenticated reads are later added, decide explicitly whether 401/403 should suppress demo fallback in the deployed environment.
- Detail request: show loading and then the event or an inline error. Detail requests are not made in demo mode.

## Authentication, ownership, and disclosure

**Observed:** Member 1's inspected evidence routes use a server-side Supabase service-role client but do not validate an end-user session. The `evidence_events` migration has no `candidate_id` or actor column. A server-only service-role key does not provide candidate ownership by itself.

**Frontend requirement/proposal:** do not enable live reads for real data until an agreed auth mechanism supplies the identity and the server applies ownership checks to list, detail, and any employer read. Client-side filtering is not authorization. Keep service-role credentials server-side.

**Disclosure:** no disclosure GET contract or server enforcement is present in the inspected refs. The candidate disclosure editor is a local preview; employer data is a synthetic disclosed snapshot. Before employer data can become live, define the disclosure model, consent lifecycle, allowed fields, and server-side filtering. No disclosure endpoint or response shape is assumed here.

## Member 2: evidence validation contract and compatibility

**Observed at `feature/evidence-validation@47390ea`:** `POST /api/v1/evidence/validate` is separate from evidence creation/listing. It accepts JSON with `schemaVersion`, `candidateId`, a nested full `event`, optional file metadata, an `Authorization: Bearer ...` header, and a UUID `Idempotency-Key`. The route checks `candidateId` against the Supabase Auth user ID. It returns a direct `EvidenceValidationResult` with HTTP 201 when valid and HTTP 422 when validation issues exist. The 422 body is a result object, not `{ error: ... }`. Other observed responses include 400, 401, 403, 409, 413, and 503 with validation-specific lower-case error codes.

The inspected handler validates file metadata only. It does not establish that file bytes were uploaded or scanned. Do not assume multipart handling from this ref.

**Compatibility gaps requiring Member 2 confirmation:**

- Member 1 creation accepts a flat request without `id` and generates a UUID. Member 2 validation accepts a nested full `EvidenceEvent`; its metadata validator accepts any non-empty text ID. The event creation/validation order and required ID relationship are undecided.
- Member 1 creation requires duration >= 1. Member 2 accepts non-negative integers and has no matching upper bound.
- Member 1 requires a timezone-qualified ISO datetime and trims/enforces text limits. Member 2's inspected validator uses `Date.parse` and non-empty checks without those same length rules.
- Shared `ValidationResult` includes `confidence` and `reasons`. `EvidenceValidationResult` instead includes `valid`, `issues`, `schemaVersion`, and `validatorVersion`; it does not include confidence or reasons. Do not cast one to the other or infer a conversion.
- Shared `EvidenceStatus` includes `suspicious`; the inspected validation result uses `validated` or `needs_review`.
- Member 2's validation persistence code targets `evidence_validation_results`, while its documentation says the migration is pending Member 3 schema review. Persistence against a deployed schema is not confirmed by the mocked route tests.

The frontend has no validation client. Keep validation UI synthetic/unavailable until Member 2 confirms the versioned request, response, ownership, retry, and persistence contract and the shared owners agree on mappings.

## Member 3: schema and persistence

The current inspected `feature/database-schema@5699131` contains database decision and infrastructure-verification documentation; it does not contain an approved ownership or validation-result migration. The Member 1 migration inspected at `a979f22` creates `evidence_events` with UUID ID and event fields, but no candidate ownership. Member 3's decision register labels candidate ownership, validation persistence, file associations, RLS, and migration rollout as pending decisions/recommendations.

**Confirmation needed from Member 3:** authoritative table/column definitions, candidate and actor identity relationship, ID type and foreign-key behavior, validation-result persistence, file metadata/object association, RLS, and rollout status. Do not change shared types or write a frontend assumption into the schema.

## Screen-to-backend mapping

| Screen | Current state | Backend capability needed before live use |
| --- | --- | --- |
| Candidate dashboard | Candidate evidence feed can show API event rows behind the disabled flag; profile, skills, validation, Sentinel, and proof remain synthetic or unavailable. | Authenticated candidate-scoped list response and agreed 401/403 handling. |
| Evidence passport | Same list feed; detail GET is available behind the flag. Verification is “Not run.” | Candidate-scoped list/detail and stable response/error contract; separate validation/proof contracts before those signals become live. |
| Employer disclosure | Synthetic disclosed snapshot; candidate controls are local only. | Explicit disclosure/consent API and server-enforced employer field filtering. The unscoped list must not serve this screen. |
| Reviewer queue | Synthetic queue and local-only decisions. | Confirmed review list/decision APIs, reviewer authorization, persistence and conflict semantics. None are present in the inspected refs. |
| Proof verification | Synthetic references; cryptographic verification is “Not run.” | Member 1's confirmed verifier request/response, trust model, authorization, and failure semantics. No verifier API is present in the inspected refs. |

## Required frontend changes after backend agreement

1. Add the agreed session/auth mechanism to evidence reads; keep the flag false until ownership enforcement is deployed and tested.
2. Update runtime parsers and error mapping for confirmed auth/authorization responses. Preserve status and safe user-facing messages.
3. Align event validation constraints and identifier expectations with the agreed shared contract; change shared types only through owner agreement.
4. Add API clients for validation, disclosure, reviews, or proof only after their owners confirm contracts.
5. Replace synthetic screen data only for capabilities with enforced authorization and stable persistence.

## Recommended integration tests

- List: default and explicit pagination, maximum limit, ordering, total count, empty page, malformed envelope, and backend error.
- Ownership: candidate A cannot list or retrieve candidate B's event; totals are scoped; unknown and unauthorized detail behavior matches the agreed policy.
- Authentication: missing, expired, and valid session paths, including no service-role secret in browser output.
- Disclosure: denied fields never appear in employer responses; consent changes take effect according to the agreed lifecycle.
- Validation: create-to-validate ID mapping, duration/timestamp/text boundary cases, 201 and persisted 422 response parsing, idempotent retry, duplicate key, and persistence unavailable.
- Screens: disabled flag makes no API request; loading, empty, and error states are distinct; synthetic validation/proof data is never attached to API event rows.
- Proof/review: authorization and persistence tests once those contracts exist.

## Confirmation record

No direct member confirmations are recorded yet. The contracts above are labeled as observed implementation evidence or proposals. Before any live integration, request explicit confirmation from Member 2 for validation behavior, Member 3 for schema/persistence, and Member 1 for evidence read ownership and cryptographic verification. No shared contract was changed for this handoff.
