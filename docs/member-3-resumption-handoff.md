> **Historical Context Note (Added 2026-12-31):** This document is an earlier contributor snapshot authored by `Samarth-Kathar` (`origin/feature/database-schema`, 2026-12-29). Subsequent security, migration (`20261229010000`–`20261229070000`), F01–F07 remediation, and Phase 6D backup/recovery work are documented separately in `docs/avrl/*` and `STAGING_EXECUTION_SECURITY_AUDIT.md`.

# Member 3 resumption handoff

## Scope and disposition

This is a documentation-only handoff for review. The original published database-schema baseline remains unchanged. No migration has been created or applied, no live environment has been contacted, and no branch has been merged or pushed during this review.

The database data model and persistence proposal can be assessed from source. Independent review of PostgreSQL security, RLS, default privileges and storage access remains blocked. No security approval or live capability verification is claimed.

## 1. Reconciled Git state

| Ref | State observed | Interpretation |
|---|---|---|
| `feature/database-schema` / origin | `569913126c0ca957b43ce39ab7508b0cc63effa3` | Current checkout and live remote agreed before this document. Original baseline preserved. |
| `takeover/database-schema` | No local or advertised remote ref in this checkout | The takeover audit reports a local-only branch at `5699131` in the other workspace. That branch cannot be independently inspected here. |
| `feature/crypto-integration` / origin | `7cc3fc37a9baebb6356e52276bef56d57475c3d5` | Fetched and inspected without merging. The latest commit adds the takeover audit. |
| `feature/evidence-validation` / origin | `47390eafe967882a2c0989f461ea519c723b3a10` | Advertised remote and local tracking ref agree. Member 2's implementation is unchanged. |

The crypto and schema branches diverge from `6cf3a0a`. The schema branch is not a descendant of the crypto implementation. The takeover audit reports that the temporary branch was pinned to the schema baseline. The takeover work in the accessible crypto branch includes the audit and earlier documentation, proposed SQL and tests. Compare and port individual approved changes later. No takeover branch is presumed safe to merge.

The fetched diff from `a979f22` to `7cc3fc3` adds documentation and proof/crypto tests, including `tests/atomic-proof-persistence.test.ts`, and the proposed SQL under `docs/proposals/migrations`. It adds no migration under `supabase/migrations`. The final takeover commit `7cc3fc3` itself adds only the audit document. The base event migration predates that interval. The local-only takeover branch's claimed state remains unverified in this checkout.

## 2. Takeover material reviewed

- `docs/infrastructure-verification-plan.md` and `docs/database-schema-review.md` on the published baseline establish the prior review and unverified feasibility gates.
- `docs/infrastructure-takeover-audit.md` at `7cc3fc3` reports a read-only live inventory, storage state and implementation findings. Its observations are historical reports. This review did not repeat live queries.
- `docs/member-integration-handoff.md` and `docs/crypto-persistence-schema-proposal.md` describe application dependencies and proposed persistence.
- `docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql` is a proposal outside `supabase/migrations`. It is not an applied migration in the repository.
- The crypto branch contains `supabase/migrations/20261227181308_create_evidence_events.sql` and additional persistence tests. The optional `docs/infrastructure-phase-2-implementation-report.md` was not found in the inspected branch trees.

## 3. Findings and disposition

| Finding | Classification | Basis and next action |
|---|---|---|
| Base event schema | Confirmed in source | UUID PK, required event fields and reference text, positive duration and timestamp/ID index. No ownership columns or FKs in the base migration. |
| Live inventory | Requires further investigation | Audit reports one empty event table and no proof tables or storage objects. Current live state has not been independently checked. |
| Ownership | Confirmed gap | Base migration lacks candidate and actor fields. The proof proposal expects candidate ownership on events. Agree mappings and leave unknown legacy ownership NULL. |
| Proof persistence | Confirmed in source | Proposed proof and item tables link items to event UUIDs. The proposed RPC is not in the migration directory. The runtime instantiates the non-atomic proof repository. Coordinate any runtime switch with Member 1. |
| Idempotency | Confirmed design gap | The proposed active-digest reuse path can return an existing proof for a new key without persisting that key's mapping. A later different request using that key needs a durable conflict record. |
| Validation linkage | Confirmed mismatch | Member 2 writes text `event_id` and JSON `failure_reasons`; the proposed relational design uses a nullable UUID event FK plus submitted text. Agree the mapping before changing either side. |
| File lifecycle | Confirmed in source | Reference text is not a registered object. The inspected migration has no file association table. The audit reports empty storage; current live state is unverified. |
| Disclosure integrity | Requires further investigation | The proposed UUID array has no per-element FK. Decide normalized membership and ownership consistency before finalizing the schema. |
| RLS and default privileges | Requires further investigation | The audit reports concerns. Independent security review is required to assess the live state and any changes. No security assessment or approval is provided here. |
| Snapshot and capture applicability | Requires further investigation | The audit reports logical WAL settings. That alone does not establish export, capture, retention or recovery support. Decide whether the actual backfill needs the full capture plan after verifying scope and current data. |

**Accepted** — Separate ownership, relational proof items, atomic proof persistence, durable idempotency mapping, explicit file associations and coordinated contract alignment are appropriate data-model goals.

