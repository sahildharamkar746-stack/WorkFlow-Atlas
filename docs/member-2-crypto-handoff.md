# Member 2 -> Member 1 Crypto Handoff

**Author:** Member 2 (Evidence Validation Engineer)  
**Target Reviewer:** Member 1 (Integration & Cryptography Lead)  
**Branch Context:** `feature/evidence-validation` (inspected against `feature/crypto-integration@7cc3fc3`)  
**Authority Boundary:** Member 1 owns the final cryptographic, canonicalization, hashing, signing, and `ProofRecord` / `ProofArtifact` contracts. Member 2 defines **no** canonicalization format, implements **no** hashing or signing, and modifies **no** Member 1 crypto files (`lib/crypto/**`, `lib/proof/**`, `types/crypto.ts`, `types/proof.ts`).

---

## 1. Validated Evidence Fields Eligible for Canonical Payload

Consistent with Member 1's `NormalizedEvidencePayloadV1` ([types/crypto.ts](https://github.com/sahildharamkar746-stack/WorkFlow-Atlas/blob/7cc3fc37a9baebb6356e52276bef56d57475c3d5/types/crypto.ts) on `feature/crypto-integration`) and shared [types/evidence.ts](../types/evidence.ts), only the nine domain fields of `EvidenceEvent` are candidates to enter the canonical evidence payload:

1. `id` (`string` -> requires Member 1/3 UUID alignment)
2. `persona` (`"genuine" | "padded" | "scripted"`)
3. `eventType` (`"task_completed" | "workflow_built" | "bug_resolved" | "artifact_produced"`)
4. `title` (`string`)
5. `description` (`string`)
6. `timestamp` (`string`)
7. `durationMinutes` (`number`)
8. `source` (`"synthetic" | "rings"`)
9. `evidenceReference` (`string`)

### Prerequisites Before Member 2 Validated Events Can Enter Member 1 Signing (`BLOCKED`)

Before Member 2 outputs can pass directly into Member 1's `normalizeEvidenceEventV1` / `buildSignedEvidenceMessageV1` / `reconciledEvidenceEventSchema`:
- `event.id` must be a valid UUID (Member 2 currently permits opaque non-UUID strings like `"evt-1"`).
- `event.timestamp` must be valid ISO-8601 with explicit offset and at most millisecond precision (Member 2 currently uses permissive `Date.parse`).
- `event.durationMinutes` must be an integer in `1..2147483647` (Member 2 currently accepts `0` and values `> 2147483647` / `> Number.MAX_SAFE_INTEGER`).
- `title` (`1..200`), `description` (`1..4000`), and `evidenceReference` (`1..2048`) must match bounds, trimming parity (`createEvidenceSchema` trims; Member 2 does not), and valid UTF-16 (no unpaired surrogates).

---

## 2. Fields Excluded from Canonical Evidence Payload

The following inputs and validation artifacts must be **excluded** from the canonical `EvidenceEvent` payload object:

