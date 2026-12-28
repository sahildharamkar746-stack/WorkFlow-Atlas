# WorkProof Atlas Database Architecture and Schema Review

## Revision 2

Updated following Member 1's latest technical recommendation. Proposed changes remain subject to approval. No migrations have been created or applied.

## 1. Confirmed by existing implementation

The inspected local tracking refs are Member 1's `origin/feature/crypto-integration` at `e98ec68` and Member 2's `origin/feature/evidence-validation` at `47390ea`. The schema branch starts from shared types and documentation. Remote freshness of the member refs has not been rechecked for this revision.

- Member 1's migration defines `evidence_events.id` as a generated UUID primary key. It has required persona, event type, title, description, timestamp, positive integer duration, source and evidence reference. It indexes `(timestamp desc, id desc)`. It has no candidate or actor foreign keys.
- Member 1's repository creates events and lists or retrieves them. Its response uses the shared `EvidenceEvent` shape.
- Member 2's submission uses a candidate UUID associated with the account and accepts a text event ID. Its proposed result table records an actor UUID, nullable text event ID and reference, versions, status, structured reasons, an idempotency key and creation time. The SQL is documented as a proposal. The repository does not resolve a foreign key to Member 1's event table.
- Member 2 permits zero duration and accepts nonempty text IDs such as `evt-1`. Member 1 requires positive duration and generates UUIDs. Member 2 emits `validated` or `needs_review`; the shared status type also includes `suspicious`.
- `evidenceReference` is a string in the existing contract. Neither inspected implementation establishes it as a stored object identifier. Member 2 accepts optional file metadata and does not persist it with the result.
- Member 1's existing list response contains `data` and `pagination` with `limit`, `offset` and `total`. Candidate filtering and ownership columns are proposed additions.

Member 1's latest recommendation distinguishes candidate ownership from actor identity and confirms delegated submissions are currently unsupported. The following design reflects that recommendation. These changes are not present in the inspected implementation.

## 2. Recommended but awaiting approval

### Ownership and legacy records

Use `candidate_id uuid` for the account that owns the event and `actor_id uuid` for the account associated with its submission. Propose separate foreign keys to `auth.users(id)` while no separate candidate entity exists. Delegated submissions are currently unsupported. For new self-submissions both values are expected to identify the same account. Any future delegation or actor semantics for later edits require a separate decision.

Add both columns as nullable for the transition. Historical records retain NULL for unknown ownership. Do not infer ownership from persona, reference text or an arbitrary account. Require a candidate and actor for new self-submissions once compatible writers are deployed. Keep unresolved legacy rows in an explicit reconciliation inventory. Enforce global non-null constraints only after verified backfill or an approved legacy exception strategy.

Retain the existing event UUID primary key and field constraints. Propose RESTRICT on account references until account deletion and retention requirements are approved.

### Candidate history

Make candidate-specific filtering optional. When supplied, apply candidate equality to both the result query and its total count. Return the existing `{ data, pagination: { limit, offset, total } }` envelope unchanged. When omitted, preserve the existing listing contract. Historical rows with NULL candidate IDs do not match candidate-specific results and remain available for separate reconciliation.

Use the proposed `(candidate_id, timestamp desc, id desc)` index for candidate history. Keep stable timestamp/ID ordering and the existing global ordering index. Any future cursor interface requires a separate contract decision.

### Canonical IDs and references

Treat the event UUID as the canonical database ID. Preserve submitted text in a separate nullable `submitted_event_id text` field on validation attempts. Resolve a nullable `event_id uuid` foreign key only when the identifier corresponds to the intended event. Never force arbitrary text into a UUID. If external identifiers need stable lookup, agree on a source-qualified mapping and uniqueness rule before introducing one.

Keep `evidence_reference` as descriptive or external text. Do not reinterpret it as a bucket path or file primary key. Registered files are separate records connected through an explicit `event_id` foreign key. Never infer file registration or ownership from reference text.

### Proposed tables and constraints

Names and constraints below require team approval.

