# Evidence contract alignment

## Scope and status labels

This review compares the current local implementation with `types/evidence.ts` and `types/validation.ts`. It does not change shared types or database files.

- **Confirmed**: directly present in the local types or implementation.
- **Proposed**: recommended mapping or schema choice; requires the relevant owner’s agreement.
- **Unverified**: cannot be established from the current checkout or mocked tests.
- **Blocked**: requires another member’s contract/decision or unavailable environment.

## Field-by-field comparison

### `EvidenceSubmission`

| Field | Current type | Required? | Implementation behavior | Alignment |
| --- | --- | --- | --- | --- |
| `schemaVersion` | `number` | Yes | Must equal `EVIDENCE_SCHEMA_VERSION` (`1`). | **Confirmed** |
| `candidateId` | `string` | Yes | Must equal the Supabase Auth user UUID. Authenticated role is read from server-owned `app_metadata`, not this field. | **Confirmed** behavior; **Unverified** whether user UUID is the project-wide candidate ID. |
| `event` | `EvidenceEvent` | Yes | Validates required strings, event type, source, persona, duration, and timestamp. | **Confirmed** |
| `file` | `EvidenceFileMetadata` | No | Metadata alone is rejected. When present with an upload, name, MIME type, and size must match the actual multipart file. | **Confirmed** |

`EvidenceFileMetadata` fields are `fileName: string`, `contentType: string`, and `sizeBytes: number`, all required within that optional object. The actual uploaded bytes are **not** part of `EvidenceSubmission`; they are a separate multipart `file` part represented internally by `UploadedEvidenceFile { fileName, contentType, bytes: Uint8Array }`. The route supports JSON without a file or multipart with `submission` JSON and at most one file.

### Nested shared `EvidenceEvent`

| Field | Type | Required? | Alignment / unresolved meaning |
| --- | --- | --- | --- |
| `id` | `string` | Yes | **Confirmed** event identifier. It becomes API `eventId` and database `event_id`; it is not the validation row ID. |
| `persona` | `Persona` (`genuine \| padded \| scripted`) | Yes | **Confirmed** enum; broader project meaning is **Unverified**. |
| `eventType` | four string literals | Yes | **Confirmed** supported values. |
| `title` | `string` | Yes | **Confirmed** non-empty validation. |
| `description` | `string` | Yes | **Confirmed** non-empty validation. |
| `timestamp` | `string` | Yes | **Confirmed** must parse as a date; timezone/normalization contract is **Unverified**. |
| `durationMinutes` | `number` | Yes | **Confirmed** non-negative integer check. |
| `source` | `"synthetic" \| "rings"` | Yes | **Confirmed** supported values. |
| `evidenceReference` | `string` | Yes | **Confirmed** required and persisted as `evidence_reference`. Whether it is a storage object ID, URI, or other reference and how ownership is checked are **Blocked** on the shared evidence-storage contract. |

### `EvidenceValidationResult` and shared `ValidationResult`

| Concept | API `EvidenceValidationResult` | Shared `ValidationResult` | Compatibility |
| --- | --- | --- | --- |
| Result identifier | `id?: string` | No field | **Confirmed mismatch**. API `id` is the validation database row UUID. |
| Actor/candidate | `actorId?: string` | No field | **Confirmed mismatch**. Set from authenticated user after persistence; not from the submitted event. |
| Evidence/event identifier | `eventId: string` | `eventId: string` | **Confirmed name/type match**. API maps `EvidenceEvent.id` to `eventId`. |
| Evidence reference | `evidenceReference?: string` | No field | **Confirmed mismatch**. It is a client-supplied event reference today; ownership/storage identity is unresolved. |
| Schema/validator versions | `schemaVersion: number`, `validatorVersion: string` | No fields | **Confirmed mismatch**; these describe this API’s validator contract. |
| Status | `EvidenceStatus` | `EvidenceStatus` | **Confirmed type match, semantic scope differs**. API emits `validated` or `needs_review`; shared union also includes `suspicious`. API `validated` is metadata/file validation only. |
| Boolean | `valid: boolean` | No field | **Confirmed mismatch**. Current read mapping derives it from `status === "validated"`. |
| Failure details | `issues: ValidationIssue[]` (`field`, `code`, `message`) | `reasons: string[]` | **Confirmed shape mismatch**; structured details cannot be losslessly assigned to strings without an agreed adapter. |
| Confidence | No field | `confidence: number` | **Confirmed mismatch**. No confidence is computed by this subsystem; a number must not be invented. |
| Creation time | `createdAt: string` | No field | **Confirmed mismatch**. API returns the persistence timestamp after insert. |

Both result types use the shared `EvidenceStatus` union, but that common field type does not make the structures interchangeable. `SentinelResult` is also not an alias: it has persona/risk fields and does not represent this validation operation.

## Identifier mapping

