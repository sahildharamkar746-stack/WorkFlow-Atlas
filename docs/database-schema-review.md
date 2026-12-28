# WorkProof Atlas Database Architecture and Schema Review

## Status

Proposed data architecture for team approval. No migration has been created or applied. RLS, service-role boundaries and storage access policies are explicit security-review blockers. No security behavior is verified in Supabase.

## Source basis

The local checkout at WorkFlow-Atlas is on `feature/database-schema` at `6cf3a0a`. The working tree was clean before this document. The available tracking refs are `origin/feature/crypto-integration` at `e98ec68` and `origin/feature/evidence-validation` at `47390ea`, interpreted as Members 1 and 2 from their contents. The refs were inspected locally without refreshing the remote. Their changes are not present in the current branch.

Member 1's migration `20261227181308_create_evidence_events.sql` defines a generated UUID primary key, required persona, event type, title, description, timestamp, positive duration, source and evidence reference. It indexes timestamp and ID in descending order. The repository maps these columns to `EvidenceEvent` and provides create, list and get operations. The migration has no ownership fields or file and validation tables.

Member 2's `docs/evidence-validation.md` proposes a validation-results table with an actor UUID, nullable text event ID and reference, schema and validator versions, status, JSON failure reasons, UUID idempotency key and creation time. The repository writes these fields. The proposed SQL is documentation only.

## Proposed relationships

| Relationship | Cardinality and meaning |
|---|---|
| Account to event | One account may own many events. Historical events may have no known owner. |
| Account to event actor | One account may be associated with many submissions. For initial self-submissions the actor and candidate are expected to match. Delegation remains undecided. |
| Event to file | One event may have many durable file references. The initial proposal assigns each stored object to one event. |
| Event to validation result | One event may have many attempts. An attempt may have no resolved event when the submitted ID is missing, invalid or external. |
| Account to validation result | Each result has one actor. One account may perform many attempts. |

These names and relationships are recommendations for approval. The initial identity proposal references Supabase Auth accounts directly because neither inspected branch defines a candidate table. If the team introduces a separate candidate entity, revisit these foreign keys before implementation.

## Proposed columns and constraints

### Evidence events

Retain the existing UUID primary key and default, existing required fields and their checks. Preserve the event types, personas and sources defined by Member 1. Keep title at 1–200 characters, description at 1–4000 and reference at 1–2048. Keep duration a positive integer pending alignment with Member 2.

- Add `candidate_id uuid` and `actor_id uuid` as proposed foreign keys to `auth.users(id)`. Both start nullable for legacy rows. Require ownership for new events after the creation contract and legacy treatment are agreed.
- Retain `(timestamp desc, id desc)` for the existing list. Add `(candidate_id, timestamp desc, id desc)` for candidate history. Add an actor index if actor-based queries are required.
- Use RESTRICT for account deletion while references exist. Final account erasure and retention behavior requires approval.

### Evidence files

- `id uuid` primary key with generated default.
- `event_id uuid` required foreign key to the event primary key, with RESTRICT on deletion.
- `bucket text` and `object_key text` required and nonempty. Unique together if an object belongs to one event.
- `file_name text`, `content_type text` and `size_bytes bigint` required for registered files. Require nonnegative size and agree on metadata length and allowed types with the team.
- Optional `sha256 text` for a recorded digest, with format validation if adopted.
- `created_at timestamptz` required, default now. Index `event_id`.

If object sharing is required, separate stored objects from event associations and use a composite primary key on the association. File metadata alone does not establish the existence or authenticity of an object.

### Evidence validation results

