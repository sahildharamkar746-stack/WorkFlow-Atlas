# Member 2 Audit Reconciliation

**Role:** Member 1 / Project Lead and Integration Authority
**Audited implementation:** `origin/feature/evidence-validation` at `11fd7b9453c693a78dc7538b0a5aef3b1e3b7c24`
**Workspace examined:** `feature/crypto-integration` at `d76e3c007dcba77af66bb85b6250d1c326646f15`
**Disposition:** Audit verdict remains **REJECTED — CHANGES REQUIRED** for integration. This reconciliation does not authorize implementation, migration, merge, or deployment.

## Evidence and authority

The frozen Member 1 contract remains authoritative. Its cross-branch intersection is [`lib/contracts/evidence-reconciliation.ts`](../lib/contracts/evidence-reconciliation.ts), built on the strict creation and crypto event schemas in [`lib/validation/evidence.ts`](../lib/validation/evidence.ts) and [`lib/crypto/verify.ts`](../lib/crypto/verify.ts). In particular, it requires UUID event IDs for reconciliation, integer duration `1..2147483647`, offset ISO date-time timestamps with no more than millisecond precision, trimmed nonempty text bounded at 200/4000/2048 characters, and strict object keys.

The supplied `docs/member-3-infrastructure-reconciliation.md` is **not present** in this workspace, the audited commit, or the reachable `origin/feature/database-schema` tree. It is not safe to invent its contents. The nearest available Member 3 records are `origin/feature/database-schema`'s `docs/database-schema-review.md` and `docs/infrastructure-verification-plan.md`; both explicitly leave validation-persistence choices pending and describe infrastructure capabilities as unverified. Member 2's `docs/member-2-persistence-handoff.md` and draft SQL are available in `11fd7b9`.

**Verified facts** below mean directly supported by a repository tree/source inspection or a command run for this reconciliation. **Reported facts** are claims recorded in the supplied independent audit or a handoff, but not independently observed against a live Supabase deployment. **Unresolved** means a contract or infrastructure decision is absent, pending approval, or could not be verified. Line references to implementation files are for the exact audited commit unless stated otherwise.

### Classification and priority

- **A — Confirmed contract violation:** implementation behavior conflicts with a frozen contract.
- **B — Integration/configuration issue:** source branches or runtime/test/build configurations are not coordinated.
- **C — Infrastructure dependency:** external schema, migration, security, or operational evidence blocks readiness.
- **D — Documentation inconsistency:** docs do not accurately identify the audited revision, behavior, or test evidence.
- **E — Potential false positive requiring additional verification:** the claim is not an established requirement, is contradicted by direct evidence, or requires an unresolved decision.

Priority indicates correction/readiness urgency, not permission to implement: **P0** immediate stop-ship; **P1** blocks integration or live use; **P2** resolve before acceptance or document a deliberate exception.

## Finding-by-finding reconciliation

### R-01 — Test reproducibility without external module configuration

- **Original audit claim:** `node --test tests/evidence-validation.test.ts tests/route-integration.test.ts` fails in a clean `11fd7b9` checkout because no `package.json` declares ESM; the tests pass only after an external `{"type":"module"}` package file is supplied.
- **Classification / priority:** **E / P2 — audit claim contradicted by reproduction; runtime support policy still needs recording.**
- **Relevant contract clause:** Member 2 contract freeze describes Node v26.15.1 and a Node test invocation; it does not make an external `package.json` part of the test prerequisite. The Member 1 branch uses Vitest; that is a separate combined-workspace concern (R-17).
- **Actual implementation evidence:** The audited commit tree has no `package.json` (`git ls-tree` output). I exported the exact commit to a clean temporary directory and ran the exact command using Node `v26.15.1`; it completed **20 passed, 0 failed** with no module configuration added. Thus the audit's assertion that this command fails without external ESM configuration is not reproducible in the cited Node version.
- **Exact references:** `11fd7b9:tests/evidence-validation.test.ts`; `11fd7b9:tests/route-integration.test.ts`; `11fd7b9:docs/member-2-contract-freeze.md:26-28`.
- **Expected behavior:** The documented, supported Node version and command should run from an unmodified clean checkout. Node-version requirements should be explicit.
- **Required correction:** Correct the audit's test-reproducibility finding and record the minimum supported Node version and exact command in Member 2's test documentation. Do not add a package manifest solely to address this disproven failure. Separately reconcile the Node test runner with the combined workspace under R-17.
- **Responsible member:** Member 2 (test docs); Member 1 (integration runner decision).
- **Dependencies:** Supported Node runtime decision; combined test-runner decision.
- **Acceptance criteria:** In a clean export of the exact implementation commit, `node --test tests/evidence-validation.test.ts tests/route-integration.test.ts` passes on the documented Node version without untracked files; docs match the verified command and version.

### R-02 — UUID event identity and `"unknown"` fallback

