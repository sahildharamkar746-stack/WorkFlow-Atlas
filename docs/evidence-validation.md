# Evidence validation API

## Endpoint

`POST /api/v1/evidence/validate` requires a Supabase access token and a UUID `Idempotency-Key` header. Supabase Auth validates token signature/expiration; candidate authorization uses the server-managed `app_metadata.role` (must be `candidate`) and requires the body `candidateId` to equal the authenticated user UUID. `user_metadata.role` and other client supplied role claims are ignored.

`GET /api/v1/evidence/validation?id=<validation-uuid>` retrieves one persisted result. It uses the caller JWT with PostgREST and RLS, and adds both `id` and authenticated `actor_id` filters. A result owned by another user is returned as 404.

JSON requests are limited to 64 KiB and may not include file metadata without file bytes. Use `multipart/form-data` to submit a file. Multipart has one `submission` field containing JSON and at most one `file` field. The full multipart request is bounded to 11 MiB; the actual file is bounded to 10 MiB. Processing happens in bounded memory; files are never written to a temporary path and are not persisted by this endpoint.

Example multipart request:

```sh
curl -X POST "$APP_URL/api/v1/evidence/validate" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Idempotency-Key: 22222222-2222-4222-8222-222222222222" \
  -F 'submission={"schemaVersion":1,"candidateId":"<authenticated-user-uuid>","event":{"id":"evt-1","persona":"genuine","eventType":"task_completed","title":"Completed review","description":"Reviewed a workflow issue.","timestamp":"2026-12-28T12:00:00.000Z","durationMinutes":25,"source":"rings","evidenceReference":"ref-1"}};type=application/json' \
  -F 'file=@proof.pdf;type=application/pdf'
```

Supported types are PDF, JPEG, PNG, and plain text. Validation checks the actual byte length, MIME and extension consistency, and content signatures/basic structure: PDF header and EOF marker, JPEG SOI/EOI markers, PNG signature/IHDR/IEND structure, and valid UTF-8 text without control bytes. A declared metadata mismatch, malformed/truncated file, or disguised extension yields structured issues. This is not malware scanning; no scanning service is integrated.

## Responses

Valid submission returns HTTP 201. Invalid evidence is still recorded and returns HTTP 422 with `valid: false`, `status: "needs_review"`, and structured `issues`. Success and validation failure use `EvidenceValidationResult`:

```json
{
  "id": "<database uuid>",
  "actorId": "<authenticated user uuid>",
  "eventId": "evt-1",
  "evidenceReference": "ref-1",
  "schemaVersion": 1,
  "validatorVersion": "evidence-metadata-v2",
  "status": "needs_review",
  "valid": false,
  "issues": [
    { "field": "file", "code": "invalid_file_signature", "message": "File bytes do not match the declared MIME type." }
  ],
  "createdAt": "<database timestamp>"
}
```

Error envelope:

```json
{ "error": { "code": "forbidden_candidate", "message": "You may submit evidence only for your authenticated candidate account." } }
```

Status codes: 400 malformed JSON/multipart/idempotency key; 401 missing, invalid, or expired bearer token; 403 non-candidate role or cross-candidate submission; 409 repeated idempotency key; 413 over-limit body; 415 unsupported content type; 503 unavailable Supabase auth or persistence.

## Persistence draft

[`evidence_validation_results.migration.sql`](evidence_validation_results.migration.sql) is a draft outside `supabase/migrations`; it has not been applied. It defines an append-only validation history table with an authenticated actor FK, evidence reference, event ID, status, reasons, validator/schema versions, idempotency key, timestamp, indexes, and a unique `(actor_id, idempotency_key)` constraint. That database unique constraint is the atomic duplicate guard under concurrent requests. Authenticated candidates get RLS-protected read access to their own results only; writes are server-side using the service-role credential, which is never exposed to the browser. Approval from Member 3 is still required before moving it into the active migration directory.

The result table stores metadata and issues only, not file bytes, filenames, or raw submission JSON. The existing workspace has no candidate profile table, so `auth.users(id)` is the actor/candidate key for this validation subsystem.

## Integration contracts

### Member 1: cryptographic boundary

The backend's validated canonical data shape remains the shared `EvidenceEvent` with `schemaVersion: 1`; file bytes are a separate upload part. The validation API does not normalize bytes for hashing and does not claim a hash, signature, or signature verification result. Member 1 must confirm canonical serialization, crypto input/output types, and how `ProofRecord` hash/signature/public-key fields are returned before an adapter is implemented. This subsystem can pass the evidence identifier/reference and validated event plus the `EvidenceValidationResult` to that adapter once its exact contract is supplied.

### Member 3: validation result

Consume `EvidenceValidationResult`: `id` is the persisted validation identifier, `eventId` and `evidenceReference` identify the submitted evidence, `status` is `validated` or `needs_review`, `valid` is the boolean convenience field, `issues` is the list of `{ field, code, message }`, and `validatorVersion`/`schemaVersion` identify rule versions. This is metadata/file validation only; it makes no issuer trust or credential lifecycle decision.

### Member 4: dashboard API

Submit the JSON `submission` field and optional file part with bearer auth and an idempotency UUID. Display `validated` and `needs_review`; render each structured issue. Treat 401/403/409/413/415/503 as API errors using the documented `{ error: { code, message } }` envelope. Do not infer cryptographic verification from `valid`.

## Security notes

- Supabase Auth's user endpoint validates the supplied access token; the endpoint does not trust token presence.
- Only server-assigned `app_metadata` role is authoritative. Candidate ID is checked against the authenticated principal.
- Service-role access is limited to the server repository. It is loaded from server environment variables, is ignored by client code, and is never logged.
- The service writes the actor ID from authenticated context, not request JSON.
- Body bytes are streamed into bounded memory. There are no temporary files to leave behind.
- Failure responses do not include uploaded contents or credentials. No request bodies or evidence contents are logged.
- File checks detect type/structure mismatches but do not scan for malware.

## Tests

Run all local tests with Node.js 26:

```sh
node --experimental-strip-types --test tests/*.test.ts
```

Route tests replace remote Supabase Auth/PostgREST responses and test the actual mounted `POST` and `GET` functions. They do not substitute for a live Supabase database or live RLS test. Required server environment variables are listed in `.env.example`.
