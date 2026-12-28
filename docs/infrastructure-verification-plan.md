# WorkProof Atlas Infrastructure Verification Plan

## Scope and status

**All capabilities are unverified.** This is a proposed plan for an authorized, isolated environment using synthetic data only. No infrastructure tests have been executed. Do not connect to production or request credentials in chat. Member 2's validation contract and independent security review remain pending.

## 1. PostgreSQL and Supabase prerequisites

**Prerequisites** — An infrastructure owner identifies the isolated deployment, PostgreSQL version, supported platform features and test operators.

**Procedure**
1. Record the environment version and owner-confirmed availability of consistent snapshots, change capture, persistent storage and object operations.
2. Confirm operators have approved operational access for the planned isolated tests. Record platform restrictions and any unavailable operations without recording credentials.
3. Identify the durable spool and checkpoint location and the owners of their retention and recovery.

**Expected result** — A capability inventory with evidence and owners for every prerequisite.

**Failure criteria** — Missing access, unsupported facilities or unknown deployment limits block the affected tests.

## 2. Snapshot and change-stream boundary consistency

**Prerequisites** — Isolated database, synthetic event IDs, supported snapshot and change-capture facilities.

**Procedure**
1. Establish a consistent snapshot paired with a durable change-stream starting position using the platform-supported mechanism.
2. Read the baseline from the snapshot while other synthetic transactions insert, update and delete. Include a transaction begun before the snapshot that commits afterward and an aborted transaction.
3. Compare baseline rows and captured committed transactions against the synthetic workload. Interrupt the snapshot session and rehearse recovery.

**Expected result** — Every committed change is represented in the baseline or subsequent stream as appropriate, with no gaps or duplicate effects. Aborted changes are absent. A lost snapshot requires a new baseline when the original cannot be resumed.

**Failure criteria** — Unaccounted commits, inconsistent values, an unpaired stream position or silent substitution of a new snapshot block cutover.

## 3. Change-capture completeness and continuity

**Prerequisites** — A paired snapshot boundary, supported capture mechanism, durable destination and known synthetic workload.

**Procedure**
1. Capture committed inserts, multiple updates within a transaction, deletes and delete/reinsert sequences for the same ID.
2. Include concurrent transactions that commit in a different order from their start times.
3. Compare transaction boundaries, ordered operations, IDs and final values with the workload.
4. Restart capture before and after durable capture and before acknowledgement. Simulate an unavailable required range.

**Expected result** — All committed transactions are durably accounted for in source order. Redelivery is safe and an unavailable range stops replay.

**Failure criteria** — Missing or reordered effects, partial transactions, premature acknowledgement or a silently skipped range.

## 4. Retention and capacity measurement

**Prerequisites** — Representative synthetic workload profiles, measured capture volume, available durable capacity and an approved measurement period.

**Procedure**
1. Measure average and peak captured bytes per second, including transaction metadata and deletion markers.
2. Estimate retained volume for the baseline and backfill duration, cutover, the proposed seven-day post-cutover window and any recovery backlog or extension.
3. Include spool overhead, operational headroom and separate source-log retention requirements. Record assumptions about workload representativeness and maximum lag.
4. Compare the estimate with confirmed capacity and rehearse recovery from the oldest required position.

Estimate spool bytes as the measured retained-byte rate multiplied by the full retention interval, plus measured overhead and an agreed headroom allowance. Include the baseline-to-cutover duration and 604,800 seconds after cutover. Stress the estimate with the peak workload and recovery lag. Avoid double-counting metadata already included in the measured rate.

**Expected result** — A documented capacity calculation and recovery evidence support or reject the proposed window. Seven days remains unverified until measured.

**Failure criteria** — Insufficient capacity, unmeasured assumptions, missing oldest history or inability to recover within the agreed target.

## 5. Durable spool and checkpoint ordering

**Prerequisites** — Persistent spool and checkpoint store, known synthetic transactions and an isolated restart procedure.

**Procedure**
1. Persist complete captured transactions before acknowledging capture progress.
2. Apply each transaction or batch. Commit database writes and the replay checkpoint atomically when they share a transaction.
3. For an external checkpoint, commit writes first, persist the checkpoint second, and acknowledge progress last. Rehearse duplicate delivery after a crash between these steps.
4. Interrupt before commit, after commit and before checkpoint or acknowledgement. Restart and compare final state.

**Expected result** — Checkpoints never lead durable writes. Replays are idempotent, and incomplete transactions are not marked complete.

**Failure criteria** — Lost changes, partial completed batches, duplicate associations, stale overwrites or a checkpoint ahead of durable state.

## 6. Deletion-marker persistence

**Prerequisites** — Synthetic events and associations, capture of deletion identifiers and a durable retention window.

**Procedure**
1. Delete selected events after the baseline and capture event IDs, operation and commit position as markers.
2. Restart the consumer and replay through the markers, including a deletion followed by reinsertion of the same ID.
3. Verify markers remain available through reconciliation and the approved rollback window.