| Identifier | Current source | Current destination | Status |
| --- | --- | --- | --- |
| Candidate ID | Request `candidateId`, checked against authenticated Supabase user UUID | `actor_id` on persisted validation row; returned as `actorId` | **Confirmed implementation**; project-wide candidate-ID equivalence is **Unverified**. |
| Evidence event ID | `EvidenceEvent.id` | API `eventId`; database `event_id`; shared `ValidationResult.eventId` | **Confirmed** direct mapping. |
| Evidence ID / proof ID | No dedicated field in `EvidenceSubmission` | `ProofRecord.evidenceIds: string[]` exists in shared types but is not used by this API | **Blocked**: no agreed mapping from event ID or `evidenceReference` to proof evidence IDs. |
| Validation ID | Generated by PostgREST as row `id` | API `EvidenceValidationResult.id`; GET lookup key | **Confirmed** distinct from candidate ID, event ID, and evidence ID. |
| Idempotency key | UUID request header | Database uniqueness key paired with authenticated actor | **Confirmed** in route/draft; actual database constraint is **Proposed**, not deployed. |

### Confirmed edge cases to resolve before consumers rely on round trips

- On malformed input, the validator reports `eventId: "unknown"` for a blank/missing ID and omits an empty `evidenceReference`. The PostgREST adapter currently persists any string value, including `""`, and GET returns that empty string. Therefore POST and GET can differ for malformed string identifiers. **Confirmed mismatch; proposed fix:** normalize blank strings to SQL `NULL` in the repository and keep the API fallback/omission behavior, subject to preserving the audit detail required by Member 3.
- `EvidenceValidationResult.schemaVersion` is always the validator's supported version (`1`), even when the request submits another version. It is a validator/output schema version, not a reliable echo of the submitted version. **Confirmed behavior; proposed fix:** name/represent both submitted and validator schema versions explicitly only after domain and Member 3 approval.
- `id` and `actorId` are optional on the TypeScript result because the validator constructs a pre-persistence result. The mounted POST returns after persistence, where both are expected. **Confirmed behavior; proposed fix:** expose a separate persisted response type or a post-persistence type guard rather than making shared types appear nullable to API consumers.
- `createdAt` is initially generated by the service clock and then replaced by the database timestamp on a successful insert. **Confirmed behavior:** only the persisted response timestamp should be treated as authoritative.

## API-to-domain result mapping

### Confirmed behavior

- POST returns `EvidenceValidationResult`; valid metadata/file checks produce HTTP 201 and `status: "validated"`.
- Invalid submissions with structured issues are persisted when the table is available and return HTTP 422 with `status: "needs_review"`.
- GET reconstructs the API result from the persisted row. It sets `valid` from the persisted status and maps `failure_reasons` to `issues`.
- The API does not return a confidence score or cryptographic/issuer verification result.

### Proposed integration mapping

| API field | Proposed domain treatment |
| --- | --- |
| `eventId` | Map directly to shared `ValidationResult.eventId`. |
| `status` | Preserve the value only if the consumer accepts its **metadata/file-only** meaning. Do not treat `validated` as trusted or cryptographically verified. |
| `issues` | Keep as structured API detail. If a consumer requires `ValidationResult.reasons: string[]`, define an explicit, versioned adapter; do not silently discard `field` or `code`. |
| `confidence` | Leave unmapped. This subsystem has no confidence model. The domain owner must define one before a `ValidationResult` can be produced. |
| `id`, `actorId`, `evidenceReference`, versions, `createdAt` | Keep as API/persistence metadata unless the shared domain owner approves corresponding shared fields. |

**Proposed recommendation:** retain `EvidenceValidationResult` as a distinct transport/persistence result and add an explicit domain adapter only after the shared contract owner defines status semantics and a confidence policy. No shared type is changed here.

## Persistence decisions requiring Member 3

The current draft is `docs/evidence_validation_results.migration.sql`, outside the active migration directory. The following remain **Proposed** until Member 3 approves them:

- Table `public.evidence_validation_results` and columns: `id`, `actor_id`, `event_id`, `evidence_reference`, `schema_version`, `validator_version`, `status`, `failure_reasons`, `idempotency_key`, `created_at`.
- `actor_id → auth.users(id) ON DELETE RESTRICT`; determine whether project schema instead requires a candidate profile FK.
- Determine whether `event_id` and/or `evidence_reference` should reference an existing evidence table. No such target is in the local checkout.
- Constraints: positive schema version; bounded non-empty validator version; status limited to `validated`/`needs_review`; JSON array failure reasons; unique `(actor_id, idempotency_key)`.
- Indexes: actor/time, partial evidence-reference, and status/time.
- RLS: authenticated reads only where `actor_id = auth.uid()`; no authenticated update/delete. Service role has server-side select/insert access and bypasses RLS for writes.
- Confirm that invalid metadata/file submissions should be retained as append-only history and that retries with an existing actor/key return conflict rather than replaying the earlier result.

**Confirmed implementation boundary:** POST validates auth/role/ownership before using the server-only service role to insert the actor derived from auth. GET uses the caller JWT, anon key, RLS, and an explicit actor filter. **Unverified:** the draft has not been applied and no live Postgres/RLS behavior was tested.

## Remaining dependencies

- **Blocked — Member 1:** no approved adapter input/output, canonicalization, proof-to-evidence ID mapping, or error taxonomy. Current API can return metadata/file validation only; crypto output is not wired in.
- **Blocked — Member 3:** no approved database schema/FK/RLS decision. The local SQL remains a draft and live persistence is not verified.
- **Unverified — shared domain contract:** whether API results should map to `ValidationResult` and, if so, how structured issues and confidence are represented.
- **Unverified — identity/evidence storage:** candidate profile mapping and evidence-reference ownership are not established by these local types.