- **Submission envelope fields:** `EvidenceSubmission.schemaVersion` (API submission wrapper version — distinct from Member 1's `evidenceSchemaVersion` / `cryptoSchemaVersion`), `EvidenceSubmission.candidateId`, and `EvidenceSubmission.file` (`EvidenceFileMetadata`: `fileName`, `contentType`, `sizeBytes`).
- **Validation result metadata:** `EvidenceValidationResult.id` (validation attempt UUID), `actorId`, `validatorVersion`, `status` (`"validated" | "needs_review"`), `valid`, `issues`, and `createdAt`.
- **Transport & persistence metadata:** HTTP `Idempotency-Key`, Bearer JWT claims (`app_metadata`, `user_metadata`), and DB operational timestamps (`evidence_events.inserted_at`).

*(Note: Member 1's `SigningEnvelopeV1` and `requestDigest` separately bind `keyId`, `evidenceIds`, and server-verified `candidateId` at the proof envelope layer under Member 1's schema.)*

---

## 3. Original File Bytes and File Hashes

- **Current state (`CURRENT IMPLEMENTATION`):**
  - `POST /api/v1/evidence/validate` parses optional multipart `file` uploads (`UploadedEvidenceFile`, `<= 10 MiB`) in bounded memory solely to verify filename, extension/MIME parity, and magic-byte/basic structure.
  - Original bytes are **discarded at the end of the HTTP request**, **never persisted**, and **never hashed** by Member 2.
  - `EvidenceEvent.evidenceReference` is currently an unverified client-supplied string (`1..2048`); signing `evidenceReference` authenticates that string only, **not** any unstored file bytes.
- **Crypto handoff rule (`BLOCKED` on Member 1 & Member 3 Storage scope):**
  - Raw binary upload bytes (`<= 10 MiB`) must **never** be placed directly inside the `1 MiB` (`MAX_PROOF_PAYLOAD_UTF8_BYTES`) canonical JSON evidence bundle.
  - If proofs must later attest to uploaded file integrity, Member 3/Storage must first persist immutable objects (e.g. `evidence_files`), and **Member 1** owns deciding whether a durable file SHA-256 digest or storage object URI/ID is incorporated into a future versioned schema (`evidenceSchemaVersion > 1`). Member 2 will not compute or verify cryptographic hashes independently.

---

## 4. Evidence ID-to-Proof Mapping

- **`EvidenceEvent.id` (`uuid`) is the single authoritative join key:**
  - `public.evidence_events.id` (`uuid`) ->
  - `ProofArtifact.evidenceIds[]` (`uuid[]`, ordered `1..1000`) & `public.evidence_proof_items(proof_id, evidence_id, position)` ->
  - `ProofRecord.evidenceIds[]` (projected by Member 1's `toLegacyProofRecord()`).
- **Explicit non-mappings:**
  - `EvidenceValidationResult.id` (validation attempt UUID) must **never** populate `ProofRecord.evidenceIds` or `ProofArtifact.evidenceIds`.
  - `EvidenceEvent.evidenceReference` must **never** replace `EvidenceEvent.id` in `evidenceIds`.
- **Cross-branch gap (`BLOCKED`):** Until Member 2 & Member 3 adopt a nullable `resolved_evidence_id uuid` FK (or restrict validation to existing `public.evidence_events` UUIDs), a pre-creation `EvidenceValidationResult` with text `eventId` cannot be mapped 1:1 to a `ProofRecord` without an intermediate `POST /api/evidence` creation step.

---

## 5. Validation Status Required Before Proof Generation

- **Recommended pre-proof rule (`PROPOSED` — awaiting Member 1 & Team confirmation):**
  - If validation gating is enabled in the pipeline, `ProofOrchestrationService.createProof()` should require each referenced `evidenceId` to have an active/latest validation status of **`"validated"`** (`valid === true`, `issues.length === 0`) for the same owning `candidateId`.
  - Any submission with `status === "needs_review"` (`valid === false`) must **not** satisfy a pre-proof validation gate.
- **Alternative pipeline option (`BLOCKED` decision):**
  - If `POST /api/evidence` (using `reconciledEvidenceEventSchema`) remains the canonical ingestion path and `POST /api/v1/evidence/validate` operates solely as a pre-submission / file-syntax check, proof creation continues validating against persisted `public.evidence_events` (where Member 3 enforces `candidate_id IS NOT NULL`) without requiring a separate `evidence_validation_results` lookup.
- **Semantic boundary:** `EvidenceValidationResult.status === "validated"` attests solely to schema metadata and basic file-signature syntax checks. It **must never** be presented or interpreted as `CryptoVerificationResult.verified === true`, `issuerTrust`, or factual truth.

---

## 6. Information the Validation API Must Expose to Crypto Orchestration

If crypto orchestration queries or receives validation output before proof generation, the validation boundary exposes:

| Field | Type | Purpose for Crypto Orchestration |
| --- | --- | --- |
| `id` | `string` (UUID, once persisted) | Traceability / audit linkage (`validationId`) |
| `actorId` | `string` (UUID, once persisted) | Verifying the validator principal matches `candidateId` (fail closed if mismatched) |
| `eventId` *(and `resolvedEvidenceId` once linked)* | `string` (UUID target) | Correlating validation status with `public.evidence_events.id` |
| `evidenceReference` | `string \| undefined` | Reference metadata consistency check (not a file hash) |
| `schemaVersion` | `number` | Confirming submitted event schema compatibility (`1`) |
| `validatorVersion` | `string` | Auditing which metadata rule version evaluated the event |
| `status` | `"validated" \| "needs_review"` | Validation gate decision (`"validated"` required if gated) |
| `valid` | `boolean` | Strict boolean equivalent of `status === "validated"` |
| `issues` | `ValidationIssue[]` | Actionable structured failure details if proof orchestration rejects unvalidated evidence |
| `createdAt` | `string` (ISO-8601 DB timestamp) | Ordering latest validation attempt if revalidated |

Member 2 exposes **no** `confidence` score (absent from `EvidenceValidationResult`), **no** private key material, and **no** cryptographic digest/signature values.

---

## 7. Information That Must Remain Outside the Signed Payload

The following must **never** be signed inside `SigningEnvelopeV1` or `evidencePayloadBytes`:

1. **Validation artifacts & diagnostics:** `EvidenceValidationResult.id`, `status`, `valid`, `issues`, `validatorVersion`, validation `createdAt` (these can change across validator versions or revalidation without altering the underlying historical event).
2. **Ephemeral file upload state:** Raw `UploadedEvidenceFile.bytes`, multipart boundary metadata, and unpersisted `submission.file` fields (unless Member 1 explicitly versions a durable content-addressed file contract).
3. **Authentication & authorization secrets/claims:** `Authorization` Bearer JWTs, `app_metadata`, `user_metadata`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, PKCS#8 private signing keys, and `Idempotency-Key` headers.
4. **Mutable downstream governance state:** `evidence_disclosures` grants/revocations, Sentinel `riskFlags` / `requiresHumanReview`, human reviewer decisions, and `proof_audit_events`.
5. **Untrusted client assertions:** Client-supplied `claimedSignedAt` timestamps and unverified client `submission.candidateId` (proof ownership comes from server-verified `public.evidence_events.candidate_id`).

---

## 8. Unresolved Cryptographic Integration Dependencies (Owned by Member 1)

1. **Pipeline sequence & gating:** Decide whether `POST /api/v1/evidence/validate` precedes `POST /api/evidence` or runs after event creation, and whether `POST /api/proofs` requires a persisted `status = 'validated'` check.
2. **Strict `EvidenceEvent` field alignment:** Confirm adoption of `lib/contracts/evidence-reconciliation.ts` bounds (`uuid` `id`, `durationMinutes` `1..2147483647`, ISO-8601 offset `<= ms` + UTC normalization vs offset preservation, `200`/`4000`/`2048` trimmed limits).
3. **Module & runner merge strategy:** Coordinate renaming Member 2's `lib/validation/evidence.ts` -> `lib/validation/evidence-metadata.ts` (and Member 1's -> `lib/validation/evidence-creation.ts`), plus porting Member 2 tests from `node:test` (`.ts` imports) to `vitest` (`@/` imports) when integrating branches.
4. **Future file hash attestation:** Decide (with Member 3) whether a future `evidenceSchemaVersion > 1` incorporates a durable file SHA-256 digest from Storage into canonical signing payloads, or whether file attestation remains outside `EvidenceEvent` v1.
5. **Fail-closed auth role default:** Align Member 1's `SupabaseBearerAuthenticator` (currently defaults absent `app_metadata.role` to `"candidate"`) with Member 2's fail-closed `"unassigned"` default (`403`).
