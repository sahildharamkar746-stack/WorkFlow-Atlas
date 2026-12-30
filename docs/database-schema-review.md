> **Historical Context Note (Added 2026-12-31):** This document is an earlier contributor snapshot authored by `Samarth-Kathar` (`origin/feature/database-schema`, 2026-12-28). Subsequent security, migration (`20261229010000`–`20261229070000`), F01–F07 remediation, and Phase 6D backup/recovery work are documented separately in `docs/avrl/*` and `STAGING_EXECUTION_SECURITY_AUDIT.md`.

# WorkProof Atlas Database Decision Register

## Final review register

### Decision labels

- **Confirmed** records behavior observed in the inspected source or a reported Member 1 finding.
- **Recommended** identifies a proposed design or rollout method.
- **Requires team approval** identifies a decision that remains open. Member 2 and security decisions remain pending.

This register follows the reported completion of Member 1's compatibility review of `813d74273abef1ff8a524406815939942447f3a5`. It records implementation evidence and recommendations for team approval. No approval to implement migrations has been recorded.

## 1. Confirmed compatibility findings

The inspected Member 1 implementation at `a979f22` generates UUID event IDs, stores a required descriptive/external reference string and lists events in descending timestamp/ID order. Its migration has no candidate or actor foreign keys. Its list response contains `data` and `pagination: { limit, offset, total }`. The changes from `e98ec68` through `a979f22` cover documentation and tests, with no application or migration changes.

Member 1's reported recommendation distinguishes candidate ownership from actor identity, excludes delegated submissions for now, retains nullable historical ownership and keeps file registration separate from reference text. Candidate filtering and the candidate history index are proposed changes. They are not present in the inspected implementation.

The inspected Member 2 ref `47390ea` accepts text event IDs and proposes separate validation persistence. A resolved event foreign key is not implemented there. Local refs were used for this assessment. Remote freshness and live database state have not been verified for this register.

## 2. Ownership decisions awaiting approval

**Recommended** — The following ownership model requires team approval.

| Decision | Recommendation | Approval needed |
|---|---|---|
| Candidate | `candidate_id uuid` identifies the owner. Propose an account FK to `auth.users(id)` while no separate candidate entity exists. | Team identity model |
| Actor | `actor_id uuid` identifies the submitting account. For new self-submissions, candidate and actor identify the same account. Delegation remains unsupported. | Team submission contract and semantics for later edits |
| Legacy rows | Leave unknown ownership NULL. Backfill only from verified mappings. Keep unresolved rows in a reconciliation inventory. | Data owner approval of mappings and exceptions |
| Deletion | Propose RESTRICT for referenced accounts until retention and account deletion requirements are agreed. | Team retention decision |

Require ownership for new self-submissions once compatible writers are deployed. Do not impose global non-null constraints while unresolved legacy records remain without an approved exception strategy.

## 3. Candidate filter and pagination

**Confirmed** — The existing query validation accepts limit and offset. The repository orders by timestamp and ID, requests an exact count, and handles an out-of-range offset by checking the count before returning an empty page. The response envelope is `{ data, pagination: { limit, offset, total } }`.

**Recommended** — Add optional `candidateId` to query validation as a UUID, with invalid values returning the existing invalid-request response. Pass the parsed value through the repository contract. Apply the same candidate equality predicate to the page query, exact total count and any fallback count query. On the existing out-of-range response (`PGRST103`), return an empty page only when the filtered count confirms the offset is at or beyond the total. Propagate other failures. Keep limit, offset, ordering and the response envelope unchanged.

**Recommended** — Candidate history and unfiltered listing behavior

- Candidate filtering is optional. When supplied, apply the same candidate predicate to the page and total count. NULL ownership never matches a candidate.
- Preserve the existing `{ data, pagination: { limit, offset, total } }` envelope, defaults and ordering when the filter is omitted.
- Use the proposed `(candidate_id, timestamp desc, id desc)` index for candidate history. Retain the global timestamp/ID index.
- Without `candidateId`, retain the existing unfiltered query, count and fallback behavior. NULL ownership never matches a candidate.
- **Requires team approval** — Confirm the query parameter and repository contract with Member 1. Cursor pagination would require a separate decision.

## 4. Files and lifecycle

