# Member 2 Correction Specification — Draft

**Status:** Proposed scope for Project Lead and Member 3 review. **Not an implementation authorization.**
**Applies to:** Member 2 validation implementation at `11fd7b9453c693a78dc7538b0a5aef3b1e3b7c24`.
**Authority:** Frozen Member 1 contract and explicit Member 3 decisions remain authoritative. No contract, migration, or configuration is approved for change by this draft.

## Guardrails

1. Keep Member 2 implementation paused until Member 1 approves this correction specification and assigns implementation.
2. Keep `11fd7b9` unmerged. Do not commit, push, merge, cherry-pick, or alter the frozen contracts under this work item.
3. Do not add or apply a migration until Member 3 and required security/data owners approve its field map, security model, and rollout.
4. Treat the absent `docs/member-3-infrastructure-reconciliation.md` as unavailable input. Request its authoritative replacement from Member 3; do not infer its decisions from a draft or older record.
5. Keep mock tests distinct from isolated infrastructure verification. Do not use production for new tests.
6. The test-reproducibility audit claim was disproved on Node v26.15.1. Do not add a package manifest solely to fix that claim. Combined-workspace test configuration remains a separate integration task.

## Prioritized correction scope

### P1-A — Align submission validation with frozen event contract

**Scope**

- Require UUIDs for reconciled event IDs and envelope `candidateId`.
- Keep any permitted malformed/submitted text identifier separate from a resolved UUID; do not encode it as `"unknown"` in a field that implies a resolved event.
- Enforce `durationMinutes` as a safe integer in `1..2147483647`.
- Enforce the frozen offset ISO date-time syntax and no more than millisecond timestamp precision.
- Trim text fields consistently, reject empty-after-trim values, and enforce title/description/reference limits of 200/4000/2048.
- Reject unknown envelope and event properties for the reconciled schema.

**Dependencies / decision gates**

- Member 1 confirms the frozen schema is the validation intersection; it remains authoritative unless Member 1 explicitly approves a change.
- Member 1, Member 2, and Member 3 resolve whether invalid submissions retain a separate raw submitted event identifier and whether validation may precede event creation.
- No migration fields are selected by this specification.

**Measurable acceptance criteria**

- Valid UUID, enum, duration, timestamp, and text-boundary cases pass.
- Opaque/missing/whitespace IDs cannot be emitted as resolved UUIDs.
- Reject `durationMinutes` values `0`, `-0`, negative, fractional, `2147483648`, unsafe integers, and non-finite values.
- Reject timezone-less, date-only, non-ISO, rollover-calendar, and >3 fractional-digit timestamps.
- Reject unknown keys at envelope and event level.
- Persisted/canonical event fields are exactly the values produced by the approved normalization path.
- Focused boundary tests fail on the current implementation and pass on the corrected candidate.

### P1-B — Resolve and implement idempotency semantics only after approval

**Scope**

- Decide whether duplicate validation requests return the existing result or a conflict.
- Define same key/same payload, same key/different payload, concurrent requests, revalidation/version behavior, and file-byte contribution to request identity.
- If an approved replay rule needs a digest, define its canonicalization and persistence atomically with the unique actor/key constraint.
- Preserve the current documented 409 behavior until this decision is signed off; Member 1's `/api/proofs` replay contract does not automatically apply to validation.

**Dependencies / decision gates**

- Member 2 proposes behavior; Member 1 approves API semantics; Member 3 approves persistence/uniqueness constraints.
- Final validation field mapping and file association decision must precede digest definition.

**Measurable acceptance criteria**

- A signed-off decision table covers all four duplicate/retry cases above.
- Tests reproduce each approved outcome, including concurrent same-key submissions.
- At most one durable attempt is created per unique actor/key when that is the approved rule.
- Changed-payload behavior matches the approved digest comparison, if adopted.
- No `request_digest` column or new response behavior is introduced without migration approval.

### P1-C — Approve validation persistence model and migration gate

**Scope**

Resolve, in one versioned field matrix:

- `event_id` versus separate `submitted_event_id` and nullable `resolved_evidence_id`.
- Whether validation rows carry both `actor_id` and `candidate_id`, including self-submission/delegation rules.
- `issues` versus `failure_reasons` column naming and JSON shape.
- Status vocabulary, `valid` derivation, issue-count/status invariants, schema-version semantics, and DB-generated timestamp behavior.
- Failed/incomplete attempt retention, file association cardinality, and event deletion behavior.
- Appropriate constraints and indexes for the accepted API.

