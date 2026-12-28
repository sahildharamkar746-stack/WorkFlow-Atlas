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

`candidateId` must equal the UUID returned by Supabase Auth for the bearer token. `file` is optional. Allowed metadata content types are PDF, JPEG, PNG, and plain text. The maximum declared size is 10 MiB. The endpoint validates metadata only; upload byte inspection and malware scanning belong to the evidence storage/upload boundary.

Success returns HTTP 201 with `EvidenceValidationResult`. A well-formed submission with validation issues is still persisted and returns HTTP 422 with the same result shape. `status` is `validated` when `valid` is true and `needs_review` otherwise. `issues` is a stable array of `{ field, code, message }` entries. Authentication failures return 401, cross-candidate requests return 403, malformed JSON or idempotency headers return 400, repeated idempotency keys return 409, oversized bodies return 413, and unavailable auth or persistence returns 503.

Example validation failure response (HTTP 422):

```json
{
  "id": "<database uuid>",
  "actorId": "<authenticated user uuid>",
  "eventId": "evt-1",
  "evidenceReference": "ref-1",
  "schemaVersion": 1,
  "validatorVersion": "evidence-metadata-v1",
  "status": "needs_review",
  "valid": false,
  "issues": [
    { "field": "file.contentType", "code": "unsupported_file_type", "message": "File type must be PDF, JPEG, PNG, or plain text." }
  ],
  "createdAt": "<database timestamp>"
}
```

## Persistence proposal (pending Member 3 schema review)

The migration is intentionally not installed in `supabase/migrations` until Member 3 confirms this isolated table does not conflict with their shared verification/credential schema. The proposed additive shape is:

```sql
create table public.evidence_validation_results (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete restrict,
  event_id text,
  evidence_reference text,
  schema_version integer not null check (schema_version > 0),
  validator_version text not null,
  status text not null check (status in ('validated', 'needs_review')),
  failure_reasons jsonb not null default '[]'::jsonb
    check (jsonb_typeof(failure_reasons) = 'array'),
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  unique (actor_id, idempotency_key)
);

create index evidence_validation_actor_created_idx
  on public.evidence_validation_results (actor_id, created_at desc);
create index evidence_validation_reference_idx
  on public.evidence_validation_results (evidence_reference)
  where evidence_reference is not null;

alter table public.evidence_validation_results enable row level security;
revoke all on public.evidence_validation_results from anon, authenticated;
grant select on public.evidence_validation_results to authenticated;
grant all on public.evidence_validation_results to service_role;

create policy evidence_validation_select_own
  on public.evidence_validation_results for select to authenticated
  using (actor_id = (select auth.uid()));
```

The API persists only the event ID, evidence reference, schema and validator versions, outcome, structured failure reasons, idempotency key, actor, and timestamp. It does not persist the submission body or file metadata. Unique `(actor_id, idempotency_key)` makes retries auditable and prevents duplicate inserts. The actor foreign key points to Supabase Auth because no candidate table exists in this checkout; the API requires `candidateId` to equal the authenticated user UUID. History is append-only for candidates.

## Integration notes

- The mounted route validates the bearer token against Supabase Auth and requires `candidateId` to equal the authenticated user UUID. The route uses a server-only service-role key for inserts so authenticated candidates cannot forge validation status by writing directly to PostgREST. RLS gives authenticated users read access to their own records only.
- Member 3 can consume `valid`, `status`, `schemaVersion`, and structured `issues`; this validation result does not make issuer trust or credential verification decisions.
- Member 1's cryptographic integration is intentionally not called here. The adapter contract will be added after Member 1 confirms the exact interface.
- The current shared `EvidenceEvent` type is treated as schema version 1. New fields or breaking changes require a versioned compatibility decision.
- File metadata validation does not establish file content authenticity. Validate actual bytes during the upload path before issuing a storage reference.

## Local tests

Run the tests with Node.js 26 or a compatible Node release that supports built-in TypeScript stripping:

```sh
node --experimental-strip-types --test tests/evidence-validation.test.ts
```

Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in the server environment. Keep the service-role key server-side and out of client bundles. The route is mounted at `app/api/v1/evidence/validate/route.ts`; database persistence requires the proposed migration to be approved and applied.