**Confirmed** — The inspected reference is text. The existing implementation does not establish a registered-file relationship.

**Recommended** — Keep `evidence_reference` as descriptive or external text. Give registered files their own UUID and an explicit event FK. Do not infer file associations from the reference.

**Recommended** — The following lifecycle choices require team approval.

| Decision | Recommendation and open question |
|---|---|
| Cardinality | Start with one event to many files. A unique `(bucket, object_key)` would assign each stored object to one file record. Approve whether this restriction is appropriate. |
| Sharing | If an object can be attached to multiple events, separate objects from event associations and use a composite key for the association. Decide ownership across associations first. |
| Replacement | Prefer a new file record for a replacement to preserve historical references. Confirm whether a supersession link is required and how old objects are retained. |
| Deletion and retention | Propose RESTRICT for file-to-event references. Agree retention periods, account deletion and object removal responsibility. Reconcile partial database and object operations before declaring removal complete. |

**Recommended** — Persist pending removal in a separate durable file-removal job record linked to the file ID, with a unique active job per file, state, attempt count and timestamps. Retain the object location needed for reconciliation until removal is confirmed. Record failures and retries there. If the file row must survive for audit, retain it after removal with a lifecycle state. A file-row state alone is an alternative if a separate job history is unnecessary.

**Requires team approval** — Choose the removal-state model, retention periods and responsibility for retries. Decide between one file record per object with a single event FK and a separate object table with an event/file association keyed by the pair. For validation attempts, choose no file link, a nullable file FK for one file, or an attempt/file association for multiple files. Member 2 must confirm the required attempt semantics before any link is adopted.

File metadata and stored object existence remain separate concerns. Storage access policy is pending independent review.

## 5. Validation persistence reserved for Member 2

**Requires team approval** — Member 2 must confirm the contract before a persistence design is selected.

The following decisions remain open. No final contract is inferred from the proposed SQL.

- Does validation require an existing event, or can it precede event creation? How should missing, malformed or external IDs be retained?
- Confirm canonical UUID linkage and separate submitted text identifiers. A nullable event FK is recommended only for resolved events.
- Confirm status vocabulary, `valid` derivation, issue structure and `issues` versus `failure_reasons` mapping.
- Align duration, text and timestamp rules with Member 1. Decide whether schema version means submitted or supported version.
- Decide whether a result retains file metadata or a durable file ID.
- Confirm idempotency, retry and revalidation semantics, including version changes and duplicate-key responses.
- Confirm retention of failed incomplete submissions and behavior when an event is deleted.

## 6. Concurrent writes during backfill

**Confirmed** — Event `timestamp` is supplied by the client. The inspected event migration has no database insertion timestamp, so it cannot establish a historical insertion boundary by itself.

**Recommended** — Establish a consistent database snapshot and record a corresponding database change-stream position or equivalent durable change-log boundary. Where insertion metadata exists, use the database-generated insertion time to inventory rows. For future rows, consider a database-generated `inserted_at timestamptz`. Use the snapshot and change position to establish the authoritative boundary. Do not invent insertion times for legacy rows or use event timestamps as the backfill watermark. A database timestamp alone is not a commit-order guarantee.

Capture inserts, updates and deletes from the snapshot boundary through cutover, including deletion identifiers. Reconcile changes by event ID and commit order. Recheck ownership against current row state before writing. Skip deleted rows, preserve newer values and queue conflicting mappings for review. If a consistent snapshot and change capture cannot be established, require an approved write pause or equivalent reconciliation procedure before cutover.

**Recommended** — Rollout sequence for approval

1. Inventory the deployed schema and establish a baseline of IDs and ownership mapping coverage. Rehearse on synthetic data.
2. Add nullable ownership columns and supporting structures without removing existing fields. Deploy compatible writers that populate ownership for new events before starting the backfill. Account for any remaining old writers before cutover.
3. Backfill the snapshot in bounded, resumable batches using verified mappings. Update only rows whose relevant ownership fields remain NULL. Use conditional updates to avoid overwriting concurrent writes. Record checkpoints and conflicts for reconciliation. Enforce one ownership value per event row and unique association keys for any file links. Use atomic conflict handling on those keys so reruns cannot duplicate links. Treat conflicting mappings as exceptions.
4. Recheck rows changed or inserted during the backfill window. Reconcile current IDs and counts against the baseline plus recorded concurrent changes. Resolve conflicts and retry failures before switching reads.
5. Accept when populated FKs resolve, no ownership was overwritten, mapped and unresolved counts reconcile, reruns are idempotent, and candidate histories exclude NULL owners with stable ordering and correct totals.
6. Keep unresolved ownership nullable. Enforce requirements for new writes only after compatible writers are in place. Consider global non-null constraints only after exceptions are resolved or an approved alternative is documented.

