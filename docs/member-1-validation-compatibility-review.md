# Member 1 Independent Review of Member 2 Validation Deliverables

**Reviewer:** Member 1 (Integration Lead & Cryptographic Workstream Owner)  
**Mode:** READ-ONLY INDEPENDENT REVIEW (no edits to Member 1/2/3 source or migrations; no commits, merges, pushes, or live DB mutations)  
**Review Target Reported:** `feature/evidence-validation` @ `f6b534bda7bc4684d66f931f766b46ea2bbd6159`  
**Latest Accessible Remote Ref:** `origin/feature/evidence-validation` @ `47390eafe967882a2c0989f461ea519c723b3a10`  
**Member 1 Cryptographic & Integration Baseline:** `feature/crypto-integration` @ `7cc3fc37a9baebb6356e52276bef56d57475c3d5` (preserving Layer 1 frozen baseline `85c19c4bfd3eae0b2a8e3e49763dde4e18485637`)  
**Final Review Verdict:** **`BLOCKED`** *(target commit `f6b534bda` and required documents are unpushed/inaccessible; accessible revision `47390ea` also contains multiple **`REVISION REQUIRED`** cryptographic, validation, persistence, and authorization incompatibilities)*

---

## 1. Repository and Branch State

| Repository / Branch / Ref | Commit SHA | Verified State & Accessibility |
| --- | --- | --- |
| `feature/crypto-integration` (`origin/feature/crypto-integration`, active local checkout) | `7cc3fc37a9baebb6356e52276bef56d57475c3d5` | Accessible (`VERIFIED`). Clean working tree prior to writing this review. Baseline checks re-run: `npm run typecheck` (`tsc --noEmit`, `exit 0`), `npm test` (`vitest run`: `10` test files, `85` tests passed with mocked Supabase/fetch adapters). |
| Layer 1 crypto baseline worktree (`WorkFlow-Atlas-crypto`) | `85c19c4bfd3eae0b2a8e3e49763dde4e18485637` | Accessible (`VERIFIED`). `git diff` against `7cc3fc3` confirms `0` changes across the 6 accepted files (`types/crypto.ts`, `lib/crypto/canonicalize.ts`, `lib/crypto/hash.ts`, `lib/crypto/key-resolver.ts`, `lib/crypto/verify.ts`, `tests/crypto-verify.test.ts`). |
| `feature/evidence-validation` (reported target) | `f6b534bda7bc4684d66f931f766b46ea2bbd6159` | **INACCESSIBLE / `BLOCKED`**. `git rev-parse --verify f6b534bda7bc4684d66f931f766b46ea2bbd6159^{commit}` failed; `git ls-remote origin`, GitHub `/branches`, `/forks` (`[]`), `/pulls?state=all` (`#1` only from `VINI13-GIT`), and `/commits/f6b534bda7bc4684d66f931f766b46ea2bbd6159` (HTTP `422`) confirm `f6b534bda` is not present locally or pushed to `origin` (`sahildharamkar746-stack/WorkFlow-Atlas`). |
| `origin/feature/evidence-validation` (latest accessible ref) | `47390eafe967882a2c0989f461ea519c723b3a10` | Accessible (`VERIFIED` read-only via `git show`). Contains 2 commits ahead of `main` (`6cf3a0a`): `7b9129c` (`Add evidence validation service and API contract`) and `47390ea` (`Wire authenticated evidence validation API`). Tests at `47390ea` (`tests/evidence-validation.test.ts`, `tests/route-integration.test.ts`) use `node:test` (`node --experimental-strip-types --test`) and were inspected read-only; not executed against combined `7cc3fc3`. |
| `origin/feature/database-schema` / `takeover/database-schema` | `569913126c0ca957b43ce39ab7508b0cc63effa3` | Accessible (`VERIFIED`). Docs-only schema register and infra verification plan; no SQL migrations on branch. Live Supabase project `avpyrhawufdxgzbnqfhd` has only `public.evidence_events` (`0` rows, RLS disabled, no ownership columns). |

### Inspected Member 1 Files (`7cc3fc3`)
- [types/evidence.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/evidence.ts), [types/evidence-api.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/evidence-api.ts), [types/crypto.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/crypto.ts), [types/proof.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/proof.ts), [types/auth.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/auth.ts), [types/audit.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/audit.ts), [types/disclosure.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/disclosure.ts)
- [lib/contracts/evidence-reconciliation.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/contracts/evidence-reconciliation.ts), [lib/validation/evidence.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/validation/evidence.ts)
- [lib/crypto/canonicalize.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/canonicalize.ts), [lib/crypto/hash.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/hash.ts), [lib/crypto/verify.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/verify.ts), [lib/proof/orchestrator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts), [lib/proof/repository.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/repository.ts), [lib/proof/validation.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/validation.ts), [lib/proof/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/handlers.ts), [lib/proof/runtime.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts)
- [lib/auth/authenticator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts), [lib/disclosure/authorization.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/disclosure/authorization.ts), [lib/supabase/crypto-adapters.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts), [lib/supabase/server.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/server.ts)
- [app/api/evidence/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/route.ts), [app/api/evidence/[id]/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/%5Bid%5D/route.ts), [lib/evidence/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts), [lib/evidence/repository.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/repository.ts)
- [supabase/migrations/20261227181308_create_evidence_events.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/supabase/migrations/20261227181308_create_evidence_events.sql), [docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql)
- [docs/crypto-integration-contract.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/crypto-integration-contract.md), [docs/integration-readiness.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/integration-readiness.md), [docs/evidence-api-security-remediation-plan.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/evidence-api-security-remediation-plan.md), [docs/infrastructure-takeover-audit.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/infrastructure-takeover-audit.md)

