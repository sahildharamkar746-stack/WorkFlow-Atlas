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

**Proposed continuity protocol** — Where supported, the database owner establishes a logical replication slot and its paired exported snapshot and consistent start position. Import that snapshot into the baseline read transaction before its first query, while the export remains valid. Scan immutable event IDs under that one snapshot. Start capture from the paired position and retain complete committed transactions while the scan runs. Record the source identity, run ID, boundary and snapshot lifetime. A transaction spanning the boundary must be accounted for exactly once according to the paired snapshot/stream semantics. Do not substitute a separately sampled WAL position or client timestamp.

Verify the deployment's actual snapshot export/import, slot and decoding semantics, permissions and retention limits before choosing this option. If pairing or continuity cannot be demonstrated, use an approved write pause or equivalent verified protocol. A lost snapshot or stream gap invalidates that run's boundary. Rebaseline and reconcile prior writes rather than resuming under a different snapshot.

## 3. Change-capture completeness and continuity

**Prerequisites** — A paired snapshot boundary, supported capture mechanism, durable destination and known synthetic workload.

**Procedure**
1. Capture committed inserts, multiple updates within a transaction, deletes and delete/reinsert sequences for the same ID.
2. Include concurrent transactions that commit in a different order from their start times.
3. Compare transaction boundaries, ordered operations, IDs and final values with the workload.
4. Restart capture before and after durable capture and before acknowledgement. Simulate an unavailable required range.

**Expected result** — All committed transactions are durably accounted for in source order. Redelivery is safe and an unavailable range stops replay.

**Failure criteria** — Missing or reordered effects, partial transactions, premature acknowledgement or a silently skipped range.

**Proposed ordering and identity** — Buffer transaction fragments until commit and discard aborted transactions. Preserve source commit order and operation order within each transaction. Record a stable source/stream identity and commit position for each complete transaction, with operation ordinals where individual changes need identities. Deduplicate redelivered transactions by that identity. Verify the chosen decoder's actual position and ordering semantics; transaction IDs alone are insufficient as durable identities. Include changes made by the backfill itself and verify coverage of every relevant writer.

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

**Proposed expiry policy** — Retain the complete durable spool, including deletion markers, from the paired baseline through reconciliation and cutover plus the proposed seven days (604,800 seconds). Extend retention for unresolved recovery or rollback work. Track the oldest required and oldest available positions, lag, capacity and recovery time. Agree alert and stop thresholds before execution. If required history expires or continuity cannot be proven, stop replay and cutover. Resume only from a verified complete retained copy; otherwise take a new paired snapshot and reconcile earlier writes. No lossless recovery is assumed after a gap.

Calculate the full interval from baseline through the end of the rollback window, including recovery extensions. Use measured retained-byte rates and peak/backlog stress cases, add measured overhead and headroom, and budget source WAL separately from spool storage. Seven days, storage capacity and recovery targets remain proposals until the owners verify them.

## 5. Durable spool and checkpoint ordering

**Prerequisites** — Persistent spool and checkpoint store, known synthetic transactions and an isolated restart procedure.

**Procedure**
1. Persist complete captured transactions before acknowledging capture progress.
2. Apply each transaction or batch. Commit database writes and the replay checkpoint atomically when they share a transaction.
3. For an external checkpoint, commit writes first, persist the checkpoint second, and acknowledge progress last. Rehearse duplicate delivery after a crash between these steps.
4. Interrupt before commit, after commit and before checkpoint or acknowledgement. Restart and compare final state.

**Expected result** — Checkpoints never lead durable writes. Replays are idempotent, and incomplete transactions are not marked complete.

**Failure criteria** — Lost changes, partial completed batches, duplicate associations, stale overwrites or a checkpoint ahead of durable state.

**Proposed durability protocol** — Persist complete committed source transactions to the durable spool before acknowledging capture progress. Keep capture acknowledgement separate from the applied replay checkpoint. Apply transactions in source order. Where possible, commit target effects, a unique applied-transaction receipt and the replay checkpoint in one target transaction. Enforce unique event/association keys and compare conflicting values rather than overwriting them. Update ownership only if the current fields are still NULL and the verified mapping still applies.

If the checkpoint is external, commit effects and the durable receipt first, persist the checkpoint second, then acknowledge replay progress. After an uncertain commit, consult the durable receipt and target state before retrying. A committed receipt makes redelivery a no-op; an absent receipt permits retry only when the target transaction is known not to have committed. Stop on ambiguous or inconsistent state. Never advance a checkpoint past an uncommitted transaction. If atomic effects and receipts cannot be established, require a separately verified equivalent before replay. Test duplicate and delayed deliveries against newer state.

Use durable run and batch identities and immutable scan keys. Record batch checkpoints after completed writes, atomically where supported. A crash between commit and external checkpoint may repeat a batch; the same conditional writes and unique keys must make that repetition safe. Resume only with a valid baseline and retained history.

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

