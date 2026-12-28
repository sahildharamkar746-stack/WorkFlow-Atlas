# Infrastructure readiness assessment

## Scope and sources

This is a documentation-only assessment. It does not establish that any infrastructure capability works or authorize execution. No infrastructure tests, migrations or live database inspection were performed.

The reviewed sources are Member 1's evidence API and migration at `a979f22`, the local `docs/infrastructure-verification-plan.md` at `1537e7a`, Member 3's `docs/database-schema-review.md` at `5699131`, and Member 2's available validation contract and implementation at `47390ea`. The remote branch heads were checked for this assessment. A previously reported Member 2 commit, `a55f3eb`, was not available in the inspected branch, so its contents are not treated as confirmed.

**Confirmed** means supported by the inspected source, not a live deployment. **Proposed** identifies a design awaiting agreement. **Unverified** identifies a capability or condition requiring evidence. **Blocked** identifies a decision or verification needed before the affected work can proceed.

## Evidence and persistence alignment

| Classification | Finding |
| --- | --- |
| Confirmed | `lib/evidence/repository.ts` creates UUID-keyed events and maps the required reference string to `evidence_reference`. The migration has no candidate or actor columns, file registry, validation-result table or database insertion timestamp. |
| Confirmed | `types/evidence-api.ts` defines a flat creation request without an ID or ownership fields. Listing returns `data` and `pagination` with `limit`, `offset` and `total`. The repository orders by timestamp and ID and has an out-of-range count fallback. |
| Proposed | Member 3 retains event IDs and reference text, adds nullable ownership during transition, and proposes separate file records and optional candidate filtering. Compatible writers and repository mappings must precede enforcement for new records. |
| Blocked | The current creation contract cannot supply ownership and the current list contract has no candidate filter. Agree on the additive application contract before enforcing new requirements. Apply any future candidate predicate to page, count and fallback queries together. |
| Confirmed | In Member 2's accessible `types/validation.ts` and `lib/validation/evidence.ts`, the submission wraps an event with a schema version and candidate ID. Results contain `valid`, status, structured issues and version fields. The validator accepts nonempty text IDs and zero duration; Member 1 generates UUIDs and requires positive duration. |
| Confirmed | Member 2's documented persistence proposal uses a text event ID and `failure_reasons`, while Member 3 proposes a nullable resolved UUID and separate submitted text ID and `issues`. The documented proposal is not an applied migration. |
| Blocked | Member 2 must confirm event linkage, accepted values, status and issue mapping, version meaning, retry and idempotency behavior, incomplete attempts and file associations. No validation schema or cross-endpoint handoff is approved here. |
| Proposed | The event's `evidenceReference` remains descriptive or external text. A registered file would have its own identity and explicit event relationship. Do not infer file ownership or storage location from the reference. |
| Unverified | The accessible Member 2 version documents JSON and optional file metadata. A supplied review reported multipart file bytes in a later revision. The exact multipart fields, storage handoff, and durable file associations need verification against an accessible current contract. |

## Infrastructure dependencies

| Classification | Finding |
| --- | --- |
| Proposed | Pair a consistent snapshot with a durable change position, or use a verified equivalent write-pause procedure. Capture committed inserts, updates and deletes through cutover, including backfill-generated changes. A client event timestamp is not an insertion or commit watermark. |
| Unverified | Snapshot export/import, logical decoding or a transactional change log, delete identifiers, stream continuity, writer coverage and operational limits have not been verified on the deployment. A database timestamp alone cannot establish commit order. |
| Proposed | Persist complete committed transactions before acknowledging capture. Apply in source order and use durable receipts, conditional updates and unique association keys to handle redelivery. Commit effects and replay checkpoints atomically where possible; otherwise persist writes and receipts before an external checkpoint and acknowledgement. |
| Unverified | Durable spool and checkpoint storage, atomic receipt/write transactions, restart semantics and gap detection require isolated evidence. An uncertain commit must be reconciled before retrying; missing history must stop replay. |
| Proposed | Retain the spool and deletion markers from baseline through reconciliation and the proposed seven-day rollback window, extending it for unresolved work. Size using measured rates, peak backlog, overhead and headroom; budget source WAL separately. |
| Unverified | The seven-day window, workload rates, retained capacity, recovery targets and alert thresholds remain unmeasured. Expired or corrupt required history needs a verified complete copy or a new paired baseline with prior writes reconciled. |
| Proposed | Backfill verified mappings in bounded batches, updating only still-NULL fields. Preserve newer values and record conflicts. Record checkpoints after durable writes. Keep unknown ownership NULL and reconcile baseline plus concurrent changes, including deletes and reinsertions. |
| Blocked | Establish a provable final write barrier and drain in-flight transactions before switching consumers. Reconcile IDs, values, ownership, associations and counts through the inclusive boundary. Stop on unexplained differences, gaps or unresolved conflicts. |

## Files and rollback

| Classification | Finding |
| --- | --- |
| Proposed | File removal uses a durable job with pending, processing, retry wait, completed and manual-review outcomes. Reconcile abandoned or ambiguous operations before retrying. Complete only when the intended object identity and lifecycle record agree. |
| Unverified | Storage version-specific deletion or an atomic identity precondition has not been established. Immutable, non-reused keys are an alternative only if all writers enforce them. Stop automated removal when identity cannot be established. |
| Proposed | If files are shared, an object lifecycle owner coordinates physical deletion after the last retained association and retention obligations are resolved. Coordinate removal eligibility with concurrent attachments. A replacement receives a new file record; preserve historical links and decide whether a predecessor link is needed. |
| Blocked | The data owner must approve file cardinality, retention, retry and supersession decisions. Member 2 must confirm whether validation attempts retain file links. The current event reference cannot supply those relationships. |
| Proposed | Rollback needs its own write barrier and drained committed boundary. Reconcile all post-cutover writes and file lifecycle changes, retain additive data, and switch back only if the previous contract can represent the retained state or an approved reconciliation path exists. |
| Blocked | Stop rollback if any committed write or external lifecycle outcome is unaccounted for. A database rollback cannot undo an object operation. The compatible rollback path and its evidence remain unverified. |

## Verification and decision gates

| Classification | Evidence or decision required |
| --- | --- |
| Unverified | Infrastructure owner to confirm supported snapshot/stream pairing, transaction ordering, delete identifiers, durable capture, retained positions and restart behavior in an isolated environment. Include transactions spanning the boundary, aborted work and delete/reinsert sequences. |
| Unverified | Infrastructure owner to measure capture rates and capacity, verify oldest required history and rehearse spool exhaustion, corruption, interrupted commits, duplicate delivery and recovery. Record actual boundaries, checkpoints and resulting values. |
| Unverified | Storage owner to establish object identity at deletion, replacement and concurrent attachment behavior, abandoned-job recovery and retention outcomes. Ambiguous identity must remain unresolved. |
| Unverified | Migration owner to rehearse concurrent writes, backfill conflicts, interrupted cutover and rollback with post-cutover writes. Compare final IDs, values, counts and associations, including filtered pagination and fallback counts. |
| Blocked | Member 1 and the data owner must agree ownership, legacy exceptions, filter behavior and file lifecycle. Member 2 must settle validation linkage, status and issue mapping, versions, retries, incomplete attempts and file retention. |
| Blocked | The migration owner and database operations must approve the measured retention budget, capture and recovery mechanism, cutover and rollback gates. Independent security review remains a separate pending requirement. No approval is implied by this assessment. |

The verification plan's isolated failure scenarios provide the proposed evidence framework. Record observed outcomes and limitations before changing any capability from unverified. Missing or ambiguous evidence does not constitute a pass.