**Expected result** — Ordered replay produces the correct final state without resurrecting deleted associations. Markers survive restart for the required window.

**Failure criteria** — Missing identifiers, early expiry, incorrect reinsertion handling or recreated deleted records.

## 7. Object identity and file lifecycle

**Prerequisites** — Isolated synthetic objects, documented identity/version behavior and durable file lifecycle records.

**Procedure**
1. Register an object and create a replacement with a distinct identity or version. Exercise same-path replacement only if the storage system supports it safely.
2. Simulate removal interruption after the object operation but before outcome recording. Reconcile the intended object identity before marking the job complete.
3. Verify that a replacement and any shared object with retained associations remain intact. Test concurrent association changes during removal eligibility evaluation.
4. If exact identity or removal outcome cannot be established, retain an unresolved job for review.

For unversioned storage, verify whether immutable, non-reused object keys can identify the intended object throughout removal. If identity can change at a path and the platform cannot confirm the intended version at removal, block automated removal for that case.

**Expected result** — Only the intended object is removed. Completion requires confirmed removal or confirmed absence of that specific object and a reconciled lifecycle record.

**Failure criteria** — Replacement removal, deletion with retained associations, ambiguous identity treated as confirmed, or premature completion.

## 8. Synthetic backfill, cutover and rollback

**Prerequisites** — Verified isolated snapshot/capture facilities, synthetic ownership mappings, unresolved legacy rows and file associations. Member 2's contract remains pending.

**Procedure**
1. Establish the paired baseline and capture boundary. Backfill verified mappings in bounded, repeatable batches.
2. Introduce concurrent inserts, updates, deletions and conflicting ownership changes. Use conditional writes and unique association keys. Preserve unresolved NULL ownership.
3. Establish a final write barrier covering relevant writers, drain in-flight transactions and record the inclusive committed boundary. Replay through it.
4. Reconcile IDs, final values, ownership, file associations and counts at that boundary. Check optional candidate filtering and matching totals, including empty pages and unfiltered behavior.
5. Switch synthetic consumers only after acceptance. Introduce new writes after cutover, then rehearse rollback to the previous compatible contract while retaining and reconciling those writes and lifecycle changes.

Record the cutover position and all later committed changes. Verify the previous contract can represent the retained writes, or document a reconciliation path before switching back. Stop rollback if any committed write or file lifecycle change cannot be accounted for.

**Expected result** — Zero unexplained differences, stream gaps, duplicate links or stale overwrites. Post-cutover writes remain accounted for and accessible under the rollback contract.

**Failure criteria** — Any unproven boundary, unresolved replay failure, incompatible rollback contract or lost post-cutover write blocks cutover.

## 9. Failure-injection matrix

**Prerequisites** — Isolated synthetic environment, known expected state and a recovery owner. No live infrastructure is to be used.

| Scenario | Procedure | Expected result | Failure criteria |
|---|---|---|---|
| Snapshot loss | Interrupt the snapshot session | Stop or establish a new reconciled baseline | Silent replacement of the baseline |
| Boundary transaction | Commit a transaction spanning the snapshot | Account for its committed effect once | Missing or duplicate effect |
| Capture interruption | Stop before and after durable spool persistence | Resume from the last durable position | Acknowledgement ahead of persistence |
| Batch interruption | Stop before commit and after commit before checkpoint acknowledgement | Rollback or safe idempotent replay | Lost writes or duplicate associations |
| Expired history | Make a required range unavailable in the isolated rehearsal | Stop replay; use a verified complete copy or rebaseline | Skipping the gap |
| Deletion and reinsertion | Delete then reinsert the same synthetic ID | Final state follows commit order | Stale deletion or resurrection |
| Ownership conflict | Change ownership during a batch | Preserve newer value and record conflict | Stale overwrite |
| Object ambiguity | Interrupt removal and introduce a replacement | Reconcile exact identity; retain replacement | Wrong object removed or assumed success |
| Shared object | Retain an association during removal evaluation | Retain the object | Physical deletion with retained association |
| Post-cutover writes | Write after cutover, then roll back | Preserve and reconcile all committed writes | Missing writes or incompatible prior contract |

## 10. Evidence and verification gate

**Prerequisites** — Completed isolated test records and designated reviewers.

**Procedure**
1. Record environment/version, operator, date, synthetic dataset, procedure, expected and observed outcomes, exact boundaries, checkpoints and exceptions.
2. Record capacity measurements, retention assumptions, deletion markers, object identities and rollback reconciliation evidence.
3. Have the responsible owner review the evidence for each capability. Record limitations and unresolved failures.

**Expected result** — Mark a capability verified only after the relevant evidence supports its acceptance criteria. Record the reviewer and scope of verification.

**Failure criteria** — Missing evidence, unresolved failures or undocumented assumptions leave the capability unverified. Infrastructure verification does not establish database implementation or security approval.

**Current disposition** — All infrastructure capabilities and the seven-day retention assumption remain unverified. Member 2's validation decisions and independent security review remain separate pending requirements.