### Inspected Member 2 Files (`origin/feature/evidence-validation@47390ea`)
- `47390ea:docs/evidence-validation.md`
- `47390ea:types/evidence.ts`, `47390ea:types/validation.ts`
- `47390ea:lib/validation/evidence.ts`, `47390ea:lib/validation/http.ts`, `47390ea:lib/validation/supabase.ts`
- `47390ea:app/api/v1/evidence/validate/route.ts`
- `47390ea:tests/evidence-validation.test.ts`, `47390ea:tests/route-integration.test.ts`

---

## 2. Documents Reviewed

| Requested / Available Document | Source State | Review Status & Finding |
| --- | --- | --- |
| `docs/member-2-contract-freeze.md` (`f6b534bda`) | **Missing from local disk, `.git` objects, and `origin`** | **`BLOCKED`** — Document does not exist on `origin/feature/evidence-validation@47390ea` or in the workspace; cannot verify frozen contract claims or updated field specs. |
| `docs/member-2-persistence-handoff.md` (`f6b534bda`) | **Missing from local disk, `.git` objects, and `origin`** | **`BLOCKED`** — Document does not exist on `origin/feature/evidence-validation@47390ea` or in the workspace; cannot verify updated `evidence_validation_results` DDL or retry/idempotency changes. |
| `docs/member-2-crypto-handoff.md` (`f6b534bda`) | **Missing from local disk, `.git` objects, and `origin`** | **`BLOCKED`** — Document does not exist on `origin/feature/evidence-validation@47390ea` or in the workspace; cannot verify validation-to-crypto handoff assumptions, dual-ID proof claims, or file-hashing claims. |
| `docs/evidence-validation.md` (`47390ea`) | Accessible via `origin/feature/evidence-validation` | **Reviewed (`REVISION REQUIRED` / `BLOCKED`)** — Documents `POST /api/v1/evidence/validate` contract, unapplied `evidence_validation_results` DDL (`event_id text`, `failure_reasons jsonb`), metadata-only file scope, and Bearer token integration. Contains explicit conflicts with Member 1 (`7cc3fc3`) and omits `candidateId` from its request example despite requiring it in handler code. |

---

## 3. Evidence Identity Compatibility

- **Member 1 UUID Requirement (`VERIFIED`):**
  - `public.evidence_events.id` ([20261227181308_create_evidence_events.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/supabase/migrations/20261227181308_create_evidence_events.sql)) is `uuid primary key default gen_random_uuid()`.
  - Member 1 validation ([lib/validation/evidence.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/validation/evidence.ts), [lib/contracts/evidence-reconciliation.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/contracts/evidence-reconciliation.ts), [lib/proof/validation.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/validation.ts)) enforces `z.uuid()`.
  - Frozen Layer 1 verification ([lib/crypto/verify.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/verify.ts)) enforces `id: uuidSchema` (`z.uuid()`), `evidenceIds: z.array(uuidSchema)`, and positional equality `event.id === envelope.evidenceIds[idx]`.
  - [docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql) stores `evidence_proofs.evidence_ids uuid[]` and joins `evidence_proof_items.evidence_id uuid references public.evidence_events(id)`.
- **Member 2 Accessible Identity Handling (`47390ea`, `REVISION REQUIRED`):**
  - `47390ea:lib/validation/evidence.ts` accepts any trimmed non-empty string for `event.id` (tested with `"evt-1"`, `"evt-route"`, `"invalid-event"`) and substitutes `"unknown"` when absent; `47390ea:docs/evidence-validation.md` declares `event_id text`.
  - Any non-UUID `event.id` fails PostgreSQL persistence into `public.evidence_events`, fails `reconciledEvidenceEventSchema`, and fails Layer 1 `verifyEvidenceProof` (`INVALID_INPUT`).
- **Dual-ID Evaluation (`f6b534bda`: `BLOCKED`; Cryptographic Rule: `ACCEPTED WITH CONDITIONS` only with strict separation):**
  - Member 2's claimed `f6b534bda` dual-ID design is **`BLOCKED`** because `docs/member-2-contract-freeze.md` and `docs/member-2-persistence-handoff.md` could not be inspected.
  - Under Layer 1 crypto semantics, **submitted client text IDs cannot substitute for persisted UUIDs**. A dual-ID persistence design (`submitted_event_id text` for external client/trace correlation + nullable resolved `event_id uuid references public.evidence_events(id)`) is cryptographically acceptable **only under all three conditions**:
    1. Canonical payload construction (`NormalizedEvidencePayloadV1.id`), `SigningEnvelopeV1.evidenceIds`, and `evidence_proof_items.evidence_id` MUST use exclusively the server-persisted `public.evidence_events.id` UUID.
    2. `submitted_event_id` MUST NEVER be hashed into `evidenceDigest` or treated as `NormalizedEvidencePayloadV1.id` (which would cause `REFERENCE_MISMATCH` / `INVALID_INPUT` against stored records).
    3. Proof eligibility checks (if enabled) MUST match validation records against the resolved canonical `event_id uuid` (not a mutable or unverified client text string).