- **Original audit claim:** Arbitrary nonempty `event.id` values are accepted, and missing/whitespace IDs become `"unknown"`; both conflict with UUID event identity and database UUID storage.
- **Classification / priority:** **A / P1.**
- **Relevant contract clause:** The frozen reconciliation contract requires `event.id` to satisfy `evidenceIdSchema` and makes the reconciled envelope strict (`lib/contracts/evidence-reconciliation.ts:16-24`). The underlying event table's `id` is UUID; Member 1's API generates the UUID.
- **Actual implementation evidence:** `validateEvidenceSubmission` only applies `nonEmpty` to `event.id` (`11fd7b9:lib/validation/evidence.ts:135-137`), then copies any nonempty value or supplies `"unknown"` (`:160-164`). The boundary test explicitly asserts that `evt-non-uuid` is accepted (`11fd7b9:tests/validation-boundaries.test.ts:129-135`). The persistence handoff proposes separate submitted text and nullable resolved UUID fields; that proposal is not yet a final Member 3 decision.
- **Exact references:** `11fd7b9:lib/validation/evidence.ts:135-137,160-164`; `11fd7b9:tests/validation-boundaries.test.ts:129-135`; Member 1 `lib/contracts/evidence-reconciliation.ts:16-24`; Member 2 `docs/member-2-persistence-handoff.md:29,53-54,137-140`.
- **Expected behavior:** A reconciled event ID must be a UUID. If malformed or external submitted identifiers must be retained for failed attempts, they must remain distinct from the nullable UUID foreign key and must not be presented as a resolved event ID.
- **Required correction:** Enforce the frozen UUID contract for the resolved event path. Member 1 and Member 2 must first decide whether unresolved submissions retain a separate submitted text identifier; implement no schema representation without Member 3 approval.
- **Responsible member:** Member 2 (validator); Member 1 (contract owner); Member 3 (persistence schema).
- **Dependencies:** Event create/validate order, submitted-versus-resolved ID mapping, Member 3 migration decision.
- **Acceptance criteria:** UUID IDs pass; opaque IDs and whitespace-only IDs cannot produce a resolved UUID/result; any retained submitted ID is stored separately and never used as a UUID FK; focused boundary and persistence round-trip tests pass.

### R-03 — Duration bounds and numeric safety

- **Original audit claim:** `durationMinutes` accepts zero, int4 overflow, unsafe integers, and very large integer-form numbers.
- **Classification / priority:** **A / P1.**
- **Relevant contract clause:** Frozen event schema uses integer `.min(1).max(2147483647)` (`lib/validation/evidence.ts:9`); crypto verification uses the same range (`lib/crypto/verify.ts:63`). Member 3's decision register records the DB `duration_minutes > 0` and int4 bound.
- **Actual implementation evidence:** Member 2 checks only `Number.isInteger` and `>= 0` (`11fd7b9:lib/validation/evidence.ts:147-148`). Its own boundary test asserts acceptance of `0`, `2147483648`, `Number.MAX_SAFE_INTEGER + 1`, and `1e21` (`11fd7b9:tests/validation-boundaries.test.ts:175-192`).
- **Exact references:** `11fd7b9:lib/validation/evidence.ts:147-148`; `11fd7b9:tests/validation-boundaries.test.ts:175-192`; Member 1 `lib/validation/evidence.ts:9`; Member 3 `docs/database-schema-review.md:34-35` at `origin/feature/database-schema`.
- **Expected behavior:** Accept only safe integer values in the inclusive range `1..2147483647`.
- **Required correction:** Apply the frozen lower/upper bounds and safe integer validation; retain tests that fail for zero, negative zero, overflow, and unsafe values.
- **Responsible member:** Member 2.
- **Dependencies:** None for validator correction; persistence schema must retain the matching constraint.
- **Acceptance criteria:** `1` and `2147483647` pass; `0`, `-0`, negative, fractional, `2147483648`, unsafe integer and non-finite values fail; DB constraint and API tests agree.

### R-04 — Timestamp grammar and precision

- **Original audit claim:** `Date.parse()` accepts timezone-less, date-only, natural-language, rollover dates, and sub-millisecond timestamps prohibited by the crypto contract.
- **Classification / priority:** **A / P1.**
- **Relevant contract clause:** `lib/crypto/verify.ts:41-47` requires an ISO date-time with `Z` or numeric offset and at most three fractional-second digits; the strict creation schema requires an offset.
- **Actual implementation evidence:** Member 2 uses only finite `Date.parse()` (`11fd7b9:lib/validation/evidence.ts:150-151`). Boundary tests explicitly document those five permissive inputs as accepted (`11fd7b9:tests/validation-boundaries.test.ts:161-172`).
- **Exact references:** `11fd7b9:lib/validation/evidence.ts:150-151`; `11fd7b9:tests/validation-boundaries.test.ts:138-172`; Member 1 `lib/crypto/verify.ts:41-47`.
- **Expected behavior:** Reject values outside the frozen offset ISO grammar, including absent offsets, date-only and natural-language forms, invalid calendar dates, and precision finer than milliseconds.
- **Required correction:** Reuse or match the existing frozen timestamp schema rather than relying on implementation-dependent date parsing.
- **Responsible member:** Member 2.
- **Dependencies:** None.
- **Acceptance criteria:** Valid `Z`/offset strings with 0–3 fractional digits pass; all documented permissive cases, calendar rollover, missing timezone, and 4+ fractional digits fail.

### R-05 — Bounded, trimmed text parity