**Rejected** — Treating snapshot/change capture as categorically unnecessary on the strength of the reported empty table. A small, verified dataset may support a simpler controlled rollout, but the choice depends on current inventory, concurrent writers and recovery requirements.

**Rejected as established conclusions** — The reported empty table does not establish current emptiness. A proposed SQL file does not establish deployed behavior. The takeover branch and audit do not establish readiness to merge or approve live changes.

## 4. Proposed implementation plan

### Evidence ownership and schema

Retain the existing event UUID and fields. Propose nullable `candidate_id` and `actor_id` account references for legacy compatibility, with verified mappings only. For new self-submissions, candidate and actor are distinct concepts expected to identify the same account. Delegation remains unsupported. Coordinate the new-write contract with Member 1. Keep `evidence_reference` descriptive and register files through explicit relationships.

### Proof and proof-item persistence

Propose `evidence_proofs` with candidate, actor, key reference, versioned digest and signature metadata, status, creation time and idempotency information. Use `evidence_proof_items` for ordered event links with unique proof/position and proof/event pairs. Preserve event references while proofs exist. Reconcile any redundant UUID array against the item rows or choose one canonical representation.

The proposal includes a candidate/creation/ID history index and an active-digest uniqueness rule. Confirm whether digest reuse is part of the contract before adopting the latter. Treat key registry lifecycle and historical key references as data dependencies of proof records. Keep private key material outside the proposed database records.

### Atomic creation and idempotency

A single database transaction should validate the referenced event set and ownership, create the proof and ordered items, and persist the idempotency outcome. Agree whether reuse by active digest is required. If multiple keys may return the same proof, persist each candidate/key to request-digest/proof mapping, including reused proofs. Repeated matching requests return the recorded result; a different digest for the same key is a conflict. Coordinate concurrency and failure handling with Member 1 before switching the runtime adapter.

The atomic RPC contract should reject duplicate or missing event IDs, preserve item order and leave no partial proof or item rows on failure. Concurrent requests for the same key must converge on the same recorded outcome or a conflict. Specify whether the audit record belongs in the same transaction and how failed attempts are recorded. Verify these outcomes in a future isolated rehearsal.

### Disclosure integrity and audit history

Prefer explicit disclosure-to-event associations with FKs and uniqueness over relying on unchecked array elements. Confirm grantee identity and retention semantics with the team. Keep audit events as historical records with stable references and timestamps. Decide correction and retention procedures before implementation. Security enforcement and privilege design require independent review.

### Storage and lifecycle

Propose file records linked to events, with durable object identity and replacement history. Use durable removal jobs with retry and reconciliation states. Shared-object deletion requires a single lifecycle owner and no remaining retained associations. Storage access policy and security controls remain with the independent reviewer. Do not treat reference text as a storage key.

### Migration and rollback verification

Plan additive changes, verified legacy mappings, compatible writers and a bounded backfill. Preserve unresolved ownership as NULL. Rehearse on synthetic data. Reconcile IDs, ownership, file links and counts, including concurrent writes and deletions. Keep old data during cutover. Rollback must preserve and reconcile post-cutover writes and lifecycle changes; stop if the prior contract cannot represent them.

## 5. Proposed next migration

Subject to team approval, prepare an additive ownership migration first, after confirming the deployed schema and writer contract. It would introduce nullable ownership references, database insertion metadata for future rows and the candidate/timestamp/ID index. Do not manufacture historical insertion times or owners.

A later separately reviewed migration would introduce proof, item, idempotency and audit persistence after the data contract is agreed. Disclosure and validation associations need their own approved shape. No SQL is created or applied in this handoff. Security review and approved rollout gates are prerequisites for any deployment.

## 6. Dependencies and decisions

- **Member 1** — Confirm proof reuse semantics, durable key aliases, canonical evidence representation, atomic adapter handoff and error contract. Preserve the crypto implementation until coordinated.
- **Member 2** — Confirm validation order, canonical UUID versus submitted text, `failure_reasons` versus `issues`, status/version semantics, idempotency, failed-attempt retention and file association. The available ref is `47390ea`; no newer contract is assumed.
- **Infrastructure owner** — Reconfirm live schema and storage inventory, snapshot/capture feasibility, retention capacity, deletion tracking and recovery using the verification plan when authorized. The seven-day window is unverified.
- **Independent security reviewer** — Review RLS, default privileges, service boundaries and storage access. These remain blocked pending independent review.

## 7. Acceptance criteria

1. Preserve the original published baseline and document exact source and proposed migration versions.
2. Confirm ownership mappings and unresolved legacy exceptions without fabricating attribution.
3. Demonstrate atomic proof/item/idempotency outcomes under retries and concurrent requests, including reused digests and conflicting keys.
4. Reconcile disclosure and file references, replacement history and removal outcomes using synthetic data.
5. Obtain Member 2's contract decision and independent security review before any live integration.
6. Rehearse additive rollout, interruption, recovery, cutover and rollback with post-cutover writes retained. Record actual results and exceptions before approval.

**Approval status** — Implementation, live migration and security approval remain pending. No infrastructure tests were run for this handoff.
