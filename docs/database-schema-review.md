# WorkProof Atlas Database Decision Register

## Final review register

### Decision labels

- **Confirmed** records behavior observed in the inspected source or a reported Member 1 finding.
- **Recommended** identifies a proposed design or rollout method.
- **Requires team approval** identifies a decision that remains open. Member 2 and security decisions remain pending.

This register follows the reported completion of Member 1's compatibility review of `813d74273abef1ff8a524406815939942447f3a5`. It records implementation evidence and recommendations for team approval. No approval to implement migrations has been recorded.

## 1. Confirmed compatibility findings

The inspected Member 1 implementation at local tracking ref `e98ec68` generates UUID event IDs, stores a required descriptive/external reference string and lists events in descending timestamp/ID order. Its migration has no candidate or actor foreign keys. Its list response contains `data` and `pagination: { limit, offset, total }`.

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