- **Original audit claim:** Text fields have no upper bounds and are not normalized like Member 1, risking DB rejection or cryptographic digest drift.
- **Classification / priority:** **A / P1.**
- **Relevant contract clause:** Frozen event schema trims and bounds `title` at 200, `description` at 4000, and `evidenceReference` at 2048 characters; canonicalization must consume the normalized event.
- **Actual implementation evidence:** The validator's required-field loop checks nonempty values only (`11fd7b9:lib/validation/evidence.ts:135-137`) and does not normalize them. Boundary tests assert acceptance of 201/10001/2049-character values (`11fd7b9:tests/validation-boundaries.test.ts:195-215`). Member 3's register identifies the corresponding DB bounds as blocked pending Member 2 alignment.
- **Exact references:** `11fd7b9:lib/validation/evidence.ts:135-137`; `11fd7b9:tests/validation-boundaries.test.ts:195-215`; Member 1 `lib/validation/evidence.ts:6-11`; Member 3 `docs/database-schema-review.md:32-37` at `origin/feature/database-schema`.
- **Expected behavior:** Trim text consistently, reject empty-after-trim values, and enforce the frozen per-field bounds before persistence or canonicalization.
- **Required correction:** Apply the frozen normalization and length rules. Do not change the contract to accommodate the validator without explicit Member 1 approval.
- **Responsible member:** Member 2; Member 1 owns contract approval.
- **Dependencies:** Confirm whether malformed submissions preserve raw submitted values separately; this does not change the normalized event contract.
- **Acceptance criteria:** Exact max lengths pass after agreed normalization; over-limit and whitespace-only values fail; the persisted and normalized event values used by proof/canonicalization are identical.

### R-06 — Strict envelope and event keys

- **Original audit claim:** Unexpected envelope and event properties are silently accepted despite the strict Member 1 schemas.
- **Classification / priority:** **A / P1.**
- **Relevant contract clause:** `lib/contracts/evidence-reconciliation.ts:16-24` applies `.strict()` to the event and envelope.
- **Actual implementation evidence:** Member 2 converts input to generic records and validates only known fields (`11fd7b9:lib/validation/evidence.ts:127-145`); the boundary test asserts unknown envelope and event properties are accepted (`:129-135`).
- **Exact references:** `11fd7b9:lib/validation/evidence.ts:127-145`; `11fd7b9:tests/validation-boundaries.test.ts:129-135`; Member 1 `lib/contracts/evidence-reconciliation.ts:16-24`.
- **Expected behavior:** The reconciled submission rejects unknown envelope and event keys deterministically.
- **Required correction:** Apply the strict shared schema or equivalent key checks, preserving only documented fields.
- **Responsible member:** Member 2.
- **Dependencies:** Agreed submission fields and any explicit versioned extension policy.
- **Acceptance criteria:** Unknown top-level and nested event keys fail with structured issues; documented fields continue to pass.

### R-07 — Idempotency replay versus duplicate conflict

- **Original audit claim:** Reusing an `Idempotency-Key` must compare `request_digest` and replay the identical result with 200; returning 409 is noncompliant.
- **Classification / priority:** **E / P1 for decision closure; no replay implementation authorized.**
- **Relevant contract clause:** Member 1's `POST /api/proofs` has a distinct replay/conflict contract (`docs/crypto-integration-contract.md:27`). That does not automatically govern Member 2's validation endpoint. Member 3's database decision register says Member 2 must confirm retry, revalidation, and idempotency semantics (`docs/database-schema-review.md:71-81,173-177`).
- **Actual implementation evidence:** Member 2 returns 409 on a repeated key (`11fd7b9:lib/validation/http.ts:142-145,181-187`). Its draft SQL has unique `(actor_id,idempotency_key)` (`docs/evidence_validation_results.migration.sql:15-17`); `request_digest` is described only as optional in its handoff (`docs/member-2-persistence-handoff.md:63-64`). No approved Member 2 replay rule was found.
- **Exact references:** Above; `docs/integration-dependency-handoff.md` in the current workspace describes Member 1 proof replay separately and validation semantics as pending.
- **Expected behavior:** A key's behavior must match the explicitly approved validation contract; it must not be inferred from `/api/proofs`.
- **Required correction:** Member 1, Member 2, and Member 3 must decide same-payload replay, changed-payload conflict, concurrent duplicate behavior, and whether a digest is persisted before any behavior/schema change. Until then, record current 409 as the documented behavior and do not call it a proven contract violation.
- **Responsible member:** Member 2 (propose semantics); Member 1 (API contract); Member 3 (atomic persistence).
- **Dependencies:** Persistence design and status/version/file-digest inputs to canonical request hashing.
- **Acceptance criteria:** A signed-off decision documents same-key/same-payload, same-key/different-payload, and concurrent outcomes; tests exercise those exact cases; DB uniqueness is atomic. No `request_digest` or replay behavior is required absent approval.

### R-08 — Content-Type validation

- **Original audit claim:** `startsWith("application/json")` accepts invalid subtypes such as `application/jsonfoo`.
- **Classification / priority:** **A / P2.**
- **Relevant contract clause:** Member 2's endpoint documents JSON or multipart input (`11fd7b9:lib/validation/http.ts:147-151`); content types must identify one of those supported media types.
- **Actual implementation evidence:** The parser and request handler use prefix checks (`11fd7b9:lib/validation/http.ts:81-84,147-151`). Thus `application/jsonfoo` enters JSON parsing and is not rejected as unsupported media type if its body parses.
- **Exact references:** `11fd7b9:lib/validation/http.ts:81-84,147-151`.
- **Expected behavior:** Accept the declared JSON media type (including valid parameters such as charset) and the declared multipart type with boundary; reject unrelated media subtypes.
- **Required correction:** Parse/validate the media type rather than treating every string with a shared prefix as the media type.
- **Responsible member:** Member 2.
- **Dependencies:** Documented media-type parameter policy.
- **Acceptance criteria:** Valid JSON and multipart requests continue to pass; `application/jsonfoo`, missing/unknown types, and malformed multipart content types receive 415; body limits and parsing tests remain green.

