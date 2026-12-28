# Evidence validation API

## Contract

`POST /api/v1/evidence/validate` accepts an authenticated JSON request:

```json
{
  "schemaVersion": 1,
  "event": {
    "id": "evt-1",
    "persona": "genuine",
    "eventType": "task_completed",
    "title": "Completed review",
    "description": "Reviewed a workflow issue.",
    "timestamp": "2026-12-28T12:00:00.000Z",
    "durationMinutes": 25,
    "source": "rings",
    "evidenceReference": "ref-1"
  },
  "file": {
    "fileName": "proof.pdf",
    "contentType": "application/pdf",
    "sizeBytes": 1024
  }
}
```

`file` is optional. Allowed metadata content types are PDF, JPEG, PNG, and plain text. The maximum declared size is 10 MiB. The endpoint validates metadata only; upload byte inspection and malware scanning belong to the evidence storage/upload boundary.

Success returns HTTP 201 with `EvidenceValidationResult`. A well-formed submission with validation issues is still persisted and returns HTTP 422 with the same result shape. `status` is `validated` when `valid` is true and `needs_review` otherwise. `issues` is a stable array of `{ field, code, message }` entries. Authentication failures return 401, malformed JSON returns 400, and unavailable auth or persistence returns 503.

## Integration notes

- The route must authenticate the bearer token and persist results under that authenticated user's identity. Do not accept an owner ID from the request body.
- Member 3 can consume `valid`, `status`, `schemaVersion`, and structured `issues`; this validation result does not make issuer trust or credential verification decisions.
- Member 1's cryptographic integration is intentionally not called here. The adapter contract will be added after Member 1 confirms the exact interface.
- The current shared `EvidenceEvent` type is treated as schema version 1. New fields or breaking changes require a versioned compatibility decision.
- File metadata validation does not establish file content authenticity. Validate actual bytes during the upload path before issuing a storage reference.

## Local tests

Run the tests with Node.js 26 or a compatible Node release that supports built-in TypeScript stripping:

```sh
node --experimental-strip-types --test tests/evidence-validation.test.ts
```

Database migration and concrete Supabase route wiring are pending shared-schema confirmation. No privileged Supabase credential should be used by this API; use the caller's JWT with RLS or a server-only, narrowly scoped database integration.