---

## 4. Canonical Payload Compatibility

Direct comparison of Member 2 (`47390ea`) against Member 1's 9-field `NormalizedEvidencePayloadV1` ([types/crypto.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/crypto.ts)), `reconciledEvidenceEventSchema` ([lib/contracts/evidence-reconciliation.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/contracts/evidence-reconciliation.ts)), [lib/crypto/canonicalize.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/canonicalize.ts), [lib/crypto/hash.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/hash.ts), and `normalizeEvidenceEventV1` / `buildSignedEvidenceMessageV1` ([lib/crypto/verify.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/verify.ts)):

| Dimension | Member 1 Crypto & Persisted Contract (`7cc3fc3`) | Member 2 Accessible Contract (`47390ea`) | Compatibility & Classification |
| --- | --- | --- | --- |
| **Field Names (9 payload fields)** | `id`, `persona`, `eventType`, `title`, `description`, `timestamp`, `durationMinutes`, `source`, `evidenceReference`. `.strict()` rejects unknown keys on `EvidenceEvent`, `reconciledSubmissionEnvelopeSchema`, and `evidenceEventSchema`. | `types/evidence.ts` has the identical 9 `EvidenceEvent` fields (`ACCEPTED`). `validateEvidenceSubmission` wraps `{ schemaVersion, candidateId, event, file? }` and ignores extra unknown keys on `event` (`REVISION REQUIRED`). `f6b534bda` contract freeze spec is `BLOCKED`. | **Base 9 names `ACCEPTED`; extra-key / wrapper mismatch `REVISION REQUIRED`; `f6b534bda` `BLOCKED`** |
| **Module Path Collision** | `lib/validation/evidence.ts` exports `createEvidenceSchema`, `evidenceListQuerySchema`, `evidenceIdSchema` (Zod). | `47390ea:lib/validation/evidence.ts` exports `validateEvidenceSubmission`, `EvidenceValidationService`, etc. (no Zod). | **`REVISION REQUIRED`** (unmergeable without rename to e.g. `evidence-creation.ts` vs `evidence-metadata.ts`) |
| **`id` Field Type** | `z.uuid()` required in `evidenceEventSchema`, `reconciledEvidenceEventSchema`, `createProofRequestSchema`, and SQL `uuid` columns. | Accepts any non-empty trimmed string (`nonEmpty`), defaulting missing IDs to `"unknown"`. | **`REVISION REQUIRED`** |
| **Text Length & Trimming (`title`, `description`, `evidenceReference`)** | `title`: `1..200`, `description`: `1..4000`, `evidenceReference`: `1..2048` (with non-whitespace requirement; `createEvidenceSchema` trims before storing; `verify.ts` checks length without mutating strings; `canonicalize.ts` caps payload at `1,048,576` UTF-8 bytes and nesting depth `32`). | Checks `typeof === "string" && trim().length > 0` with **no max length checks** and **does not trim** before validation/return. Pre-trim hashing vs post-trim DB storage would produce mismatched SHA-256 digests! | **`REVISION REQUIRED`** |
| **Timestamp Normalization & Precision** | Requires `z.iso.datetime({ offset: true })` matching `MILLISECOND_OR_COARSER_OFFSET_ISO` (`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$`); normalized via `new Date(...).toISOString()` matching Postgres `toEvidenceEvent`. | Checks `Number.isFinite(Date.parse(event.timestamp))` only — permits offset-less timestamps (host timezone ambiguity), non-ISO formats, and >millisecond fractional seconds rejected by Layer 1 `verify.ts`. | **`REVISION REQUIRED`** |
| **Duration Constraints** | Integer `1..2147483647` (`duration_minutes > 0`, 32-bit signed int in live Postgres). | `Number.isInteger(...) && event.durationMinutes >= 0` — permits `0` and values `> 2147483647` (fails Postgres CHECK/int4 and `verify.ts`). | **`REVISION REQUIRED`** |
| **Nullability & JSON Canonicalization Behavior** | `canonicalize.ts` rejects `undefined` properties, `NaN`/`Infinity`, `-0` -> `"0"`, non-plain objects, accessors, and unpaired UTF-16 surrogates, sorting keys by UTF-16 code units. Normalized events have zero nullable fields. | Coerces missing fields during issue collection without validating UTF-16 surrogate validity or plain-object/strict-type invariants. | **`REVISION REQUIRED`** |
| **Hashing Boundary (`lib/crypto/hash.ts`)** | `buildSignedEvidenceMessageV1` computes `evidenceDigest` strictly over `JCS({ evidenceSchemaVersion: 1, events: NormalizedEvidencePayloadV1[] })`. | Does not hash payloads (`47390ea` omits cryptographic digests; `f6b534bda:docs/member-2-crypto-handoff.md` is `BLOCKED`). | **`BLOCKED`** on `f6b534bda` |

---

## 5. Validation Eligibility

**Question:** Should proof creation require `status === "validated"`, `valid === true`, and `issues.length === 0`?