### R-09 — Multi-role claims and authenticated subject UUID

- **Original audit claim:** `roles.find(first string)` rejects arrays such as `["reviewer","candidate"]`, and the Auth subject is not UUID-validated.
- **Classification / priority:** **E / P2.**
- **Relevant contract clause:** Member 1's frozen auth contract trusts server-controlled singular `app_metadata.role` (`docs/crypto-integration-contract.md:23`). The validation request contract requires `candidateId` to match authenticated identity; persistence expects UUID actor IDs. A multi-role precedence policy is not frozen.
- **Actual implementation evidence:** `SupabaseValidationAuthenticator` chooses singular `role`, otherwise the first string in `roles`, and accepts any string `user.id` (`11fd7b9:lib/validation/supabase.ts:17-30`). Therefore `roles:["reviewer","candidate"]` resolves to reviewer and is denied; the inverse order resolves to candidate. The target tests cover a roles array but do not establish order-independent authorization (`tests/route-integration.test.ts`, test name at `11fd7b9` says “accepts app_metadata.roles array”). A real Supabase `/auth/v1/user` subject and a mocked non-UUID subject were not independently checked against live Auth.
- **Exact references:** `11fd7b9:lib/validation/supabase.ts:17-30`; `11fd7b9:tests/route-integration.test.ts` (roles-array test); Member 1 `docs/crypto-integration-contract.md:23`.
- **Expected behavior:** Role claims must follow one approved server-controlled claim format and explicit multi-role policy. The authenticated subject must be compatible with UUID ownership storage before persistence.
- **Required correction:** Resolve whether the supported contract is singular `role` only or a roles array with membership semantics and precedence. Add UUID guarding if the Auth response contract does not itself guarantee UUIDs. Do not change role precedence based solely on a hypothetical array.
- **Responsible member:** Member 2 (auth implementation/tests); Member 1 (role contract); Member 3 (UUID persistence).
- **Dependencies:** Auth claim format, delegation policy, identity database type.
- **Acceptance criteria:** Approved claim shapes have deterministic tests, including role ordering; candidate authorization cannot be bypassed by user-controlled metadata; malformed subjects fail before persistence with a deliberate client/auth error rather than a DB-shaped 503.

### R-10 — Duplicate malformed-file issues and file parser scope

- **Original audit claim:** Empty `text/plain` can emit duplicate `malformed_file` issues; PDF/JPEG checks are shallow and do not perform full structural parsing or malware scanning.
- **Classification / priority:** **E / P2.**
- **Relevant contract clause:** Member 2 describes metadata/file checks and explicitly distinguishes validation from security or factual assurance. No frozen contract requires malware scanning or full-document decoding in this API.
- **Actual implementation evidence:** Zero bytes add a `malformed_file` issue (`11fd7b9:lib/validation/evidence.ts:92-96`); the text/plain signature branch also returns `malformed: true` for invalid/empty text (`:78-84`), after which the common signature check adds another issue (`:109-112`). PDF/JPEG use marker checks (`:39-48`); PNG has chunk-structure checks (`:50-76`). No scanner integration is evidenced.
- **Exact references:** `11fd7b9:lib/validation/evidence.ts:39-48,50-84,92-112`.
- **Expected behavior:** Issue output should be deterministic and nonredundant if the API contract promises unique field/code issues. File safety claims must not exceed the actual format checks.
- **Required correction:** Decide whether duplicate issue deduplication is part of the response contract and, if yes, add a focused empty-file test and emit one issue per intended validation failure. Document marker checks as syntax heuristics; do not expand scope to malware scanning without an approved security/storage requirement.
- **Responsible member:** Member 2; security/storage owner for any scanning decision.
- **Dependencies:** Error/result issue semantics; file storage and threat model decision.
- **Acceptance criteria:** Empty text file returns one intended malformed issue if deduplication is approved; tests cover PDF/JPEG/PNG/text cases; documentation does not imply malware detection or durable file verification.

### R-11 — API response/error shape and route-path divergence

- **Original audit claim:** Member 2's direct `201`/`422` result and lowercase error codes conflict with Member 1/Member 4 envelopes; POST `/validate` versus GET `/validation` is a split-path defect.
- **Classification / priority:** **B / P1 for combined integration; not a proven Member 2 endpoint violation.**
- **Relevant contract clause:** Member 1's evidence/proof endpoints have their own `{data}` and `ProofApiErrorCode` conventions. Existing integration handoffs explicitly distinguish Member 2's direct validation result and 422 result from an error envelope, with no established type conversion.
- **Actual implementation evidence:** Member 2 returns direct result JSON on 201/422 and `{error:{code,message}}` on endpoint errors (`11fd7b9:lib/validation/http.ts:128-150,181-187`). Separate POST and GET route files are listed in Member 2's contract freeze; the persistence handoff documents `POST /api/v1/evidence/validate` and `GET /api/v1/evidence/validation`. This is a versioned validation API, not the Member 1 create route.
- **Exact references:** `11fd7b9:lib/validation/http.ts:128-150,181-187`; current `docs/integration-dependency-handoff.md` “Confirmed interfaces” and “Open decisions”; Member 1 `docs/crypto-integration-contract.md:22-33`.
- **Expected behavior:** Preserve the distinct endpoint semantics until the API owners approve a common adapter; frontend clients must handle direct validation results, 422, and errors deliberately. Route names may differ by operation if documented consistently.
- **Required correction:** Record the combined client/API mapping and test the agreed contract. Do not blindly wrap Member 2 results in Member 1's envelope or rename routes under this reconciliation.
- **Responsible member:** Member 1 (API integration); Member 2 (validation endpoint); Member 4 (client contract, if active).
- **Dependencies:** Combined API contract and client ownership.
- **Acceptance criteria:** Approved endpoint table identifies method/path, status/result shape, error codes, and client handling; a combined contract test validates it. The direct 422 result remains distinct unless specifically changed by contract approval.