**Requires team approval** — Select the snapshot/change-capture mechanism, retention window and cutover boundary. Verify that replay covers concurrent inserts, updates and deletions and that repeated batches produce no duplicate associations. Reconcile baseline plus changes against current IDs and counts before accepting the backfill.

**Recommended** — Rollback returns consumers to the prior compatible contract while retaining additive data and post-cutover writes. Reconcile new records and checkpoints before resuming. Any later removal requires a verified export and separate approval.

## 7. Security-review blockers

**Requires team approval** — Independent security review remains outstanding.

Candidate-owned RLS, authorized writes, service-role boundaries and storage access policies require independent security review. No policies are defined or verified here. Supabase policy behavior has not been tested. These blockers must be resolved before enabling the proposed paths.

## 8. Required approvals before migrations

**Requires team approval** — Record the following decisions before implementation.

- **Member 1 and team** — confirm the ownership and actor contract, unsupported delegation, optional filter and unchanged pagination envelope, canonical IDs and reference semantics.
- **Data owner and team** — approve legacy mapping evidence, unresolved-row handling, file cardinality, sharing, replacement, deletion and retention.
- **Member 2** — confirm validation linkage, status and issue schema, version semantics, idempotency, failed-attempt retention and file association decisions.
- **Security reviewer** — independently approve the outstanding RLS, service-role and storage requirements.
- **Migration owner and team** — approve the additive rollout, concurrent-write strategy, backfill acceptance criteria, rollback and cutover gates.

No migration may be treated as approved by this register alone. Record each approval and any exceptions before implementation.

## Verification

The earlier review ran Member 1's existing tests with 19 passing and five Member 2 metadata tests with five passing. Other Member 2 tests and Supabase tests were not run. No live database schema was inspected. This register changes documentation only.

## 9. Final implementation-decision proposal

Member 1's focused design-document review is reported complete. The options below are recommendations for team review. Decision owners are proposed approvers and do not represent recorded sign-off. No migration or implementation is authorized by this proposal.

### 9.1 Snapshot and change capture

- **Recommended option** — Use a consistent PostgreSQL snapshot paired with a durable change-stream position, such as logical decoding where the deployment supports it. Capture inserts, updates and deletes through cutover. Record the snapshot boundary, replay checkpoint and final cutover position. Use database insertion metadata for new rows when available, with the snapshot and commit position as the authoritative boundary. Do not derive insertion order from event timestamps.
- **Retention window** — Retain captured changes from the snapshot boundary through reconciliation and a proposed seven-day post-cutover rollback window. Confirm that duration and a capacity budget with the migration owner before starting. Monitor lag and retained volume. Pause the rollout if the budget is exceeded. At cutover, use a recorded final write barrier and confirm replay has reached it before switching consumers.
- **Alternatives considered** — A durable database change log with equivalent ordering and deletion coverage, or a controlled write pause during the snapshot and reconciliation.
- **Risks and trade-offs** — Change capture reduces downtime and adds operational complexity and retention pressure. A write pause simplifies reconciliation and interrupts writes. A timestamp alone cannot guarantee commit ordering.
- **Decision owner** — Migration owner and database operations.
- **Team approval** — Required for mechanism, retention duration, capacity and cutover gates. Cut over only after replay reaches the recorded boundary and reconciliation passes.

### 9.2 Ownership mapping and legacy records

