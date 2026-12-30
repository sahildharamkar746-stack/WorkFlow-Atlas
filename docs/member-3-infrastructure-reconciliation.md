> **Historical Context Note (Added 2026-12-31):** This document is an earlier contributor snapshot authored by `Samarth-Kathar` (`origin/feature/database-schema`, 2026-12-29). Subsequent security, migration (`20261229010000`–`20261229070000`), F01–F07 remediation, and Phase 6D backup/recovery work are documented separately in `docs/avrl/*` and `STAGING_EXECUTION_SECURITY_AUDIT.md`.

# Member 3 Infrastructure Reconciliation

## Scope and evidence

Documentation-only reconciliation. No migrations, live database operations, application changes or merges were performed. This document does not authorize implementation.

The published schema baseline is `feature/database-schema@569913126c0ca957b43ce39ab7508b0cc63effa3`. Live remote references were refreshed for `feature/crypto-integration@7cc3fc37a9baebb6356e52276bef56d57475c3d5` and `feature/evidence-validation@47390eafe967882a2c0989f461ea519c723b3a10`. The source review used Git objects without merging them.

Reviewed `docs/member-3-resumption-handoff.md`, `docs/infrastructure-verification-plan.md`, `docs/database-schema-review.md` and the crypto branch's `docs/member-integration-handoff.md`, `docs/infrastructure-takeover-audit.md`, `docs/crypto-persistence-schema-proposal.md` and `docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql`. Compared the event migration, proof persistence mappings and Member 2's validation persistence mapping.

The takeover audit reports historical live observations. No current database or storage state was independently queried. The audit's observations and source proposals are not deployment evidence for the current environment.

## Findings and dispositions

Each row has one disposition. **ACCEPTED** means accepted for planning from the stated source evidence, without approval to deploy.

| Finding | Classification | Basis and disposition |
|---|---|---|
| Base event ID | ACCEPTED | The base migration on the crypto branch defines `evidence_events.id uuid` as the generated PK. The source migration has no candidate or actor columns. |
| Reference text | ACCEPTED | `evidence_reference` is required descriptive/external text, 1–2048 characters. It is not a file FK or an event ID. |
| Event ownership | ACCEPTED | The proof adapter expects candidate-owned events. Propose separate nullable candidate and actor account references for legacy rows, verified mapping only, and required ownership for new self-submissions after compatible writers. Delegation is unsupported. |
| Live inventory | NEEDS INVESTIGATION | The audit reports one empty event table and no storage objects or proof tables. Current deployed schema, data and storage state have not been rechecked. |
| Proof runtime | ACCEPTED | The runtime instantiates `SupabaseProofRepository`, which writes the proof and items separately. The atomic adapter exists but is not the runtime path. Coordinate the switch with Member 1 after the schema contract is approved. |
| Proof proposal | ACCEPTED | Proposed proof items reference event UUIDs, and the proposed RPC checks the candidate's event set and writes proof/items together. The SQL is outside the migration directory. Its execution has not been tested here. |
| Reused digest key mapping | NEEDS INVESTIGATION | The proposed digest-reuse path can return an existing proof for a new idempotency key without recording that key's mapping. Agree a durable candidate/key/request-digest/proof mapping or remove key alias reuse. |
| Validation event linkage | BLOCKED BY MEMBER 2 | The available repository writes `event_id` as text. The event PK is UUID. Agree whether to retain submitted text and add a nullable resolved UUID FK, or change the repository contract in coordination. Do not cast arbitrary IDs. |
| Validation result mapping | BLOCKED BY MEMBER 2 | The repository writes `failure_reasons` JSON and returns `issues` and `valid`. Confirm status vocabulary, version semantics, retry behavior, unresolved submissions and file links before finalizing constraints. |
| Disclosure membership | NEEDS INVESTIGATION | The proposal uses a UUID array. It cannot enforce element-level FKs. Consider a normalized disclosure/event association with unique pairs and ownership consistency. Confirm lifecycle and grantee identity semantics. |
| Audit history | NEEDS INVESTIGATION | The proposal records actor, proof, candidate and disclosure references and outcome metadata. Confirm required event types, correction semantics and retention before choosing final immutability enforcement. |
| File lifecycle | NEEDS INVESTIGATION | The audit reports no provisioned objects. Explicit file records and durable removal jobs are proposed, not implemented. Confirm cardinality, object identity/version, replacement and retention. |
| Snapshot and capture | NEEDS INVESTIGATION | The audit reports logical WAL settings. Settings alone do not establish snapshot export, durable capture, retention or recovery. Determine actual backfill scope and run the isolated verification plan when authorized. |
| RLS, grants and authorization | NEEDS INVESTIGATION | The audit reports security concerns. Independent security review is required for RLS, default privileges, grants, service boundaries and storage access. No security policy or approval is supplied here. |
| Automatic adoption of the staged SQL | REJECTED | The proposal is not deployed evidence and contains unresolved contract decisions. It must not be promoted unchanged. |
| Treating the reference text as a file or event key | REJECTED | The base schema stores descriptive text. File and event associations require explicit identifiers. |
| Unconditional waiver of backfill verification | REJECTED | The audit's historical row count does not establish current data volume or concurrent writer behavior. Select a rollout method from current evidence. |