### R-12 — Validation migration location, approval, and application status

- **Original audit claim:** The validation table is absent from `supabase/migrations/` and not applied; current live Supabase has only `evidence_events`, with RLS disabled and permissive default grants.
- **Classification / priority:** **C / P1.**
- **Relevant contract clause:** Member 3's available decision register states validation persistence decisions require approval before migration (`origin/feature/database-schema:docs/database-schema-review.md:69-81,110-120,171-179`). Infrastructure verification plan says all capabilities are unverified and requires isolated evidence (`:5,140-153`).
- **Actual implementation evidence:** The `11fd7b9` tree has only `.gitkeep` under `supabase/migrations/`; the validation SQL is explicitly a draft outside that directory (`docs/evidence_validation_results.migration.sql:1-3`). Member 2 handoff explicitly says no migration is created or modified and the draft is unapplied (`docs/member-2-persistence-handoff.md:5-6`). The claim about the *current live* database state is only reported in the supplied audit and older repository documents; this reconciliation did not connect to or query Supabase. The available Member 3 register itself says no live database schema was inspected at its review (`database-schema-review.md:124`).
- **Exact references:** `11fd7b9:docs/evidence_validation_results.migration.sql:1-3`; `11fd7b9:docs/member-2-persistence-handoff.md:5-6`; `origin/feature/database-schema:docs/database-schema-review.md:69-81,104-120,124,171-179`; `origin/feature/database-schema:docs/infrastructure-verification-plan.md:5,140-153`.
- **Expected behavior:** No validation persistence route is treated as deployable until Member 3 approves a migration, the migration is applied in the authorized target, and schema/RLS/grants are verified with recorded evidence.
- **Required correction:** Keep the SQL draft outside active migrations until approvals. Member 3/operations must supply current schema and migration-history evidence in an authorized environment. The “live state” in the audit remains unverified here.
- **Responsible member:** Member 3 and database operations; Member 2 for the approved table contract.
- **Dependencies:** R-13, R-20, security review, approved environment and rollout plan.
- **Acceptance criteria:** An approved migration is present in the correct migration directory, reviewed and applied only through the approved process; recorded schema version, RLS/policies, effective grants, and targeted synthetic tests match the approved design. No claim of live status is made without fresh evidence.

### R-13 — Draft SQL versus Member 3's pending schema decisions

- **Original audit claim:** Draft SQL omits submitted/resolved ID separation, `candidate_id`, `request_digest`, status/issues cardinality, and uses `failure_reasons` while TypeScript uses `issues`.
- **Classification / priority:** **C / P1.**
- **Relevant contract clause:** Member 3's database decision register says these validation choices remain open and no final contract may be inferred from proposed SQL (`origin/feature/database-schema:docs/database-schema-review.md:71-81,173-177`). Member 2's own handoff calls the event/column choices blocked (`docs/member-2-persistence-handoff.md:48-65`).
- **Actual implementation evidence:** The draft has `event_id text`, `failure_reasons jsonb`, actor ID, status, idempotency key and unique constraint, but lacks candidate ID, resolved UUID FK, request digest, and status/reasons cardinality check (`11fd7b9:docs/evidence_validation_results.migration.sql:5-18`). Member 2's persistence code reads/writes `failure_reasons` while exposing `issues` (`lib/validation/supabase.ts:55-78,85-113`). The handoff describes alternatives; Member 3 has not selected one.
- **Exact references:** `11fd7b9:docs/evidence_validation_results.migration.sql:5-18`; `11fd7b9:lib/validation/supabase.ts:51-78,85-113`; `11fd7b9:docs/member-2-persistence-handoff.md:48-65,71-90,103-112`; Member 3 register lines cited above.
- **Expected behavior:** One approved persistence schema and code mapping must agree. Neither the audit nor draft SQL can decide whether to retain raw submitted IDs, whether a candidate column is needed, how issues are named, or which optional integrity checks are required.
- **Required correction:** Member 2 and Member 3 must sign off on the field map/status invariants and idempotency design before a migration is authored. Resolve required-vs-optional `candidate_id`, submitted/resolved event identity, `issues`/`failure_reasons`, status cardinality, and request-digest semantics explicitly.
- **Responsible member:** Member 3 (schema); Member 2 (API mapping); Member 1 (cross-contract owner).
- **Dependencies:** R-02, R-07, R-12, and ownership/delegation decision.
- **Acceptance criteria:** A single approved field matrix maps every API result property to a SQL column or documented derived field; FK, nullability, constraints, indexes, and status/issues invariants are reviewed; mapping tests cover both validated and needs-review rows.