**Dependencies / decision gates**

- Member 3's current schema/infrastructure reconciliation (missing from this workspace) or a replacement directly approved by Member 3.
- Member 1 event identity/order decision; Member 2 response and retry decisions.
- Database owner and security review approval.
- No current live schema/application status is assumed.

**Measurable acceptance criteria**

- Member 1, Member 2, and Member 3 approve one field matrix before implementation.
- SQL, repository mapping, API result shape, and tests use the same names/nullability/semantics.
- Validated rows have zero issues and needs-review rows have one or more issues if that invariant is approved.
- Actor and resolved-event references use UUID-compatible values and the approved FK/delete behavior.
- Targeted local tests cover validated, needs-review, incomplete/unresolved, and rejected malformed persisted rows.
- Migration is placed in the active migration directory and applied only after explicit migration-owner approval; deployment evidence records migration version and exact environment.

### P1-D — Security, database ownership, RLS, and immutable history

**Scope**

- Define effective grants for `PUBLIC`, `anon`, `authenticated`, `service_role`, and table owner.
- Define owner-scoped read policy and server-only write path, with no unauthorized direct client writes.
- Determine whether an immutable-history trigger is required to protect against elevated role/owner update/delete, rather than relying only on a table comment.
- Verify default ACLs and effective privileges after approved deployment.

**Dependencies / decision gates**

- Member 3 and independent security reviewer approve the threat model and role/grant/RLS matrix.
- Must follow approved persistence model in P1-C.
- Never enable RLS alone without compatible policies and writers; follow Member 3's rollout plan.

**Measurable acceptance criteria**

- Grant matrix includes inherited/default grants and table ownership behavior.
- Synthetic unauthorized read/write and update/delete operations fail; approved service operations succeed.
- If append-only is required, a controlled synthetic update/delete by every in-scope writer/owner role is rejected by an actual DB guard.
- Owner-scoped reads do not disclose another user's rows.
- Current effective schema/grants/RLS status is recorded with independent review; source SQL alone is not acceptance evidence.

### P1-E — Correct persistence round-trip and validate stored issues

**Scope**

- Normalize identifiers/references once according to the approved API and persistence mapping.
- Store normalized public fields or preserve raw submitted fields separately and intentionally.
- Validate retrieved issue array elements against the result schema; reject malformed DB rows explicitly.
- Do not cast unvalidated JSONB elements to `ValidationIssue[]`.

**Dependencies / decision gates**

- P1-A and P1-C field semantics and column naming.
- Member 3 decision on SQL-level JSON validation versus application-level validation.

**Measurable acceptance criteria**

- POST-to-GET tests cover valid, whitespace, missing, malformed ID/reference and both status values.
- Returned fields exactly match the approved POST response semantics after persistence.
- Malformed issue elements (missing field/code/message, wrong types, unsupported code) fail retrieval explicitly.
- Error handling does not return a success-shaped fallback for malformed persisted records.

### P1-F — Combined workspace integration

**Scope**

- Resolve the colliding `lib/validation/evidence.ts` responsibilities using Member 1-approved module ownership/path.
- Standardize TypeScript import suffix conventions for the combined tsconfig.
- Choose and document the combined test runner strategy for existing `node:test` and Vitest tests.
- Preserve Member 2's clean Node v26 standalone test command if it remains supported; that command currently passes without external ESM configuration.
- Agree API response/error mapping between validation, evidence/proof APIs, and frontend clients. Do not force a shared envelope without approval.

**Dependencies / decision gates**

- Member 1 owns integration/module and endpoint contract decisions.
- Member 2 remains paused until explicit assignment.
- Build/config owner approves any tsconfig or dependency-manifest changes.

**Measurable acceptance criteria**

- Clean combined checkout has a single owner/path for each validation schema and no conflicting exports.
- `tsc --noEmit` passes with the approved import policy.
- All agreed tests run with documented commands; output includes exact SHA, Node/tool versions, and executed test totals.
- Production build passes.
- A contract test verifies method/path, status codes, 201/422 direct result behavior, errors, and any approved adapter.

### P1-G — Isolated integration and persistence evidence

**Scope**

- After P1-C/P1-D approvals, plan isolated synthetic tests for Supabase Auth claim shapes, repository writes/reads, duplicate-key races, cross-user reads, and the approved evidence/validation/proof sequence.
- Verify current deployed migration/schema state and any storage capability in the authorized target.
- Exercise persistence round-trip and migration application; preserve fail-closed behavior.