| Entity | Proposed definition |
|---|---|
| `evidence_events` | Retain existing UUID PK, required fields and checks. Add nullable `candidate_id` and `actor_id` UUID account FKs during transition. Add the candidate history index described above. |
| `evidence_files` | Generated UUID PK, required `event_id` UUID FK, required nonempty `bucket` and `object_key` text, required file name and content type text, nonnegative `size_bytes bigint`, optional digest, required creation timestamptz defaulting to now. Index `event_id`. Unique `(bucket, object_key)` if each object belongs to one event. |
| `evidence_validation_results` | Generated UUID PK, required actor UUID account FK, nullable event UUID FK, nullable submitted event ID and reference text, positive integer schema version, nonempty validator version, constrained status text, required JSON array of issues, required UUID idempotency key and creation timestamptz defaulting to now. Unique `(actor_id, idempotency_key)`. Index `(actor_id, created_at desc)` and `(event_id, created_at desc)`. |

One event may have many files and many validation attempts. An attempt may have no resolved event. Propose RESTRICT for referenced accounts and events to preserve history. If event deletion with retained results is required, consider SET NULL on the result FK while retaining the submitted identifier. This requires approval.

### File ownership and lifecycle

Initially associate each stored object with one event, with candidate ownership derived from that event. This is a proposal and does not establish the storage access policy. If sharing is required, separate stored objects from event associations and give the association a composite primary key. Decide how ownership and retention work across all associations before enabling sharing.

Propose RESTRICT on file-to-event deletion until a retention workflow is approved. Database row deletion and object deletion can fail independently. Track pending removal and reconcile incomplete operations before declaring removal complete. Agree on retention periods, account deletion, file replacement and historical validation references before rollout.

### Rollout and backfill acceptance

1. Obtain approval and inventory the deployed schema, existing row counts and reliable ownership mappings. Rehearse with synthetic records in an isolated environment.
2. Add nullable ownership columns and new tables and indexes without removing existing fields. Preserve event IDs and opaque references.
3. Backfill in bounded, repeatable batches using only verified mappings. Record counts of mapped, unresolved and failed rows. Do not assign synthetic owners to real legacy records.
4. Deploy compatible application mappings when approved. Reconcile old and new reads and writes before switching consumers. Introduce new-record requirements only when writers support them.
5. Accept the backfill when total event counts and IDs match the baseline, every populated FK resolves, mapped plus unresolved counts reconcile to the baseline with no failed rows, repeated batches cause no duplicate records, and representative candidate histories have stable ordering and exclude unresolved rows.
6. Record unresolved exceptions and obtain explicit approval for their disposition. Apply global non-null requirements only if no unresolved rows remain or an approved alternative has been selected. Obtain independent security review before enabling new paths.

### Rollback

Stop the rollout and return consumers to the previous compatible contract. Retain additive tables, columns and writes made after cutover. Reconcile new records and backfill checkpoints before resuming. Do not drop data as part of routine rollback. Any later removal requires a verified export and separate approval. Reconcile external object operations independently.

## 3. Requires Member 2 confirmation

- Must validation follow event creation, or may it precede it? How should missing, malformed and external IDs be represented?
- Confirm candidate versus actor semantics and the canonical UUID and submitted text ID mapping.
- Confirm status vocabulary, the meaning of `valid`, issue structure, and whether the persisted JSON column should be `issues` or `failure_reasons`.
- Align duration, text length and timestamp rules with Member 1. Confirm whether the stored schema version represents the submitted version or the supported version.
- Decide whether an attempt must retain file metadata or a durable file ID.
- Confirm idempotency behavior, including repeated keys, retries and revalidation with a new validator version. The inspected proposal returns 409 for a duplicate actor/key pair.
- Confirm the retention of failed attempts with incomplete submissions and the treatment of historical results after event deletion.

## 4. Requires security review

Candidate-owned RLS, authorized writes, service-role boundaries and storage access policies remain explicit security-review blockers. No policies are defined or verified here. Supabase policy behavior has not been tested. Obtain independent review before implementation.

## 5. Member 1 recommendation

The recommendation is reflected in the proposed ownership, legacy handling, reference semantics, explicit file relationships and optional listing filter above. Canonical UUID mapping for external identifiers, file sharing and retention, and rollout details remain subject to team approval.

## Verification and approval gate

Earlier review ran Member 1's existing tests with 19 passing and five Member 2 metadata tests with five passing. Other Member 2 tests and Supabase tests were not run. No live database schema was inspected. This revision is documentation only. Wait for team approval before implementing migrations or changing shared types.