### R-14 — `PUBLIC` privileges, append-only claim, and database ownership protection

- **Original audit claim:** Draft revokes from `anon` and `authenticated` but not `PUBLIC`; it calls the table append-only without a trigger preventing service-role update/delete.
- **Classification / priority:** **C / P1 for migration approval; current effective privileges are unverified.**
- **Relevant contract clause:** Member 2's persistence handoff explicitly lists `REVOKE ALL ... FROM PUBLIC, anon, authenticated` and service-role `SELECT, INSERT` as required hardening (`11fd7b9:docs/member-2-persistence-handoff.md:123-131`). The Member 3 register says RLS, authorized writes, service-role boundaries and security review remain blockers (`origin/feature/database-schema:docs/database-schema-review.md:104-120`).
- **Actual implementation evidence:** Draft SQL revokes only from `anon, authenticated` and grants service role `SELECT, INSERT` (`11fd7b9:docs/evidence_validation_results.migration.sql:28-36`); the table comment says “Append-only” (`:38-39`) but has no update/delete trigger. That proves a draft-text gap, not effective live access. Table ownership, default ACLs, inherited grants, and service-role behavior were not independently queried. Member 3's infrastructure-verification plan requires grant/policy verification in an isolated setting.
- **Exact references:** `11fd7b9:docs/evidence_validation_results.migration.sql:28-39`; `11fd7b9:docs/member-2-persistence-handoff.md:123-131`; `origin/feature/database-schema:docs/database-schema-review.md:104-120`; `origin/feature/database-schema:docs/infrastructure-verification-plan.md:7-18,140-153`.
- **Expected behavior:** Effective access must satisfy the approved least-privilege model; append-only must be enforced, not merely described. Whether an owner/service-role bypass requires a trigger is an explicit security/schema decision, not inferred here.
- **Required correction:** Before migration approval, Member 3/security reviewer must define required PUBLIC/default-ACL revocations, precise grants, RLS policies, table-owner treatment, and whether a trigger is required to prohibit update/delete even from elevated writers. Verify effective privileges after deployment.
- **Responsible member:** Member 3 and security reviewer; Member 2 updates SQL only after approval.
- **Dependencies:** R-12, R-13, independent security review, deployment ownership model.
- **Acceptance criteria:** Approved role/grant matrix includes PUBLIC, anon, authenticated, service role, and owner behavior; synthetic privilege tests show only intended operations; append-only claim is enforced by grants plus approved DB guard and tests; no unauthorized direct writes or updates/deletes succeed.

### R-15 — Whitespace persistence round-trip mismatch

- **Original audit claim:** Whitespace-only event IDs and evidence references are normalized in the result but persisted raw, so POST and later GET differ.
- **Classification / priority:** **A / P1.**
- **Relevant contract clause:** Frozen text fields are trimmed and nonempty. Persistence must preserve the public result semantics and event identity contract.
- **Actual implementation evidence:** Validator uses trimmed/nonempty semantics and emits `"unknown"`/`undefined` for whitespace (`11fd7b9:lib/validation/evidence.ts:135-137,160-164`). Repository extracts raw string values into the insert record (`lib/validation/supabase.ts:51-78`) and returns stored strings without trimming, mapping only `null` event IDs to `"unknown"` (`:103-113`). Thus the persisted round-trip can differ.
- **Exact references:** `11fd7b9:lib/validation/evidence.ts:135-164`; `11fd7b9:lib/validation/supabase.ts:51-78,103-113`.
- **Expected behavior:** POST result, persisted row, and owner-scoped GET represent the same normalized identifier/reference or same explicit unresolved representation.
- **Required correction:** Normalize once at the contract boundary and persist the same normalized values, or retain submitted raw values in separately named audit fields. Do not silently transform a raw submitted identifier into a UUID field.
- **Responsible member:** Member 2.
- **Dependencies:** R-02 and R-13 field decision.
- **Acceptance criteria:** Round-trip tests cover whitespace, missing values, malformed ID, empty reference, and valid reference; POST and subsequent GET fields match the agreed result contract exactly.

### R-16 — Validation issue structure trusted on database read

- **Original audit claim:** `findForUser` checks only that `failure_reasons` is an array and casts elements to `ValidationIssue[]`.
- **Classification / priority:** **A / P2.**
- **Relevant contract clause:** Member 2's result contract defines ordered issues with `{field, code, message}` and enumerated issue codes (`11fd7b9:types/validation.ts`; persistence handoff `:84-90`).
- **Actual implementation evidence:** Read validation checks `Array.isArray(row.failure_reasons)` but casts it directly to the result type (`11fd7b9:lib/validation/supabase.ts:96-113`). The draft SQL checks only that JSONB is an array (`docs/evidence_validation_results.migration.sql:13-14`).
- **Exact references:** `11fd7b9:lib/validation/supabase.ts:96-113`; `11fd7b9:docs/evidence_validation_results.migration.sql:13-14`; `11fd7b9:docs/member-2-persistence-handoff.md:84-90`.
- **Expected behavior:** Persisted issue elements returned by the repository conform to the public result type; corrupted rows fail explicitly instead of being exposed as well-typed data.
- **Required correction:** Choose approved DB-level JSON shape validation, application-level schema validation, or both. Surface malformed persisted rows through the repository's standard explicit error path.
- **Responsible member:** Member 2; Member 3 for SQL constraints.
- **Dependencies:** R-13 issue column/schema decision.
- **Acceptance criteria:** Valid issue arrays round-trip; invalid element shape/code/type is rejected and results in an explicit retrieval failure; no unchecked cast remains on this persistence boundary.

