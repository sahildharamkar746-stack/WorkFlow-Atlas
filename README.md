# WorkFlow-Atlas

The backend provides a Next.js App Router API for storing and retrieving evidence events, together with RFC 8785 canonicalization, SHA-256 digests, PureEdDSA (Ed25519) signing and verification orchestration, disclosure-scoped proof access, and audit event recording. The existing contracts in `types/evidence.ts` remain unchanged. See [docs/crypto-integration-contract.md](docs/crypto-integration-contract.md) and [docs/crypto-persistence-schema-proposal.md](docs/crypto-persistence-schema-proposal.md) for integration contracts and pending database/schema approvals.

## Local setup

1. Install Node.js 22.12+, 24.x, or 26+ and npm.
2. Run `npm install` from the repository root.
3. Confirm the designated development project in the Supabase dashboard. Copy `.env.example` to `.env.local` and set `SUPABASE_URL` to that project's URL (`https://<project-ref>.supabase.co`) and `SUPABASE_SERVICE_ROLE_KEY` to its server-side service role key. The key must never be included in frontend code or committed. Keep `.env.local` out of version control.
4. Check the target project's migration history and whether `public.evidence_events` already exists. If the migration has not been applied and the table does not exist, apply `supabase/migrations/20261227181308_create_evidence_events.sql` using the project's migration workflow. If the table already exists, compare its schema and reconcile the migration history before applying anything. Running SQL directly in the SQL editor does not record a migration in the CLI migration history.
5. Run `npm run dev`. The API is available at `http://localhost:3000/api/evidence`.

For production, set the same environment variables in the server deployment environment and apply the migration before serving requests. This foundation does not implement user authentication or authorization. Define those requirements before exposing the API to users.

## Checks

```sh
npm run typecheck
npm test
npm run build
```

Tests use an injected repository and do not require a Supabase project. A running API with persistence requires the migration and environment variables above.

## Evidence API

Frontend types are exported from `types/evidence-api.ts` and `types/evidence.ts`. All responses use JSON. Dates in responses are ISO 8601 UTC strings. The server assigns each event a UUID.

### Create an event

`POST /api/evidence` accepts a `CreateEvidenceRequest` with the following shape. Send JSON with `Content-Type: application/json`.

```json
{
  "persona": "genuine",
  "eventType": "task_completed",
  "title": "Completed task",
  "description": "Finished the weekly report",
  "timestamp": "2026-12-27T10:00:00.000Z",
  "durationMinutes": 30,
  "source": "synthetic",
  "evidenceReference": "report-1"
}
```

`persona` is `genuine`, `padded`, or `scripted`. `eventType` is `task_completed`, `workflow_built`, `bug_resolved`, or `artifact_produced`. `source` is `synthetic` or `rings`. The timestamp must include a timezone. Duration must be an integer from 1 through 2147483647. Title, description, and reference are trimmed and must be nonempty, with maximum lengths of 200, 4000, and 2048 characters respectively. Additional fields are rejected.

Returns `201` with an `EvidenceResponse` containing the created `EvidenceEvent` under `data`. The response includes the generated `id` and a UTC timestamp. For example

```json
{
  "data": {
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
}
```

### List events

`GET /api/evidence?limit=50&offset=0` returns `200` with an `EvidenceListResponse`.

```json
{
  "data": [],
  "pagination": { "limit": 50, "offset": 0, "total": 0 }
}
```

`limit` defaults to 50 and must be between 1 and 100. `offset` defaults to 0 and must be a nonnegative integer within the JavaScript safe integer range, with room for the page size. Events are ordered by timestamp descending, then ID descending. `total` is the number of events before pagination. A page beyond the end returns an empty `data` array.

### Retrieve an event

`GET /api/evidence/{id}` returns `200` with an `EvidenceResponse` containing the event under `data`. An unknown UUID returns `404`.

### Errors

Errors have the `EvidenceApiError` shape. Invalid JSON, fields, pagination, or UUIDs return `400` with code `INVALID_REQUEST`. Missing events return `404` with `NOT_FOUND`. Persistence failures return `500` with `INTERNAL_ERROR`. Field validation errors may include an `issues` array with `field` and `message` entries.

## Integration dependencies

The API request and response types live in `types/evidence-api.ts` and `types/evidence.ts`. Runtime input rules live in `lib/validation/evidence.ts`. Changes to accepted values or field constraints need coordination with the validation owner. The contract tests check the parsed TypeScript shape and representative values.

The repository maps camelCase API fields to the `evidence_events` columns in the migration above. Changes to columns, allowed values, or database constraints need agreement with the database owner before migration. The repository converts stored timestamps to UTC for responses. Unit tests exercise the adapter with a mocked Supabase client and do not establish compatibility with an unreviewed schema change.

## Cryptographic Proof & Verification API

Authenticated endpoints for proof generation, retrieval, independent verification, and public key resolution live under:

- `POST /api/proofs` & `GET /api/proofs`
- `GET /api/proofs/{id}`
- `POST /api/proofs/{id}/verify`
- `POST /api/proofs/verify`
- `GET /api/crypto/keys/{keyId}`

Full contract details, signing boundary environment variables (`WORKFLOW_ATLAS_SIGNING_KEY_ID`, `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`, `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON`, `SUPABASE_ANON_KEY`), trust-boundary requirements, and pending Member 2 / Member 3 / Member 4 blockers are documented in `docs/crypto-integration-contract.md` and `docs/crypto-persistence-schema-proposal.md`.