- **Recommended option** — Keep candidate and actor as separate fields. For new self-submissions both identify the same account. Delegated submissions remain unsupported. Backfill only verified mappings using conditional updates on still-NULL fields. Leave unresolved legacy ownership NULL and track exceptions separately. Exclude NULL owners from candidate-specific history.
- **Alternatives considered** — Leave all legacy ownership unresolved, or backfill a reviewed subset in a later phase. Inferred ownership from persona or reference text is not a reliable mapping.
- **Risks and trade-offs** — Nullable ownership leaves incomplete history. Incorrect mappings can misattribute evidence. Conditional writes may reveal conflicts that require manual review.
- **Decision owner** — Data owner with Member 1.
- **Team approval** — Required for mapping evidence, exception disposition and the point at which new writes must carry ownership. Global non-null constraints remain deferred while unresolved records exist.

### 9.3 File-removal state and retries

- **Recommended option** — Store removal work in a durable job table linked to the file ID. Record state, attempt count, next attempt time, last error and timestamps. Proposed states are pending, processing, retry wait, completed and manual review. Allow one active removal job per file. Start with up to five attempts and increasing delays, then mark the job for manual review. Preserve the object location and file record until removal is confirmed. Reconcile an already absent object as a completed removal only after confirming the intended object identity.
- **Alternatives considered** — Store state on the file row, or use an external job system with a durable database record of the outcome.
- **Risks and trade-offs** — A job table adds state and operational work but preserves retry history. File-row state is simpler and offers less detail for repeated attempts. Database and object deletion can succeed independently.
- **Decision owner** — Data owner and storage operations.
- **Team approval** — Required for state transitions, retry limits, retention and manual escalation.

### 9.4 File sharing and associations

- **Recommended option** — Start with one event to many file records and one owning event per stored object. Make `(bucket, object_key)` unique. If sharing is approved, separate stored objects from event associations and use a unique composite event/object key. Keep `evidence_reference` descriptive.
- **Alternatives considered** — Shared objects with a join table from the start, or independent copies for each event.
- **Risks and trade-offs** — Single ownership simplifies lifecycle decisions and limits reuse. A join table supports reuse and requires explicit ownership and deletion rules across associations. Copies increase storage and reconciliation work.
- **Decision owner** — Data owner and Member 1, with Member 2 for validation links.
- **Team approval** — Required for cardinality and sharing. Any validation-attempt file link remains pending Member 2's confirmation.

### 9.5 Replacement and supersession

- **Recommended option** — Register a replacement as a new file record. Preserve the previous record and object reference during the retention period. If a supersession link is approved, use a nullable self-reference to the prior file and reject cycles. Keep historical validation associations attached to the original file unless Member 2 specifies otherwise.
- **Alternatives considered** — Replace the object in place, or create new records without an explicit supersession link.
- **Risks and trade-offs** — New records preserve history and consume additional storage. In-place replacement loses a reliable view of what an earlier attempt referenced. A supersession link adds lifecycle complexity.
- **Decision owner** — Data owner with Member 1 and Member 2 for historical references.
- **Team approval** — Required for supersession semantics, retention and eventual removal.

### 9.6 Validation persistence decisions

- **Recommended option** — Keep the validation design provisional until Member 2 confirms event linkage, submitted text IDs, status and issue schema, schema version meaning, idempotency, failed-attempt retention and file association cardinality. Record those decisions here before finalizing constraints.
- **Alternatives considered** — A nullable event FK for unresolved attempts versus requiring an existing event. For files, no link, a nullable single-file FK or a join table are options pending the contract.
- **Risks and trade-offs** — Requiring an event can prevent recording incomplete submissions. Nullable links preserve attempts but require reconciliation. Premature file or status constraints could conflict with the final API contract.
- **Decision owner** — Member 2, with Member 1 for event contract alignment.
- **Team approval** — Required. Member 2's decisions remain pending and no option is treated as confirmed.

The existing security-review blockers remain open. Submit this proposal for team review before any commit or implementation.

## 10. Blocking technical proposal — backfill and cutover

**Recommended** — The following is a proposed execution design for review. The deployment's logical decoding, snapshot export and durable log facilities have not been verified. The migration owner must select and rehearse a supported mechanism before execution.

### 10.1 Snapshot consistency

