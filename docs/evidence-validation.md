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

### Shared type and API assumptions

- `EvidenceEvent` is the inner event payload. `candidateId` and `schemaVersion` are API envelope fields in `EvidenceSubmission`; they are not fields on `EvidenceEvent`.
- `EvidenceEvent.evidenceReference` is currently a client supplied string. This branch has no evidence-object table/storage contract to validate or foreign-key it against. The API persists the string as a reference and does not treat it as proof that the upload is stored.
- `EvidenceFileMetadata` is optional in the type, but file metadata by itself is rejected by the endpoint. Actual file bytes arrive as the multipart `file` part. If metadata is also supplied in `submission.file`, it must exactly agree with the upload.
- The API-specific `EvidenceValidationResult` is not assignment-compatible with shared `ValidationResult`: it has `id`, actor/reference/version, `valid`, and structured `issues`, while shared `ValidationResult` has `confidence` and `reasons`. Do not cast one to the other. Member 3 or the project contract owner needs to confirm whether an explicit adapter is wanted.
- Shared `EvidenceStatus` contains `suspicious`; this subsystem currently emits only `validated` and `needs_review`. `validated` here means metadata and file checks passed. It says nothing about cryptographic validity, issuer trust, or credential status.
- `ProofRecord` is defined by shared types but is not part of the current evidence submission or validation response. The crypto handoff below must confirm how it associates `evidenceIds` with `EvidenceEvent.id` and the persisted evidence reference.

These assumptions were found by comparing the implementation with `types/evidence.ts`. Shared types were not changed.

### Member 1: cryptographic boundary

No crypto adapter is present in this branch. The following is the required handoff proposal, not an implemented or Member 1-approved contract:

| Boundary | Proposed data | Member 1 confirmation needed |
| --- | --- | --- |
| Adapter input | Shared `EvidenceEvent`; `schemaVersion`; the matching `ProofRecord`; and either actual uploaded bytes or a durable evidence-object reference | Which bytes/fields are canonical, how event ID maps to `ProofRecord.evidenceIds`, and whether verification needs uploaded bytes or stored bytes |
| Adapter output | A typed outcome distinguishing valid, invalid, and unavailable/error, plus an opaque `ProofRecord`/hash/signature context where appropriate | Exact type, error codes, retryability, and whether hashes/signatures are returned or only checked |
| Error handling | Invalid proof is a normal negative outcome; unavailable engine/storage is a separate operational failure. Never log key material or file bytes. | Exact failure taxonomy and whether operational failures should block persistence or be recorded as a separate attempt |
| Pipeline point | After auth/ownership, schema and actual-file checks; before any downstream “trusted/verified” decision | Confirm whether Member 1 verification belongs in the same request or a later proof endpoint |

The API currently exposes the validated `EvidenceEvent` and upload bytes to the service boundary, but the result type and persistence schema contain no crypto outcome. The adapter cannot be called safely until Member 1 confirms the contract and the project decides whether crypto outcomes are a separate record. This API's `status: validated` must not be interpreted as signature verification.

If Member 1 returns a `ProofRecord`, this subsystem can consume its existing `evidenceHash`, `signature`, and `publicKey` values as opaque strings. Member 2 will not recompute or validate them.

### Member 3: validation result

Consume `EvidenceValidationResult`: `id` is the persisted validation identifier, `eventId` and `evidenceReference` identify the submitted evidence, `status` is `validated` or `needs_review`, `valid` is the boolean convenience field, `issues` is the list of `{ field, code, message }`, and `validatorVersion`/`schemaVersion` identify rule versions. This is metadata/file validation only; it makes no issuer trust or credential lifecycle decision.

**Schema coordination checklist for the SQL draft:**

| Area | Required shape / policy |
| --- | --- |
| Table | `public.evidence_validation_results`, append-only history |
| Columns | `id`, `actor_id`, nullable `event_id`, nullable `evidence_reference`, `schema_version`, `validator_version`, constrained `status`, JSON array `failure_reasons`, UUID `idempotency_key`, `created_at` |
| Foreign keys | `actor_id → auth.users(id) ON DELETE RESTRICT`. No evidence FK is possible yet because this checkout has no evidence storage table; agree a stable evidence FK with Member 3 if one exists in their branch. |
| Constraints | Positive schema version; bounded non-empty validator version; status in `validated/needs_review`; JSON array issues; unique `(actor_id, idempotency_key)` for atomic race prevention |
| Indexes | `(actor_id, created_at DESC)` for owner history; partial evidence-reference index; `(status, created_at DESC)` for review queue |
| RLS/read | Authenticated role can `SELECT` only rows where `actor_id = auth.uid()`; the API adds the same actor filter. Cross-owner reads return 404. |
| Writes | Revoke table writes from `authenticated`; service role may `INSERT` (and `SELECT` for returned row). Keep service-role key server-only. Route validates token, candidate role, and ownership before inserting its derived actor ID. |
| Mutation/history | No candidate `UPDATE`/`DELETE`; each distinct idempotency key adds a history row. Duplicate key races are resolved by the database unique constraint and returned as HTTP 409. |

Member 3 approval is still required before this draft is moved to `supabase/migrations` or applied. The current branch has not confirmed whether Member 3 already has a candidate/evidence FK target or shared validation-result naming.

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