- **Current State (`VERIFIED`):** `ProofOrchestrationService.createProof` ([lib/proof/orchestrator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts)) currently verifies evidence existence and `candidateId` ownership via `EvidenceReadPort`; it does **not** check `evidence_validation_results`.
- **Decision (`ACCEPTED WITH CONDITIONS` architecturally / `BLOCKED` on `f6b534bda` contract):**
  - Requiring a persisted passing validation record (`status === "validated" && valid === true && issues.length === 0`) aligns with `47390ea`'s invariant (`status = issues.length === 0 ? "validated" : "needs_review"`) and fulfills Workflow Steps 2–8, **strictly subject to four conditions**:
    1. **Trust boundary preservation:** `status === "validated"` denotes schema/metadata completeness only. It MUST NOT alter `ProofVerificationReport.issuerTrust` (`status: "not_assessed"`) or misrepresent signature validity as real-world truth.
    2. **Canonical payload & UUID binding:** Validation checks MUST enforce Member 1 bounds (UUID, `durationMinutes >= 1`, offset ISO timestamp, string lengths) and link deterministically to the persisted `public.evidence_events.id` UUID (plus a digest of the validated event payload) so unvalidated post-validation mutations cannot be signed silently.
    3. **Non-bypassable enforcement location:** Eligibility enforcement belongs inside `ProofOrchestrationService.createProof` (and optionally `public.create_evidence_proof_atomic`), using server-persisted validation state rather than trusting any caller-supplied boolean flag.
    4. **Auditability:** Denied proof attempts due to missing/failed validation should record a `PROOF_GENERATION_FAILED` or `PROOF_ACCESS_DENIED` audit event (`FORBIDDEN` or domain conflict code) cleanly without breaking `create_evidence_proof_atomic` atomicity.

---

## 6. Pipeline Order

**Evaluated Sequences:**
1. **Option 1:** `Create evidence -> validate -> generate proof`
2. **Option 2:** `Validate submission -> persist evidence -> generate proof`

- **Verified Defect in Current Split-Route Option 2 (`REVISION REQUIRED`):**
  - On `47390ea`, `POST /api/v1/evidence/validate` persists a row to `evidence_validation_results` (keyed by client-supplied text `event.id`) **without creating `public.evidence_events`**, whereas Member 1's `POST /api/evidence` generates a **new server UUID** (`gen_random_uuid()`), trims strings, and persists the event without referencing `evidence_validation_results`. Running Option 2 across two separate unlinked HTTP calls creates a classic **TOCTOU mismatch**:
    - Validation stores `"evt-1"` with one untrimmed/unnormalized payload (or `durationMinutes: 0`).
    - `POST /api/evidence` later persists a *different* UUID and potentially altered values (`title`, `description`, `durationMinutes`).
    - Proofs sign the `evidence_events` UUID row with no cryptographic binding proving that exact persisted state passed validation!
- **Recommended Pipeline Order (`ACCEPTED WITH CONDITIONS`):**
  - **Preferred Production Sequence: Single-Boundary `Validate-on-Ingest (Option 2 Consolidated)` OR Strict UUID-Bound `Option 1`:**
    - **Best overall integrity:** Run `validateEvidenceSubmission` (using reconciled strict rules) synchronously at ingestion inside `POST /api/evidence` (or an atomic orchestrating ingestion service) BEFORE persisting `public.evidence_events` and writing the linked `evidence_validation_results` row (`resolved_event_id uuid`, `payload_digest`) in the same flow — preventing unvalidated events from ever entering `evidence_events` without TOCTOU drift.
    - **If keeping separate endpoints (`Option 1: Create evidence -> validate -> generate proof`, already proposed in [docs/integration-readiness.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/integration-readiness.md)):** Persist normalized canonical `evidence_events` first so the server assigns `event.id` (`uuid`) and canonical fields, then `POST /api/v1/evidence/validate` loads or verifies the **exact stored `evidence_events.id` UUID + computed canonical `evidence_digest`** before marking `validated`, and `POST /api/proofs` verifies that an active `"validated"` record exists matching that exact `(event_id, payload_digest)` prior to Ed25519 signing.
  - Because Member 2's `f6b534bda` contract docs are unavailable, finalizing Option 1 vs consolidated Option 2 remains **`BLOCKED` on Member 2 (`f6b534bda`) + Member 3 alignment**.

---

## 7. File Integrity

- **`evidenceReference` is purely descriptive metadata (`VERIFIED` — `ACCEPTED` if treated strictly as metadata; `REVISION REQUIRED` if assumed to identify bytes):**
  - Live schema `public.evidence_events.evidence_reference` is free text (`1..2048` chars), and `47390ea:docs/evidence-validation.md` explicitly states metadata validation does not verify uploaded bytes. Never treat `evidenceReference` as a SHA-256 content hash, malware-free indicator, or storage ACL reference.
- **Server-side SHA-256 hashing of original file bytes (`REQUIRED BEFORE FILE UPLOADS` / `REVISION REQUIRED` for binary file support):**
  - Currently `47390ea` only checks client-declared JSON `file.fileName`, `file.contentType` (`application/pdf`, `image/jpeg`, `image/png`, `text/plain`), and `file.sizeBytes` (`<= 10 MiB`), which an attacker can spoof trivially. Server upload ingestion MUST stream/inspect actual file bytes, enforce magic-byte/size checks, and compute server-side `SHA-256` (`fileSha256Hex`).