## Schema changes required by the adapter contracts

The following are proposed data changes, subject to review and deployed-state verification.

1. **ACCEPTED** — Add nullable `candidate_id uuid` and `actor_id uuid` references to the event table. Add database insertion metadata for future rows and the `(candidate_id, timestamp desc, id desc)` history index. Retain the existing global ordering index. Do not invent legacy owners or insertion times.
2. **ACCEPTED** — The key resolver expects `crypto_signing_keys` with key ID, public key representation and lifecycle metadata. Proof records reference the key ID. Confirm all field formats and time-window semantics against Member 1's contract. No private signing material belongs in the table.
3. **ACCEPTED** — The proof adapter expects `evidence_proofs` with candidate/actor IDs, schema and algorithm fields, key ID, ordered event IDs, digests, signature, verification/creation times, status, idempotency key and request digest. The proposal includes candidate/history and event-ID indexes and an active-digest uniqueness rule. Confirm the reuse rule before adopting the latter.
4. **ACCEPTED** — `evidence_proof_items` needs proof and event UUID FKs, nonnegative position, unique proof/position and proof/event pairs. Decide whether the array or item rows are canonical and how their consistency is checked.
5. **BLOCKED BY MEMBER 1** — The atomic adapter expects `create_evidence_proof_atomic` with the named proof, candidate, actor, event and idempotency parameters. Agree return fields, conflicts and digest reuse. Persist each accepted key mapping if reuse across keys is supported. The current runtime still uses the separate-write adapter.
6. **NEEDS INVESTIGATION** — `evidence_disclosures` needs candidate, grantee, event membership, inclusion flags, status and lifecycle timestamps. Prefer explicit event associations with FKs if per-event integrity is required. Agree individual versus organization grantee identity and retention.
7. **NEEDS INVESTIGATION** — `proof_audit_events` needs actor, role, optional proof/candidate/disclosure/key references, verification outcome and digest metadata, occurrence time and structured metadata. Confirm append-only history, correction and retention requirements. Decide which audit writes share the proof transaction.
8. **BLOCKED BY MEMBER 2** — `evidence_validation_results` currently expects actor UUID, text `event_id`, reference text, schema/validator versions, status, JSON failure reasons, UUID idempotency key and creation time. The existing proposal uses actor/key uniqueness and actor/time and reference indexes. Confirm the final mapping before migration.
9. **NEEDS INVESTIGATION** — File registration and removal jobs are proposed separately. Link files to events explicitly, preserve object identity and replacement history, and resolve shared-object deletion ownership before introducing lifecycle tables.

### Proposed column inventory

The names below are from the staged SQL unless identified as an additional proposal. They are not deployed-schema assertions.