- **Option** — Pair a PostgreSQL consistent snapshot with the change-stream position from which subsequent committed changes can be replayed. Where supported, export a snapshot from the logical replication setup and import it into the read transaction before reading rows. Scan by immutable event ID. Record the snapshot identity, start position and run ID. Avoid treating client event timestamps as insertion order.
- **Operational requirements** — Verify snapshot export/import support, transaction lifetime limits and capacity for retained WAL. Keep the snapshot valid until the scan completes. Record baseline IDs and verified ownership mappings.
- **Failure modes** — If the snapshot expires or its transaction is lost, do not resume a scan against a different snapshot under the old baseline. Start a new run and reconcile previously applied changes.
- **Trade-offs** — A consistent snapshot supports a reproducible baseline but can retain old row versions. A controlled write pause is the fallback if the deployment cannot pair a snapshot with a durable change position. Independent paginated reads alone can miss concurrent changes.

### 10.2 Change capture

- **Option** — Prefer a supported logical decoding stream with a durable consumer spool. Persist committed changes, transaction boundaries and positions before acknowledging progress. Alternatively, use a transactional change-log table that records all relevant mutations in the same transaction as the source write.
- **Operational requirements** — Confirm deployment support and operational ownership. Capture event IDs, operation type, ordering information and required row values. Monitor capture lag, stream continuity and spool capacity. Include changes made by backfill itself in the replay design.
- **Failure modes** — A stream gap, lost slot or unavailable spool invalidates continuity. Stop cutover and recover from a verified retained position or start a new consistent snapshot. Never silently skip a gap.
- **Trade-offs** — Logical decoding reduces application changes but depends on database facilities and retention capacity. A transactional log needs coverage of every writer and adds write overhead.

### 10.3 Retention and recovery guarantees

- **Option** — Retain the durable change spool from the snapshot boundary until reconciliation and the proposed seven-day rollback window have ended. Size the budget using measured write volume and worst-case lag. Retain source WAL only as required for durable capture, within the deployment's capacity.
- **Operational requirements** — Propose retention through cutover plus seven days, and longer if reconciliation or an unresolved rollback requires it. Agree the duration, storage budget, recovery time target and alert thresholds with the migration owner. Rehearse restart from the durable checkpoint and verify the oldest required position remains available. This is a proposed window, not a verified infrastructure guarantee.
- **Failure modes** — If retention is exhausted or the spool is corrupt, pause the rollout. Resume only from a verified complete retained copy covering the checkpoint and all required positions. Otherwise establish a new consistent snapshot and stream boundary, reconcile prior writes and repeat acceptance checks. Do not advance across the gap. No lossless recovery guarantee applies after a required range is lost.
- **Trade-offs** — Longer retention improves recovery options and increases storage use. The seven-day window is a proposal and requires approval.

### 10.4 Deletion tracking

- **Option** — Record a deletion marker containing the event ID and commit position. Replay deletion markers in order. Skip snapshot rows deleted since the baseline and avoid recreating their ownership or file associations.
- **Operational requirements** — Verify the capture mechanism includes the primary key on deletes. Persist the event ID, operation and commit position as a deletion marker in the durable spool. Retain markers from the snapshot boundary through reconciliation and the full approved rollback window, including any extension for unresolved work. Reconcile dependent file and validation records according to the approved lifecycle decisions. Do not infer deletion from a missing page.
- **Failure modes** — Missing deletion markers can resurrect stale associations. If deletion coverage cannot be demonstrated, stop and reconcile against a fresh consistent baseline or use a write pause.
- **Trade-offs** — Tombstones add retained state but make deletion explicit. Comparing only current row counts cannot identify every deleted ID.

### 10.5 Replay and cutover boundary

- **Option** — Replay committed transactions in source order using a durable position. Apply conditional ownership updates only while ownership is NULL and mappings still match. Preserve newer values and record conflicts. Avoid feedback loops from backfill-generated changes through idempotent handling or an identified change origin.
- **Operational requirements** — Establish a short final write barrier covering all relevant writers and wait for in-flight transactions to finish. Record the resulting committed stream position as the inclusive cutover boundary. Drain replay through that position and persist the checkpoint. At the same boundary reconcile event IDs, inserts, updates, deletes, ownership, file links and counts. Switch consumers only with zero unexplained differences, unresolved replay failures or stream gaps. Resume writes using the agreed compatible contract. Record the boundary and acceptance evidence.
- **Failure modes** — If lag remains, a conflict is unresolved or the boundary cannot be proven, do not switch. Keep the previous contract active and retry after reconciliation. Preserve additive writes during rollback.
- **Trade-offs** — A brief barrier simplifies proof of completeness and may delay writes. A fully online handoff avoids the pause but needs an independently verified coordination protocol.