- **Including file hashes in future signed payloads (`BLOCKED` pending `f6b534bda` & v2 schema decision):**
  - Layer 1 (`85c19c4`, `CRYPTO_SCHEMA_VERSION = 1`, `EVIDENCE_PAYLOAD_SCHEMA_VERSION = 1`) freezes `NormalizedEvidencePayloadV1` to 9 scalar/string fields with `.strict()` parsing. File hashes MUST NOT be stuffed informally into `evidenceReference` or added to v1 envelopes without breaking existing frozen Baseline (`85c19c4`) rules.
  - Binding file integrity into Ed25519 proofs requires an explicit **Schema v2 evolution** (`evidenceSchemaVersion = 2`, adding canonical sorted `fileAttachments: [{ fileId, objectKey, sha256Hex, contentType, sizeBytes }]` after team/security review), OR keeping v1 explicitly scoped to metadata-only event payloads until v2 ships.
- **Immutable file storage identity (`VERIFIED` Requirement — `ACCEPTED WITH CONDITIONS` pending Member 3 Storage DDL):**
  - As confirmed in `storage.buckets` (`0` buckets deployed) and Member 3's register (§4, §9.5), file storage objects MUST use unique `(bucket_id, object_key)` with non-reused UUID object keys (or storage object generation/version IDs) and forbid in-place overwrites so signed file hashes cannot drift after signing.

---

## 8. Idempotency

| Property | Member 1 Proof Creation (`7cc3fc3`) | Member 2 Validation (`47390ea`) | Compatibility & Classification |
| --- | --- | --- | --- |
| **Header & Format** | Required `Idempotency-Key` UUID (`[lib/proof/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/handlers.ts)`). | Required `Idempotency-Key` UUID (`47390ea:lib/validation/http.ts`). Wait: note Zod `z.uuid()` vs Member 2 regex `/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i` accepts RFC 4122/9562 variants; should share a single UUID helper. | `ACCEPTED WITH CONDITIONS` |
| **Conflict Detection vs Safe Retry Replay** | Scoped `(candidate_id, idempotency_key)` + canonical `requestDigest = SHA-256(JCS(...))`. Identical digest -> `200 OK` (`idempotentReplay: true`) returning original artifact; differing digest -> `409 CONFLICT`. Also enforces `evidence_proofs_active_digest_uidx`. | Scoped `(actor_id, idempotency_key)` in DB (`UNIQUE`), **but omits `request_digest`** and unconditionally maps any `409` from PostgREST to **`409 duplicate_submission`** (`DuplicateValidationSubmissionError`). | **`REVISION REQUIRED`** — breaks network-retry replay (cannot distinguish safe retry from conflicting payload!) |
| **Missing `Idempotency-Key` Interaction with Proof Flow** | Member 1 requires distinct proof `Idempotency-Key` for `POST /api/proofs`. | Member 2 consumes client's validation `Idempotency-Key`. | **`BLOCKED`** (`docs/member-2-persistence-handoff.md` at `f6b534bda` unavailable to check whether digest replay was added) |