| Object | Required data shape and dependencies |
|---|---|
| `evidence_events` | Retain UUID PK and existing event fields. Add nullable UUID `candidate_id` and `actor_id` account references, plus future-row `inserted_at timestamptz`. Add candidate/timestamp/ID index. Legacy ownership remains unresolved until mapped. |
| `crypto_signing_keys` | Text `key_id` PK; algorithm, public-key format and public representation fields; status, validity and lifecycle timestamps, revocation reason and creation time. Match the adapter's public-key row shape. |
| `evidence_proofs` | UUID PK; candidate and actor UUID FKs; crypto/evidence schema versions, signature/canonicalization/digest algorithm fields, key ID FK, ordered UUID array, evidence/signed-message/artifact digests, signature, verification and creation times, status, UUID idempotency key and request digest. Uniqueness on candidate/idempotency key, a candidate/time/ID index and an evidence-ID index are proposed. Active-digest uniqueness depends on the reuse decision. |
| `evidence_proof_items` | Proof UUID FK, event UUID FK, integer position; primary key on proof/position and unique proof/event pair. Preserve order and reconcile with the proof's UUID array. |
| `evidence_disclosures` | UUID PK, candidate and grantee account references, UUID event list, name/organization inclusion flags, status and creation/expiry/revocation times. Add grantee history index. A normalized disclosure/event table is an additional proposal if approved. |
| `proof_audit_events` | UUID PK; actor and role, optional proof/candidate/disclosure/key references, event type, verification context/outcome, error code, event IDs, digest fields, trusted anchor time, occurrence time and JSON metadata. Proof/time and actor/time indexes support the adapter's queries. Confirm audit retention and correction semantics. |
| `create_evidence_proof_atomic` | Match the adapter's named parameters and returned proof fields. The transaction must account for every accepted idempotency key, including a key that reuses an existing digest. A separate candidate/key mapping table is an additional proposal if that reuse is retained. |
| `evidence_validation_results` | Actor UUID FK, text `event_id`, reference text, positive schema version, validator version, status, JSON `failure_reasons`, UUID idempotency key and creation time. Proposed actor/key uniqueness, actor/time and reference indexes. A nullable resolved-event UUID FK is an additional proposal pending Member 2. |

## Validation persistence decision

**BLOCKED BY MEMBER 2** — Recommend retaining the text `event_id` expected by the current adapter and adding a nullable `resolved_evidence_id uuid` FK to `evidence_events.id` for confirmed matches. An alternative is a coordinated adapter change to `submitted_event_id text` plus `event_id uuid`. Do not silently reinterpret text as UUID.

Member 2 must confirm whether validation precedes event creation, how unresolved or invalid submissions are retained, whether a resolved link is mandatory for successful results, status and version semantics, file associations, and idempotency behavior. The proposed table is not yet approved. Preserve the existing API result mapping until agreement.

## Security-review boundary

**NEEDS INVESTIGATION** — The audit's RLS, grant, default-privilege, service-boundary and storage-access findings require independent security review. This reconciliation does not define or approve those policies. Do not deploy the SQL proposal or enable live integration before the responsible reviewer resolves them.

## Prioritized implementation plan

1. **ACCEPTED** — Preserve the published baseline. Verify current deployment inventory and agree the writer and ownership contract with Member 1. Obtain independent security review.
2. **ACCEPTED** — After approval, prepare an additive event-ownership migration with nullable legacy fields and candidate history index. Verify mappings and preserve unresolved rows. Rehearse on synthetic data.
3. **BLOCKED BY MEMBER 1** — Finalize proof/item/idempotency data contracts and atomic RPC behavior. Review the staged SQL against the actual adapter, including key reuse and concurrent requests. Coordinate runtime handoff separately.
4. **BLOCKED BY MEMBER 2** — Agree validation linkage and persistence mapping, then prepare its additive migration and compatibility checks.
5. **NEEDS INVESTIGATION** — Finalize disclosure membership, audit history, file lifecycle and retention. Verify snapshot/capture needs against current data and writers; follow the infrastructure verification plan before cutover.
6. **ACCEPTED** — Rehearse rollout and rollback with synthetic data. Reconcile IDs, ownership, proof items, idempotency mappings and post-cutover writes. Record evidence and exceptions before requesting deployment approval.

## Approval gate

All migration implementation and live application remain pending team approval. Member 1 owns proof contract decisions, Member 2 owns validation contract decisions, and independent reviewers own security assessment. No live capability or security approval is inferred from the takeover audit.