### 10.6 Interrupted-batch recovery

- **Option** — Give each run and batch a durable identity. Record the last completed key, input snapshot or stream boundary, applied counts and conflicts. Write the checkpoint only after the batch writes succeed, in the same transaction when possible. Commit writes and checkpoint atomically. If the checkpoint is external, commit database writes first, then persist the checkpoint, then acknowledge external replay progress. Never checkpoint or acknowledge ahead of completed durable writes.
- **Operational requirements** — Use bounded batches ordered by immutable keys. On restart, verify the run's snapshot and retained log are still valid. Resume from the last committed checkpoint and safely retry an uncertain batch.
- **Failure modes** — A crash before commit rolls back the batch. A crash after commit but before acknowledgement may cause replay. If the original snapshot is unavailable, restart from a new baseline and reconcile prior writes.
- **Trade-offs** — Atomic checkpoints simplify recovery and increase transaction work. External checkpoints require at-least-once replay and idempotent writes.

### 10.7 Duplicate prevention

- **Option** — Use the event primary key for ownership updates and unique keys for file associations. If sharing is approved, use a unique event/file pair. Apply inserts atomically on the approved unique key and compare existing values on conflict. Treat different ownership or file mappings as exceptions.
- **Operational requirements** — Rehearse duplicate delivery, interrupted commits and full batch reruns with synthetic data. Check that replay does not create additional associations or overwrite newer ownership.
- **Failure modes** — Replayed messages may arrive more than once. A blind conflict update can overwrite a valid mapping. Reject mismatches for review and retain the checkpoint for investigation.
- **Trade-offs** — Unique constraints and conditional writes allow safe retries. They cannot resolve ambiguous ownership without an authoritative mapping.

**Requires team approval** — The migration owner and database operations must confirm mechanism support, retention and recovery targets, cutover barrier, reconciliation evidence and rollback procedure. No live database behavior has been verified.

## 11. Non-blocking lifecycle decisions

### File-removal transitions

**Recommended** — Use a durable job with transitions from pending to processing, then completed on confirmed removal or retry wait on a transient failure. A retry returns to pending when due. After the approved attempt limit, or on a permanent failure, move to manual review. Recover abandoned processing jobs after checking their outcome. Mark completed only after the intended object version is confirmed removed or already absent and the file lifecycle record is reconciled. Keep the object identity and attempt history through the approved retention window.

**Alternatives and trade-offs** — File-row state is simpler but offers less attempt history. An external job system needs a durable outcome record. Ambiguous deletion outcomes require reconciliation before another attempt.

**Owner and approval** — Data owner and storage operations approve states, retry limits, processing timeout and escalation.

### Shared-file deletion responsibility

**Recommended** — With single ownership, the file lifecycle owner coordinates removal. If sharing is approved, assign one object lifecycle owner responsible for physical deletion. An event owner may request detachment of its association. While any retained association remains, the lifecycle owner must retain the object. Coordinate the last-association check and removal eligibility with concurrent attachments. Delete only after the last retained association and retention obligations are resolved.

**Alternatives and trade-offs** — Independent copies simplify ownership at higher storage cost. A shared object reduces duplication but requires coordination of concurrent attachment and removal.

**Owner and approval** — Data owner and Member 1 approve sharing and deletion responsibility. Member 2 must confirm any validation links that affect retention.

### Supersession semantics

**Recommended** — Create a new file record for replacement and preserve the original identity. When the system must represent an explicit replacement, record a nullable predecessor FK on the new record and disallow cycles. Unlinked files remain independent records with no inferred supersession. Confirm whether multiple successors are permitted. Keep historical references unchanged pending Member 2's decision on validation associations.

**Alternatives and trade-offs** — In-place replacement obscures prior content. Unlinked versions preserve files but make the replacement history harder to reconstruct.

**Owner and approval** — Data owner and Member 1 approve whether explicit supersession is required, its cardinality and retention. Member 2 confirms validation linkage. These decisions remain pending.