**Proposed deletion gate** — Record the intended bucket, key and immutable object version or equivalent identity with the removal job. Verify whether the deployed storage API can delete that exact version or enforce an atomic identity precondition at deletion. A separate read followed by an unconditional delete is insufficient when a replacement can race it. For unversioned objects, require an enforced non-reuse rule for immutable keys and evidence that every writer respects it. If neither guarantee is available, stop automated removal and retain the job for manual review.

For shared objects, coordinate the last-retained-association check with concurrent attachments and removal eligibility. The object lifecycle owner is responsible for physical deletion after retention obligations and all associations are resolved. Record an uncertain outcome for reconciliation. Complete the job only after the intended identity is confirmed removed or absent and the lifecycle record agrees. Preserve replacement records and their historical links.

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

**Proposed rollback protocol** — Establish a rollback write barrier across all relevant writers, drain in-flight transactions and record the inclusive committed rollback position. Capture and reconcile every committed change since the cutover position, including ownership, file associations, removals and replacements. Check the previous contract can represent the retained state, or obtain an approved reconciliation path before switching consumers. Keep additive data and lifecycle outcomes. Switch back only after replay and reconciliation reach the rollback boundary with no unexplained differences, gaps or unresolved external operations. Resume compatible writers after the switch. If a post-cutover write cannot be represented or accounted for, stop rollback and retain the current contract for review.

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

### Additional failure-injection scenarios

These are proposed isolated rehearsals. Record the evidence below for each run. A missing observation is a failed or unverified case, never a pass.

| Scenario | Injection procedure | Expected system behavior | Observable evidence | Pass/fail criteria |
|---|---|---|---|---|
| Spool corruption or missing range | In an isolated copy, corrupt a spool segment or remove a required position after a known checkpoint. | Stop replay at the last verified position. Resume only from a verified complete copy or a new reconciled baseline. | Segment integrity and continuity results, last durable checkpoint, gap report and recovery decision. | Pass if no gap is skipped and no checkpoint advances across it. Fail if replay continues or effects are silently omitted. |
| Commit before checkpoint | Interrupt after target writes commit but before the external checkpoint or acknowledgement is persisted. Restart with duplicate delivery. | Consult the durable receipt and target state. Replay as a no-op when already applied; stop if outcome is ambiguous. | Transaction identity, receipt, before/after checkpoints, row and association counts and values. | Pass if the final state matches one application with no stale overwrite. Fail on duplicate effects, lost writes or premature acknowledgement. |
| Retention capacity exhaustion | Simulate the agreed spool budget or source-log retention limit while capture is behind. | Stop before losing required history and preserve the last verified position. Rebaseline if continuity is lost. | Capacity and lag measurements, oldest required/available positions, stop reason and recovery record. | Pass if the stop precedes loss or a gap is detected and blocks replay. Fail if missing history is treated as complete. |
| Abandoned removal job | Stop a worker after entering processing, both before and after the object operation. Restart the worker. | Reconcile the exact object outcome before retrying or completing. Escalate ambiguous outcomes. | Job state and attempts, object identity and observed outcome, lifecycle record and retry decision. | Pass if no duplicate or premature removal occurs and the outcome is recorded. Fail on blind retry or false completion. |
| Concurrent replacement | Replace the intended object between identity inspection and removal in a controlled synthetic run. | Remove only the intended version when supported. Otherwise stop automated removal and retain the replacement. | Intended and observed identities, conditional operation outcome, replacement state and job result. | Pass if the replacement remains intact and ambiguous identity blocks completion. Fail if the replacement is removed or success is assumed. |
| Interrupted cutover | Stop the rollout after establishing the write barrier but before switching consumers. Include an in-flight synthetic transaction. | Keep the previous contract active, account for committed writes and release or resume the barrier only under the recorded recovery decision. | Barrier and drain records, committed boundary, consumer state, checkpoints and reconciled counts. | Pass if the previous contract remains usable and all commits are accounted for. Fail on an unproven boundary or lost write. |
| Incompatible post-cutover write | Add a synthetic post-cutover record or lifecycle change the prior contract cannot represent, then request rollback. | Stop the switch back until an approved reconciliation path accounts for the change. Retain the committed data and external outcomes. | Cutover and rollback positions, incompatible change inventory, compatibility result and stop decision. | Pass if rollback is blocked without losing data. Fail if consumers switch back while any committed change is unaccounted for. |

## 10. Evidence and verification gate

**Prerequisites** — Completed isolated test records and designated reviewers.

**Procedure**
1. Record environment/version, operator, date, synthetic dataset, procedure, expected and observed outcomes, exact boundaries, checkpoints and exceptions.
2. Record capacity measurements, retention assumptions, deletion markers, object identities and rollback reconciliation evidence.
3. Have the responsible owner review the evidence for each capability. Record limitations and unresolved failures.

**Expected result** — Mark a capability verified only after the relevant evidence supports its acceptance criteria. Record the reviewer and scope of verification.

**Failure criteria** — Missing evidence, unresolved failures or undocumented assumptions leave the capability unverified. Infrastructure verification does not establish database implementation or security approval.

**Current disposition** — All infrastructure capabilities and the seven-day retention assumption remain unverified. Member 2's validation decisions and independent security review remain separate pending requirements.