- `id uuid` primary key with generated default.
- `actor_id uuid` required foreign key to `auth.users(id)`, with RESTRICT on deletion.
- `event_id uuid` nullable foreign key to the event primary key, with RESTRICT on deletion. Populate only for a resolved event. Preserve the submitted identifier in nullable `submitted_event_id text` for unresolved attempts.
- `evidence_reference text` nullable, preserving the submitted reference.
- `schema_version integer` required and greater than zero. `validator_version text` required and nonempty.
- `status text` required, constrained to the agreed vocabulary. Member 2 currently emits `validated` and `needs_review`. Derive the API's `valid` flag from status only if this mapping remains guaranteed.
- `issues jsonb` required, default empty array, with a JSON array check. Entries carry field, code and message. Member 2 currently calls the database column `failure_reasons`; agree on one mapping.
- `idempotency_key uuid` required, unique with `actor_id`. `created_at timestamptz` required, default now.
- Index `(actor_id, created_at desc)` and `(event_id, created_at desc)`. Add a partial reference index if reference lookup is needed.

Preserve attempts on event deletion by default. If the team requires event removal while retaining results, approve a nullable FK with SET NULL and retain the submitted identifier. Do not cascade deletion of validation history. Plan file removal separately from database row deletion because object storage and database operations may complete independently.

## Member 1 confirmations

1. Confirm that generated UUIDs are canonical event IDs and identify any external ID mapping.
2. Confirm the source of candidate and actor IDs at event creation, whether delegated submissions exist, and how legacy unowned rows will be handled.
3. Confirm positive duration, text limits and timestamp format as the shared persistence contract.
4. Confirm whether a reference names an external artifact or a stored object, whether multiple files per event are needed, and whether objects may be shared.
5. Confirm event mutation, deletion and retention expectations, including compatibility of existing create/list/get responses with additive columns.

## Member 2 confirmations

1. Confirm whether validation must follow event creation or may precede it, and how unresolved or malformed IDs should be represented.
2. Confirm canonical UUID versus external text identifiers, and the distinction between candidate ownership and actor identity.
3. Confirm the status vocabulary, `valid` derivation, issue structure and the `issues` versus `failure_reasons` column mapping.
4. Confirm duration bounds and timestamp and text validation alignment with Member 1.
5. Confirm whether file metadata or a durable file ID must be retained with each attempt.
6. Confirm duplicate-key behavior, retry semantics and whether a new validator version creates a new attempt. The current proposal returns 409 on a repeated actor/key pair.
7. Confirm whether failed attempts with incomplete submissions must always be persisted and whether schema version records the submitted or supported version.

## Additive migration plan

1. Obtain team decisions and inventory the deployed schema, row counts and available ownership mappings. Rehearse on synthetic data in an isolated environment.
2. Add nullable ownership columns, new tables and supporting indexes. Preserve existing columns and IDs. Apply approved foreign keys and checks in a way compatible with existing rows.
3. Backfill ownership only from verified mappings. Record unresolved rows for manual review. Keep external IDs separate from UUID foreign keys.
4. Deploy compatible application mappings and dual-write where required. Reconcile row counts, orphan references, uniqueness and representative API responses before switching reads.
5. Enforce new-record requirements once the application contract is ready. Enforce non-null ownership for all records only after legacy exceptions have been resolved or an approved alternative exists.
6. Obtain separate security review approval before deploying any policies or enabling the new application paths.

## Rollback strategy

Stop the rollout and return application reads and writes to the previous compatible contract. Retain the additive columns, tables and accumulated attempts. Reconcile any writes made after cutover before resuming. If a later schema removal is necessary, first export and verify the affected records and obtain approval for a separate change. A database rollback cannot automatically undo external object operations. Reconcile those references separately.

## Security-review blockers

- Candidate-owned SELECT and authorized write policies require independent security review.
- Service-role boundaries require independent security review.
- Storage bucket and object access policies require independent security review.
- Supabase policy verification remains outstanding. No security policies have been designed, applied or tested in this review.

## Verification performed

Member 1's archived branch passed 19 tests in two files with `npm.cmd test`. Five Member 2 metadata-validation tests passed using Node v24.22.1 and a test-name filter. Other Member 2 tests and Supabase tests were not run. No live database schema was inspected.

**Approval gate** — Wait for team decisions and security review before implementing migrations or changing shared types.