**Dependencies / decision gates**

- Member 3 and operations provide approved isolated environment and migration evidence.
- Security reviewer approval, synthetic data, approved schema, and non-chat credential handling.
- Member 2 cannot conduct live tests while implementation-paused without explicit task assignment.

**Measurable acceptance criteria**

- Test record identifies environment/version, exact tested commit, synthetic dataset, procedure, expected/observed outcome, and exceptions.
- Auth tests cover each approved role claim shape and role ordering; invalid principal is rejected before DB persistence.
- Race test proves the approved duplicate outcome under concurrent requests.
- Cross-user read and ownership tests prove denial; same-user read proves access.
- End-to-end test covers the approved event/validation/proof order without implying that metadata validation is cryptographic verification or file storage.
- No unresolved stream gaps, schema differences, or security failures are reported as passes.

### P2-A — Tighten media type parsing and issue determinism

**Scope**

- Validate media types rather than prefix-matching `application/json`.
- Decide whether duplicate field/code issues are permitted; if not, deduplicate intentional duplicate malformed-file errors.
- Keep document-format marker checks scoped to syntax heuristics; no malware scanning or deep parser is added without an approved security requirement.

**Dependencies / decision gates**

- Member 2 confirms supported content-type parameters and issue uniqueness behavior.
- Security/storage owner defines any future scanning requirement.

**Measurable acceptance criteria**

- Valid JSON with supported parameters and valid multipart boundary pass.
- `application/jsonfoo`, unsupported types, and malformed multipart headers return the documented 415/400 result.
- Empty text/plain produces the approved issue count; tests cover all accepted formats and malformed signatures.
- Documentation clearly distinguishes in-memory syntax checking from malware scanning and durable file storage.

### P2-B — Resolve authorization claim and subject type policy

**Scope**

- Decide whether auth uses singular `app_metadata.role` only or supports `app_metadata.roles`.
- If roles arrays are supported, define membership and precedence independent of array ordering.
- Validate the authenticated subject against UUID persistence expectations if the upstream Auth guarantee is insufficient.

**Dependencies / decision gates**

- Member 1 role/auth contract; Member 3 UUID ownership schema; Member 2 route implementation.

**Measurable acceptance criteria**

- Tests cover singular candidate, non-candidate, missing claim, mixed-role arrays in both orders (if supported), and non-UUID subject.
- User-controlled metadata never grants candidate access.
- An invalid subject fails before persistence with the approved explicit response.

### P2-C — Correct evidence and test documentation

**Scope**

- Keep historical baseline counts labeled as historical.
- Update current revision, command, runtime, results, and count only after running the exact documented command on the named SHA.
- Distinguish the verified 20-test core run from the 28-test total; the latter was counted from source in this reconciliation, not run here.
- Correct stale commit references and ensure examples include required `candidateId`.

**Dependencies / decision gates**

- Member 2's final candidate revision and P1-F test-runner decision.

**Measurable acceptance criteria**

- Every current test statement has SHA, command, runtime, pass/fail count, and execution date.
- Historical 16-test result is not presented as the `11fd7b9` result.
- Test counts are confirmed from execution output and align with documented file selection.
- Examples validate against the approved contract.

## Explicitly excluded from this draft

- Changing or weakening the frozen Member 1 contract.
- Choosing Member 3 schema, RLS, grant, retention, migration, infrastructure, or rollback decisions.
- Adding a package manifest solely to satisfy the disproven test-config claim.
- Requiring request-digest replay behavior before idempotency semantics are approved.
- Adding storage buckets, durable file links, malware scanning, or full document parsers without owner/security decisions.
- Authorizing Member 2 to resume implementation.
- Any commit, push, merge, cherry-pick, migration application, or deployment.

## Gate before implementation can be assigned

Implementation remains blocked until all of the following are true:

1. Member 1 approves the correction scope and records any explicit contract decision.
2. Member 3 provides the missing infrastructure reconciliation or an explicitly approved replacement and resolves schema/security dependencies.
3. The responsible data owner and independent security reviewer approve ownership, RLS/grants, immutability, file lifecycle, and deployment gates as applicable.
4. The integration/test configuration owner approves module, TypeScript, runner, and build strategy.
5. Member 1 explicitly ends Member 2's implementation pause and assigns a bounded correction task.

Until then this document is a proposal only. The rejected commit remains unmerged.
