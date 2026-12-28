# Frontend API integration status

## Current checkout

The frontend branch does not contain API route handlers. `app/api` is a placeholder. Its shared `types/evidence.ts` defines the evidence domain model, but not the API response envelopes. The request/response shapes below were inspected from Member 1's remote branch.

For contract inspection only, the remote `feature/crypto-integration` ref was read without checking it out. At inspected commit `a979f22`, Member 1's evidence API contract is:

| Endpoint | Request | Success response |
| --- | --- | --- |
| `POST /api/evidence` | Flat `CreateEvidenceRequest` (`EvidenceEvent` without `id`) | HTTP 201, `{ data: EvidenceEvent }`; server creates the ID |
| `GET /api/evidence?limit=50&offset=0` | Optional pagination query | `{ data: EvidenceEvent[], pagination: { limit, offset, total } }` |
| `GET /api/evidence/{id}` | UUID path parameter | `{ data: EvidenceEvent }` |

Errors use `{ error: { code, message, issues? } }` with `INVALID_REQUEST`, `NOT_FOUND`, or `INTERNAL_ERROR`.

## Access-control dependency

The inspected backend README says the evidence API does not implement authentication or authorization. The repository uses a server-side Supabase service-role key, and the list handler does not scope records by candidate. The key must stay server-side, but keeping it server-side does not make the returned list candidate-scoped.

Candidate overview and Evidence Passport have a GET-only client adapter for the list and detail endpoints. It is gated by `NEXT_PUBLIC_EVIDENCE_API_READS` and defaults to `false`. When disabled or when a request fails, the UI uses its clearly labeled synthetic fallback; successful empty responses show an empty state. Live event rows do not inherit demo validation or Sentinel results.

The gate is only a frontend opt-in, not access control. Because the inspected backend does not scope GET results by candidate, enable it only against an isolated, synthetic single-candidate backend. Do not enable it for real candidate data until Member 1 adds authenticated ownership and disclosure filtering. The employer, reviewer, and proof pages remain on synthetic data and do not call the unscoped evidence list. No POST request is made.

Before enabling evidence API reads or writes, Member 1 needs to provide an authenticated, candidate-scoped contract, including how employer reads are restricted to explicitly disclosed fields. Confirm the API origin and auth/session mechanism at that point. The evidence-create UI also needs an agreed identity and authorization model before it can submit candidate records.

## Other backend dependencies

These endpoints were listed as proposed but are not present in the inspected remote refs:

- `GET /api/reviews`
- `POST /api/reviews`
- `GET /api/disclosures`
- `GET /api/proofs/{id}/status`

The reviewer decisions, employer disclosure snapshot, and proof status remain local/synthetic demos. Cryptographic verification remains displayed as “Not run.” No frontend verification logic or service-role credential was added.

The separate `feature/evidence-validation` ref contains `POST /api/v1/evidence/validate`, which accepts a versioned `EvidenceSubmission` and returns an `EvidenceValidationResult`. It does not replace evidence creation/listing, and the inspected integration notes leave the relationship between event creation, candidate identity, and validation to team agreement. It is not wired into this frontend.

## Required follow-up from Member 1

1. Add/merge backend route handlers into the integration environment and specify its origin.
2. Define authentication, candidate ownership, and employer disclosure enforcement for evidence reads/writes.
3. Publish the agreed review, disclosure, and proof-status request/response/error types before frontend calls are added.
4. Define review decision persistence semantics, including valid decisions and conflict/error responses.
5. Coordinate shared contract changes before the frontend consumes them; this branch has not modified `types/`, `lib/`, or `supabase/`.

## Verification notes

`npm test` runs the frontend evidence API envelope/client tests with Node's built-in test runner; no test dependency was added. Backend route integration itself cannot be exercised on this checkout because the route handlers are not present. The separate remote backend branch uses Vitest, so the integration branch will need a coordinated test-script decision when the branches are combined.