### R-17 — Branch collision, TypeScript extensions, and test runner integration

- **Original audit claim:** Combining branches creates a `lib/validation/evidence.ts` collision, `.ts` import-suffix compiler failures under the Member 1 tsconfig, and Vitest versus `node:test` runner conflict.
- **Classification / priority:** **B / P1.**
- **Relevant contract clause:** Cross-branch integration requires coordinated module ownership, imports, and test execution; current handoffs do not record a combined build/test pass.
- **Actual implementation evidence:** Both branches define `lib/validation/evidence.ts` with different validation responsibilities (verified in `feature/crypto-integration` and `11fd7b9`). Member 2 imports type modules with `.ts` suffixes (`11fd7b9:lib/validation/evidence.ts:1-2`); current workspace `tsconfig.json` uses `"moduleResolution": "bundler"` and does not set `allowImportingTsExtensions`. Member 2 tests import `node:test`; current workspace runs Vitest. No combined build was run during this reconciliation.
- **Exact references:** `11fd7b9:lib/validation/evidence.ts:1-2`; current `tsconfig.json`; current `vitest.config.ts`; `11fd7b9:tests/evidence-validation.test.ts:1-4`; current `docs/integration-dependency-handoff.md`, “Branch and integration dependencies.”
- **Expected behavior:** A coordinated combined tree has no duplicate module ownership, compiles under one supported TypeScript configuration, and runs its tests through an agreed runner.
- **Required correction:** Select distinct module names/ownership and a single import-suffix convention; decide whether Node tests are retained, ported, or run as a separate documented command. Run the combined typecheck, targeted suites, and production build before integration approval. The reported TS5097 failure is not independently reproduced here and remains a build check, not an asserted observed result.
- **Responsible member:** Member 1 (integration); Member 2 (module/test adaptation); build owner.
- **Dependencies:** Member 2 paused until correction specification and explicit assignment; dependency manifests/configuration owner approval.
- **Acceptance criteria:** Clean combined branch passes `tsc --noEmit`, all agreed test commands, and production build; module exports have unambiguous ownership; no TS5097 or duplicate-path conflict remains.

### R-18 — Documentation revision and test-count drift

- **Original audit claim:** Member 2 docs cite stale commits and 16 tests despite later 20-test and 28-test suites.
- **Classification / priority:** **D / P2.**
- **Relevant contract clause:** Audit records and test instructions must identify the exact tested commit and command; documentation is not evidence that a different commit was tested.
- **Actual implementation evidence:** `docs/member-2-contract-freeze.md:5-6,26-28` calls `f6b534b` its baseline and records 16 tests. `docs/evidence-validation.md` retains prior-commit wording. At `11fd7b9`, the two core test files contain 20 test cases (11 + 9), and adding `validation-boundaries.test.ts` brings the total to 28 (8 additional). The clean 20-test command was reproduced successfully; the 28 count is source-test count, not a separately executed 28-test run in this reconciliation.
- **Exact references:** `11fd7b9:docs/member-2-contract-freeze.md:5-6,26-28`; `11fd7b9:docs/evidence-validation.md:7,31`; `11fd7b9:tests/evidence-validation.test.ts`; `11fd7b9:tests/route-integration.test.ts`; `11fd7b9:tests/validation-boundaries.test.ts`. Test source count: 11 + 9 + 8.
- **Expected behavior:** Each test report names the tested revision, exact command, runtime, result, and whether it was executed versus counted.
- **Required correction:** Update commit/revision history and totals only after executing the matching test set. Preserve historical baseline results with clear labels instead of overwriting them as current results.
- **Responsible member:** Member 2; Member 1 reviews integration record.
- **Dependencies:** Final candidate revision and test-runner decision (R-17).
- **Acceptance criteria:** Docs distinguish baseline 16 from current 20/28; report exact tested SHA and actual commands; all documented counts match executed test output.

### R-19 — File bytes, durable association, and storage readiness

- **Original audit claim:** Uploaded bytes are discarded and not linked/hashed; no storage buckets or end-to-end file association are available.
- **Classification / priority:** **C / P1 for any durable-file integration; storage state itself is unverified here.**
- **Relevant contract clause:** Member 2's persistence handoff explicitly states it persists validation metadata/issues only and not uploaded bytes (`11fd7b9:docs/member-2-persistence-handoff.md:10-15`). Member 3's available register says file cardinality, sharing, and attempt linkage need approval (`database-schema-review.md:48-67,71-81`).
- **Actual implementation evidence:** Route validation reads bytes for in-request checks but persistence records metadata/result only (`11fd7b9:lib/validation/http.ts`; `lib/validation/supabase.ts:51-78`). The handoff says no durable evidence-file table/storage relationship is established. The audit's live bucket count and storage observations were not independently queried.
- **Exact references:** `11fd7b9:docs/member-2-persistence-handoff.md:10-15,55-56`; `11fd7b9:lib/validation/supabase.ts:51-78`; Member 3 `docs/database-schema-review.md:48-67` at `origin/feature/database-schema`.
- **Expected behavior:** Metadata validation must not imply bytes were durably stored or bound to `evidenceReference`. Any file relationship follows an approved storage lifecycle.
- **Required correction:** Keep the endpoint explicitly metadata/in-memory-validation scoped unless Member 3/data owner approve durable storage, object identity, retention, sharing/removal, and validation-attempt cardinality. Verify live bucket state before making deployment claims.
- **Responsible member:** Member 3/storage owner; Member 2 for API semantics.
- **Dependencies:** File lifecycle, threat model, storage permissions, R-13.
- **Acceptance criteria:** Docs and responses distinguish in-request bytes from durable stored objects; any future file FK has approved lifecycle/ownership rules and synthetic storage tests; no bucket state is claimed without current evidence.