**Required Resolution for Idempotency:** Member 2 must store `request_digest` (SHA-256 over JCS of the normalized submission) alongside `(actor_id, idempotency_key)` so identical retries replay the persisted `EvidenceValidationResult` (`200`/`201`/`422`), whereas differing payloads raise `409 CONFLICT`. (Note: Member 1's own `reuse_active_by_digest` path in `create_evidence_proof_atomic` also has a minor open improvement tracked in [docs/infrastructure-takeover-audit.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/infrastructure-takeover-audit.md) §6.3 when a distinct `idempotency_key` matches an active digest.)

---

## 9. Security and Ownership

1. **Candidate ownership mismatch between Validation and Evidence persistence (`47390ea`: `REVISION REQUIRED`):**
   - `47390ea:lib/validation/http.ts` enforces `submission.candidateId === userId` (`403 forbidden`) from Supabase `/auth/v1/user` and writes `actor_id: userId` into `evidence_validation_results`.
   - However, `47390ea` stores no `candidate_id` column separately (`actor_id` only), does not verify that `event.id` belongs to an existing `evidence_events` row owned by `userId`, and omits DB RLS + ownership columns on `public.evidence_events` (blocking both Member 1's `/api/evidence*` and Member 2 linkage until Member 3 applies Phase 2 migrations).
2. **Missing Role Handling (`REVISION REQUIRED` — Security Gap on BOTH Member 2 `47390ea` and Member 1 `7cc3fc3`):**
   - **Member 2 (`47390ea:lib/validation/supabase.ts`):** `SupabaseValidationAuthenticator.userIdForBearerToken` checks only `typeof body.id === "string"` — **it never inspects `app_metadata.role`!** Any authenticated `employer` or `reviewer` token can call `POST /api/v1/evidence/validate` passing their own `userId` as `candidateId` and create candidate validation records. It also omits UUID format validation (`z.uuid()`) on `body.id`.
   - **Member 1 ([lib/auth/authenticator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts) lines 13-19):** `resolveServerRole` defaults missing or unrecognized `app_metadata.role` claims to `"candidate"`. While `ProofOrchestrationService` strictly checks `found.candidateId === actor.userId` (preventing cross-candidate proof access/generation), silently promoting missing/unknown roles to `"candidate"` violates strict fail-closed RBAC; missing or unrecognized `app_metadata.role` should be rejected (`403 FORBIDDEN`) once test/prod account claims are provisioned.
3. **Proof authorization & cross-candidate access (`VERIFIED` in `/api/proofs*` / `BLOCKED` on `/api/evidence*` & Validation-to-Proof boundary):**
   - **Can a candidate generate or access another candidate's proof via `/api/proofs*` (`7cc3fc3`)?** **No (`VERIFIED`):**
     - `ProofOrchestrationService.createProof` requires `actor.role === "candidate"`, rejects `request.candidateId !== actor.userId` (`403`), and rejects missing ownership (`found.candidateId === null` or `!== actor.userId`, `403 FORBIDDEN`), backed by `create_evidence_proof_atomic` checking `e.candidate_id is not null and e.candidate_id = p_candidate_id`.
     - `ProofOrchestrationService.getProof`, `listProofs`, and `verifyStoredProof` restrict candidates to `proof.candidateId === actor.userId` and employers strictly to active, unexpired, unrevoked `evidence_disclosures` covering all `proof.evidenceIds`.
   - **Critical Remaining Boundaries (`BLOCKED` / `REVISION REQUIRED`):**
     - **`/api/evidence` & `/api/evidence/[id]`:** Unauthenticated + uses `SUPABASE_SERVICE_ROLE_KEY` on a live table with RLS disabled ([docs/evidence-api-security-remediation-plan.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/evidence-api-security-remediation-plan.md)). Currently allows any caller to create/read rows across candidates until Member 3 Phase 2 + Member 1 Evidence API remediation land.
     - **Validation-to-proof boundary:** Because `47390ea` lacks `app_metadata.role` enforcement, uses unverified client text `event.id`, and does not bind validation to persisted `evidence_events.id` + canonical payload hash, wiring a naive status lookup on `evidence_validation_results` into `createProof` before hardening Member 2 + Member 3 schemas would create an authorization and payload-integrity gap.
     - **Error/status contract divergence:** Member 1 uses uppercase `ProofApiErrorCode` / `EvidenceApiError` (`UNAUTHORIZED`, `FORBIDDEN`, `CONFLICT`, `AUTH_UNAVAILABLE`, `SERVICE_UNAVAILABLE`) wrapped in `{ error }`; Member 2 (`47390ea`) uses lowercase snake-case (`unauthorized`, `forbidden`, `duplicate_submission`, `persistence_failed`) and returns `422` without an `error` envelope. Clients must reconcile or document the distinction explicitly.

---

## 10. Final Decision Matrix

*(Separating Cryptographic decisions [Member 1], Validation decisions [Member 2], and Database decisions [Member 3])*

| Finding Area | Owner Stream | Classification | Source Evidence & Exact Incompatibility | Security / Integration Impact | Recommended Resolution | Impl. Req? |
| --- | --- | --- | --- | --- | --- | --- |
| **F1. Missing `f6b534bda` commit & 3 required handoff docs** | Member 2 (Validation) & Member 1 (Gate) | **`BLOCKED`** | `f6b534bda` missing from `.git` and `origin`; `origin/feature/evidence-validation` at `47390ea`; docs `member-2-contract-freeze.md`, `member-2-persistence-handoff.md`, `member-2-crypto-handoff.md` absent. | Cannot verify claims or sign off on uninspected contracts. | Push `feature/evidence-validation` (and the 3 docs) cleanly to `origin` before re-review. | Wait / Push |
| **F2. Evidence Identity (`event.id` UUID vs arbitrary text)** | Member 2 (Validation) / Member 1 (Crypto) | **`REVISION REQUIRED`** (on `47390ea`); Dual-ID `f6b534bda` **`BLOCKED`** | `47390ea:lib/validation/evidence.ts` accepts `"evt-1"` / `"unknown"`; Layer 1 `verify.ts`, `evidence_events.id`, `evidence_proofs`, `evidence_proof_items` require `uuid`. | Invalid UUIDs fail DB persistence and Layer 1 crypto verification (`INVALID_INPUT`). Text aliases could misattribute proofs. | Enforce `z.uuid()` for canonical `event.id` on `EvidenceEvent`; if keeping client tracking IDs, isolate as `submitted_event_id text` strictly outside signed crypto envelopes. | **Yes** |
| **F3. 9 Canonical Payload Rules (length, trim, timestamp, duration, strictness)** | Member 2 (Validation) / Member 1 (Crypto) | **`REVISION REQUIRED`** | Base 9 names match (`ACCEPTED`), **but** `47390ea` permits `durationMinutes = 0` & `>2147483647`, untrimmed/unbounded strings (`>200/4000/2048`), offset-less/microsecond `Date.parse`, and extra unknown keys rejected by `verify.ts` & `evidence_events` CHECKs. | Validated submissions fail DB insertion or Layer 1 canonicalization; pre-trim vs post-trim digest mismatch. | Adopt `reconciledEvidenceEventSchema` bounds (`lib/contracts/evidence-reconciliation.ts`) inside Member 2 validator (`duration >= 1`, `1..2147483647`, length limits, trimmed canonicalization parity, millisecond offset ISO). | **Yes** |
| **F4. `lib/validation/evidence.ts` Path & Test Runner Divergence** | Member 1 + Member 2 | **`REVISION REQUIRED`** | Both `7cc3fc3` and `47390ea` own `lib/validation/evidence.ts` with incompatible exports; `47390ea` uses `node:test` + `.ts` imports vs Vitest + extensionless `@/`. | Git merge conflict and broken TypeScript/test build on integration. | Split to `lib/validation/evidence-creation.ts` (M1) and `lib/validation/evidence-metadata.ts` (M2); unify test/tsconfig setup. | **Yes** |
| **F5. Validation Eligibility Gate for Proof Generation** | Member 1 (Crypto/Orchestration) + Member 2 | **`ACCEPTED WITH CONDITIONS`** (rule); `f6b534bda` **`BLOCKED`** | `createProof` (`lib/proof/orchestrator.ts`) only checks ownership today, not `evidence_validation_results`. | Unvalidated events can be signed today; conversely, trusting a loose validation row invites TOCTOU bypass. | Gate `createProof` on persisted `status === "validated" && valid === true && issues.length === 0` linked by `event_id uuid` + canonical payload digest; keep `issuerTrust` `"not_assessed"`. | **Yes** |
| **F6. Pipeline Execution Order** | Member 1 + Member 2 + Member 3 | **`REVISION REQUIRED`** (unlinked Option 2 in `47390ea`) / **`BLOCKED`** | `47390ea` writes validation without `evidence_events`, leaving client `id` disconnected from server-assigned UUID `evidence_events.id`. | TOCTOU substitution risk between validation and persistence. | Either validate synchronously inside `POST /api/evidence` before DB write (single atomic flow) OR adopt `Option 1` (`Create evidence -> validate canonical event UUID -> generate proof`). | **Yes** |
| **F7. File Integrity & Signed Hash Scope** | Member 1 (Crypto) + Member 2 (Upload) + Member 3 (Storage) | **`REVISION REQUIRED`** (for binary file support) / **`ACCEPTED`** (`evidenceReference` is metadata-only) | `evidenceReference` is plain text; `47390ea` checks client JSON metadata only; `storage.buckets` is empty; Layer 1 v1 schema freezes 9 fields. | Spoofable metadata; file bytes cannot be integrity-verified or bound into Ed25519 v1 proofs. | Require server byte SHA-256 + magic-byte checks + immutable `(bucket, object_key)` in storage; keep v1 metadata-only or design explicit `evidenceSchemaVersion = 2` for file hashes. | **Yes** (before uploads) |
| **F8. Idempotency Retry & Digest Conflict Handling** | Member 2 (Validation) / Member 3 (DB) | **`REVISION REQUIRED`** | `47390ea` stores `UNIQUE (actor_id, idempotency_key)` without `request_digest`, returning `409` even on identical safe network retries; Member 1 checks `(candidate_id, idempotency_key)` + `requestDigest`. | Safe network retries after DB commit fail with `409`; payload tampering on retry not distinguished cleanly. | Persist `request_digest` (SHA-256 over JCS) in `evidence_validation_results`; return prior result on matching digest, `409` on digest mismatch. | **Yes** |
| **F9. Role & Auth Hardening (`app_metadata.role`)** | Member 2 (Validation) + Member 1 (Auth) | **`REVISION REQUIRED`** | `47390ea` `SupabaseValidationAuthenticator` ignores `app_metadata.role` and omits `z.uuid()` on `user.id`; Member 1 `authenticator.ts` defaults missing/unknown `app_metadata.role` to `"candidate"`. | Non-candidate tokens (employer/reviewer) can submit candidate validations in `47390ea`; unconfigured roles aren't fail-closed rejected. | Both authenticators verify `z.uuid()` + require explicit `app_metadata.role === "candidate"` (reject missing/unknown role with `403`). | **Yes** |
| **F10. Database Persistence Alignment (`evidence_validation_results` & `evidence_events` Ownership/RLS)** | Member 3 (Database) + Member 2 | **`BLOCKED`** (on Member 3 migrations + M2 schema alignment) | Live Supabase lacks `evidence_validation_results`, `candidate_id`/`actor_id`, RLS, and proof/audit tables; `47390ea` uses `event_id text` & `failure_reasons`, while Member 3 register recommends `submitted_event_id text`, nullable `event_id uuid` FK, `issues`. | Validation persistence and proof creation fail in live Supabase; `/api/evidence*` remains open without DB ownership/RLS. | Align `evidence_validation_results` column names & FKs cleanly between Member 2 repo & Member 3 SQL migration; ship Member 3 Phase 2 security migrations first. | **Yes** |

---

## 11. Required Corrective Actions

### Member 2 (Validation Owner)
1. **Push `f6b534bda` / unpushed docs (`BLOCKING`):** Push `feature/evidence-validation` including `docs/member-2-contract-freeze.md`, `docs/member-2-persistence-handoff.md`, and `docs/member-2-crypto-handoff.md` so Member 1 can verify the actual revision.
2. **Enforce Member 1 / DB canonical bounds:** Reject non-UUID `event.id` (`z.uuid()`), enforce `durationMinutes` integer `1..2147483647`, require `MILLISECOND_OR_COARSER_OFFSET_ISO` timestamps normalized to UTC ISO, enforce trimmed length limits (`title` `1..200`, `description` `1..4000`, `evidenceReference` `1..2048`), enforce `.strict()` extra-property checks, and update `docs/evidence-validation.md` request examples to include `candidateId`.
3. **Add `request_digest` replay support:** Compute `SHA-256(JCS(normalizedSubmission))`, store it on `evidence_validation_results`, replay the stored `EvidenceValidationResult` on identical retries, and reserve `409` for digest mismatches.
4. **Enforce RBAC (`app_metadata.role`) & UUID auth ID checks:** Inspect server `app_metadata.role === "candidate"` (reject employers/reviewers/missing roles with `403`) in `SupabaseValidationAuthenticator`.
5. **Resolve module & test runner collision:** Rename `lib/validation/evidence.ts` to `lib/validation/evidence-metadata.ts` (coordinated with Member 1) and align Vitest / extensionless TypeScript imports when integrating.

### Member 3 (Database & Infrastructure Owner)
1. **Ship P0 `public.evidence_events` security & ownership migration:** Revoke `anon`/`authenticated` `ALL` grants, lock down `public` `pg_default_acl`, add `candidate_id`, `actor_id`, `inserted_at`, composite index, and enable strict RLS.
2. **Reconcile & migrate `evidence_validation_results`:** Include `submitted_event_id text`, nullable resolved `event_id uuid REFERENCES public.evidence_events(id)`, `candidate_id uuid REFERENCES auth.users(id)`, `payload_digest text`, `request_digest text`, aligned `failure_reasons`/`issues` columns (matching updated Member 2 repo), `UNIQUE (actor_id, idempotency_key)`, `REVOKE ALL FROM anon, authenticated`, and owner-only `SELECT` RLS.
3. **Ship Storage & file registry schema (only when binary file uploads enter scope):** Create private `evidence-files` bucket (`10 MiB` max, strict MIME allowlist), `evidence_files` (`(bucket_id, object_key)` unique, `sha256_hex`, `event_id` FK), and RLS.

### Member 1 (Integration Lead & Crypto Owner)
1. **Keep frozen Layer 1 baseline untouched (`85c19c4`):** Reject any change attempting to put arbitrary client text IDs or unversioned fields into `NormalizedEvidencePayloadV1` v1.
2. **Fail closed on missing `app_metadata.role`:** Update `resolveServerRole` in [lib/auth/authenticator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts) (in an approved remediation step) rather than defaulting missing/unknown roles to `"candidate"`.
3. **Coordinate validation-eligibility & Evidence API hardening (post-re-review):** After verifying `f6b534bda` docs and Member 3's DB migrations, update `ProofOrchestrationService.createProof` (if `validated` gating is approved), apply [docs/evidence-api-security-remediation-plan.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/evidence-api-security-remediation-plan.md) on `/api/evidence*`, and switch `lib/proof/runtime.ts` to `SupabaseAtomicProofRepository`.
4. **If file hashes must be signed:** Specify and review `CRYPTO_SCHEMA_VERSION` / `EVIDENCE_PAYLOAD_SCHEMA_VERSION = 2` separately rather than overloading `evidenceReference`.

---

## 12. Outstanding Questions for Member 2 and Member 3

### Questions for Member 2
1. Commit `f6b534bda7bc4684d66f931f766b46ea2bbd6159` and the three handoff docs (`docs/member-2-contract-freeze.md`, `docs/member-2-persistence-handoff.md`, `docs/member-2-crypto-handoff.md`) are not on `origin/feature/evidence-validation` (`47390ea`). Can you push that commit/branch cleanly so Member 1 can verify the updated specs?
2. Which dual-ID behavior is proposed in `f6b534bda` — strictly retaining `submitted_event_id text` for trace audit alongside canonical `evidence_events.id` UUID, or expecting Member 1 proofs to accept non-UUID IDs (which Layer 1 `85c19c4` explicitly forbids)?
3. Are you willing to align `validateEvidenceSubmission` with `reconciledEvidenceEventSchema` (`durationMinutes >= 1`, UUID `id`, length bounds `200/4000/2048`, millisecond-precision offset ISO timestamp normalized & trimmed cleanly), or do you have a use case requiring `durationMinutes = 0`?
4. Do you intend validation to execute synchronously inside `POST /api/evidence` (before event persistence) or as a follow-up step (`Create evidence -> validate canonical UUID -> generate proof`)?
5. Has multipart file upload been implemented in `f6b534bda`? If so, what are the exact multipart field names, whether a file is optional/required, and how is `SHA-256` over raw uploaded bytes computed and returned?

### Questions for Member 3
1. In `evidence_validation_results`, do you want Member 2's repository updated to write `issues` + nullable resolved `event_id uuid` + `submitted_event_id text` + `payload_digest` + `request_digest`, or preserve `failure_reasons` column naming for backward compatibility?
2. Should `evidence_events` insertion and initial `"validated"` persistence share a single PostgreSQL transaction/RPC, or remain separate tables written within a coordinated server route (using `service_role` strictly after Bearer auth + `app_metadata.role` verification)?
3. When binary file uploads are enabled, will `evidence_proof_items` / future `evidence_files` require an immutable file registry row before Ed25519 signing, and what retention window applies to failed validation (`needs_review`) rows referencing deleted/unpersisted submissions?

---

**STOP:** Review complete in read-only mode. Awaiting Member 2's push of `f6b534bda` (and the 3 missing docs) plus Integration Lead assignment before any implementation changes begin.
