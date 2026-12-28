# Evidence validation API

This document describes the implemented runtime behavior. For the field-by-field shared-type review, current-versus-proposed contract decisions, and owner approvals, see [evidence-contract-alignment.md](evidence-contract-alignment.md). Proposals in that alignment document are not implemented unless noted as confirmed.

## Final contract checkpoint

This review is based on local commit `a55f3eb` on `feature/evidence-validation` and the files available in this checkout. A fetch from `https://github.com/sahildharamkar746-stack/WorkFlow-Atlas.git` failed because `github.com` did not resolve. The cached refs show `main`, `feature/crypto-integration`, and `feature/frontend-dashboard` at `6cf3a0a`; `origin/feature/evidence-validation` is at `47390ea`. These are cached refs, not verified latest remote SHAs.

| Finding | Classification | Evidence / consequence |
| --- | --- | --- |
| Shared `EvidenceEvent` and `ProofRecord` fields | **Confirmed** | Present in `types/evidence.ts`; this review does not alter them. |
| API envelope, multipart upload shape, and validation response | **Confirmed** | Implemented by the validation routes and `types/validation.ts`; current route tests exercise them. |
| API `EvidenceValidationResult` differs from shared `ValidationResult` | **Confirmed** | API result has issues/version/ownership fields; shared result has confidence/reasons. They need an explicit adapter or shared decision before consumers cast between them. |
| `validated` means metadata/file checks passed only | **Confirmed** | Current validator does not call crypto, issuer trust, or credential verification. |
| Supabase token validation, `app_metadata.role`, and candidate ID comparison | **Confirmed in code; production role provisioning Unverified** | Implementation checks Supabase Auth response and ignores client `user_metadata`; no live project/claim configuration was available. |
| PostgREST validation table and RLS behavior | **Proposed / Unverified** | SQL exists only as a draft outside `supabase/migrations`; no database was available to apply or exercise it. |
| Evidence-object FK and reference ownership | **Unverified** | No evidence-object table exists in the local branch. Latest Member 3 schema is unavailable, so the final FK target is unknown. |
| Member 1 crypto adapter contract/readiness | **Blocked** | No adapter or infrastructure assessment is present in available refs. Exact canonicalization, proof input, output, and failure behavior need Member 1. |
| Member 3 final schema decisions | **Blocked** | No Member 3 schema artifact is present in available refs, and remote fetch failed. The SQL remains a proposal pending their review. |
| Live Supabase integration and RLS enforcement | **Unverified** | Route tests replace Auth/PostgREST responses; they do not exercise a real Supabase project. |
| Local tests | **Confirmed** | The documented command currently reports 16 passing tests. |

“Confirmed” refers to the local implementation or shared type file, not remote branch freshness or live deployment.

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

With the persistence table available, valid submission returns HTTP 201. Invalid evidence is recorded and returns HTTP 422 with `valid: false`, `status: "needs_review"`, and structured `issues`. Until the draft migration is approved and applied, PostgREST persistence is expected to fail with HTTP 503. Success and validation failure use `EvidenceValidationResult`:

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

**Blocked:** no crypto adapter or Member 1 infrastructure assessment is present in the available local refs. The following is a handoff proposal, not an implemented or Member 1-approved contract:

| Boundary | Proposed data | Member 1 confirmation needed |
| --- | --- | --- |
| Adapter input | Shared `EvidenceEvent`; `schemaVersion`; the matching `ProofRecord`; and either actual uploaded bytes or a durable evidence-object reference | Which bytes/fields are canonical, how event ID maps to `ProofRecord.evidenceIds`, and whether verification needs uploaded bytes or stored bytes |
| Adapter output | A typed outcome distinguishing valid, invalid, and unavailable/error, plus an opaque `ProofRecord`/hash/signature context where appropriate | Exact type, error codes, retryability, and whether hashes/signatures are returned or only checked |
| Error handling | Invalid proof is a normal negative outcome; unavailable engine/storage is a separate operational failure. Never log key material or file bytes. | Exact failure taxonomy and whether operational failures should block persistence or be recorded as a separate attempt |
| Pipeline point | After auth/ownership, schema and actual-file checks; before any downstream “trusted/verified” decision | Confirm whether Member 1 verification belongs in the same request or a later proof endpoint |

The proposed output minimum is an outcome enum (`verified`, `invalid`, `unavailable`) plus a stable failure code for non-success outcomes; retryability and whether an updated/shared `ProofRecord` is returned remain Member 1 decisions. This is a proposed boundary only.

The API currently exposes the validated `EvidenceEvent` and upload bytes to the service boundary, but the result type and persistence schema contain no crypto outcome. The adapter cannot be called safely until Member 1 confirms the contract and the project decides whether crypto outcomes are a separate record. This API's `status: validated` must not be interpreted as signature verification.

If Member 1 returns a `ProofRecord`, this subsystem can consume its existing `evidenceHash`, `signature`, and `publicKey` values as opaque strings. Member 2 will not recompute or validate them.

### Member 3: validation result

Consume `EvidenceValidationResult`: `id` is the persisted validation identifier, `eventId` and `evidenceReference` identify the submitted evidence, `status` is `validated` or `needs_review`, `valid` is the boolean convenience field, `issues` is the list of `{ field, code, message }`, and `validatorVersion`/`schemaVersion` identify rule versions. This is metadata/file validation only; it makes no issuer trust or credential lifecycle decision.

**Proposed schema coordination checklist for Member 3 review:**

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

### Required changes before integration

- **Blocked — Member 1:** confirm canonical bytes/fields, proof association, adapter input/output, errors, and whether verification is same-request or a separate endpoint. Then add an adapter without changing the metadata meaning of `EvidenceValidationResult` unless the shared contract owner approves a versioned extension.
- **Blocked — Member 3:** confirm table naming, actor/candidate identity, whether an evidence-object FK exists, column compatibility, and RLS. Approve the draft before it enters the active migration directory. Test the migration and RLS against the actual Supabase/Postgres environment.
- **Unverified — identity setup:** provision the candidate role in server-managed `app_metadata.role` and confirm production users have it. The local code correctly rejects users without that role.
- **Unverified — evidence reference:** define whether `EvidenceEvent.evidenceReference` is a storage object ID, a URI, or another stable key; confirm candidate ownership of the referenced object and decide whether it needs an FK.
- **Proposed — contract mapping:** Member 3/contract owner should decide whether the API result maps to shared `ValidationResult` or remains a distinct transport/persistence type. Do not map `issues` to `reasons` or invent a confidence score without an agreed rule.
- **Unverified — Member 4 consumer:** validate the documented multipart form and response/error shapes against the actual dashboard implementation when its branch is available.

## Test coverage and gaps

The local suite covers metadata and required fields, genuine supported file examples, incorrect signatures, MIME/extension mismatch, malformed/truncated files, actual size enforcement, authenticated role/ownership checks, PostgREST route behavior, duplicate conflict handling, persistence failure, and owner-scoped GET query construction.

**Unverified gaps:**

- Supabase Auth expiration and role claims were represented by mocked responses; no live token or role configuration was tested.
- Unique-key concurrency and RLS were represented by mocked PostgREST behavior; no live database race or cross-user RLS query was run.
- No evidence-storage integration checks that the uploaded bytes correspond to `evidenceReference` or persist the upload. The endpoint validates bytes and persists the validation result only.
- File checks are signature/basic-structure checks, not full parsers or malware scanning.
- No crypto-adapter tests exist because Member 1's contract is blocked.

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