### R-20 — Live Supabase schema, RLS, and ownership state

- **Original audit claim:** Live project has only `public.evidence_events`, RLS disabled, no ownership columns, and public-schema default grants exposing the table.
- **Classification / priority:** **C / P1; reported concern, not independently verified for current live state.**
- **Relevant contract clause:** Member 1's crypto integration contract identifies ownership/RLS as a Member 3 blocker; Member 3's latest available decision register says no live schema was inspected in that review and security policies remain unverified (`origin/feature/database-schema:docs/database-schema-review.md:19,104-120,124`).
- **Actual implementation evidence:** Current repository documentation (for example `docs/crypto-persistence-schema-proposal.md`) reports a prior read-only inspection finding RLS disabled and missing ownership fields. Member 2's independent audit reports the same project state and default ACL finding. No fresh database query was performed in this assignment. The supplied Member 3 reconciliation document is unavailable.
- **Exact references:** Current `docs/crypto-integration-contract.md:47-49`; current `docs/crypto-persistence-schema-proposal.md` “Critical Live Database Security Finding”; `origin/feature/database-schema:docs/database-schema-review.md:104-120,124`; supplied `docs/member-2-independent-audit.md` §§3.2 and 4.
- **Expected behavior:** No live validation or evidence ownership flow is enabled until current ownership schema, RLS policies, effective grants, service-role boundaries, and migration state are verified and approved.
- **Required correction:** Obtain Member 3's current environment-scoped reconciliation and migration evidence through the authorized process. Do not enable RLS alone, infer effective permissions from the SQL draft, or override Member 3's rollout decisions.
- **Responsible member:** Member 3 and database operations; independent security reviewer; Member 1 controls integration gate.
- **Dependencies:** R-12, R-14, ownership contract and approved security review.
- **Acceptance criteria:** Current schema/version, ownership columns, RLS policies, grants/default ACLs, and application status are recorded; authorized synthetic access tests demonstrate expected allow/deny paths; independent security review and Member 3 approval are recorded.

### R-21 — Missing live/integration evidence

- **Original audit claim:** No live Auth, real PostgREST/race, cross-user RLS, end-to-end create→validate→proof, or persistence round-trip test exists; mocks do not establish integration readiness.
- **Classification / priority:** **C / P1.**
- **Relevant contract clause:** Member 3 verification plan requires isolated synthetic evidence before capabilities are called verified (`origin/feature/database-schema:docs/infrastructure-verification-plan.md:5,140-153`). Integration handoff explicitly says no combined runtime/live database was tested.
- **Actual implementation evidence:** Audited Node tests use mocked request/auth/repository or fetch paths (e.g. `11fd7b9:tests/route-integration.test.ts`); the handoff documents no live/combined test result. Current Member 3 infrastructure verification plan marks capabilities unverified. This reconciliation did not use credentials or contact live infrastructure.
- **Exact references:** `11fd7b9:tests/route-integration.test.ts`; current `docs/integration-dependency-handoff.md` “Scope and evidence”; `origin/feature/database-schema:docs/infrastructure-verification-plan.md:5,140-153`.
- **Expected behavior:** Mock tests remain useful unit evidence, but live integration, database ownership, race behavior, and infrastructure claims require separately authorized isolated synthetic verification.
- **Required correction:** Add an approved isolated verification plan and evidence for auth claims, persistence, duplicate-key race, owner isolation, round-trip, and the agreed end-to-end flow. Do not run these against production or infer success from mocks.
- **Responsible member:** Member 3/operations for environment and DB; Member 2 for validation integration; Member 1 for cross-service flow.
- **Dependencies:** Approved schema and environment, credentials handled outside chat, R-12 through R-20, security approval.
- **Acceptance criteria:** Evidence records environment/version, synthetic data, exact procedures, expected/observed outcomes, boundaries, exceptions, and owner review; every required scenario passes or remains explicitly blocked. No live test is claimed from the existing mocked suite.

## Overall reconciliation

**Confirmed contract violations:** R-02 through R-06, R-08, R-15, and R-16. These findings are supported by the frozen schemas and audited source/tests.

**Integration/configuration issues:** R-11 and R-17. They block combined readiness but do not authorize a unilateral API redesign.

**Infrastructure dependencies:** R-12 through R-14, R-19 through R-21. The validation SQL is a draft and Member 3 decisions remain pending. Current live database status is not independently verified here.

**Documentation inconsistency:** R-18.

**Potential false positives / unresolved policy questions:** R-01, R-07, R-09, and R-10. R-01's specific failure claim is disproved by a clean reproduction on the cited Node version. R-07 and R-09 require contract decisions. R-10's duplicate issue is observable, while the claimed requirement for malware/full structural scanning is not established.

Member 2 remains implementation-paused. The target remains unmerged. This reconciliation assigns no implementation work and approves no schema/configuration changes.
