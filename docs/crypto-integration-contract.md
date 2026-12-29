# Cryptographic Integration & Cross-Branch Reconciliation Contract

## 1. Preserved Layer 1 Cryptographic Baseline

The Layer 1 baseline (`85c19c4bfd3eae0b2a8e3e49763dde4e18485637`) is integrated unmodified in `feature/crypto-integration`:

- `types/crypto.ts`
- `lib/crypto/canonicalize.ts` (RFC 8785 JCS)
- `lib/crypto/hash.ts` (SHA-256 digests and constant-time digest comparison)
- `lib/crypto/key-resolver.ts` (`KeyResolver` / `KeyRecord` port)
- `lib/crypto/verify.ts` (`normalizeEvidenceEventV1`, `buildSignedEvidenceMessageV1`, `verifyEvidenceProof`)
- `tests/crypto-verify.test.ts`

## 2. Implemented Layer 2 Signing, Orchestration, and API Surface

### Protected Private-Key Boundary & Key Registry
- `lib/crypto/server-guard.ts`: prevents client/browser execution of server signing boundaries.
- `lib/crypto/key-registry.ts`: validates SPKI Ed25519 public keys, rejects any private-key material in public configurations, enforces signing eligibility (`active` state inside `[notBefore, notAfter]`), and provides `StaticKeyResolver`, `createPublicKeyResolverFromEnv`, `createRotatedKeyRecord`, and `createRevokedKeyRecord`.
- `lib/supabase/crypto-adapters.ts` & `lib/proof/runtime.ts`: enforce **database-authoritative key lifecycle resolution** via `AuthoritativeKeyResolver` + `buildRuntimeKeyResolver` (`SupabaseKeyResolver` is primary; stale `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON` entries never override DB `active`/`revoked`/`rotated`/`expired` or missing/unknown status, and DB errors always fail closed). `SupabaseAtomicProofRepository` targets the proposed `create_evidence_proof_atomic` PostgreSQL RPC for single-transaction `evidence_proofs` + `evidence_proof_items` persistence.
- `lib/crypto/signing-boundary.ts`: defines the `SigningKeyBoundary` trust boundary port and `createIsolatedEd25519SigningBoundary` (encapsulating PKCS#8 private key inside server-only closure, enforcing public-key SPKI match and post-sign verification). `createEnvSigningBoundary` reads `WORKFLOW_ATLAS_SIGNING_KEY_ID` and `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`, failing closed (`503 SIGNING_UNAVAILABLE`) when unconfigured.

### Proof Generation, Verification, and Audit Endpoints
All endpoints authenticate via `SupabaseBearerAuthenticator` (`Authorization: Bearer <token>` against Supabase Auth `/auth/v1/user`, trusting roles strictly from server-controlled `app_metadata.role`) and fail closed with `503` when Supabase or signing credentials are absent.

| Method & Path | Caller | Behavior |
| --- | --- | --- |
| `POST /api/proofs` | Authenticated candidate (`Idempotency-Key` UUID required) | Verifies ownership of every `evidenceId` (rejects `candidateId === null` legacy rows fail-closed), canonicalizes via RFC 8785 JCS, computes SHA-256 digest, signs PureEdDSA via `SigningKeyBoundary`, self-verifies via Layer 1 `verifyEvidenceProof`, persists `ProofArtifact`, and records audit event. Returns `201` on create, `200` on idempotent replay, `409` on payload conflict. |
| `GET /api/proofs` | Candidate (own proofs) or Employer (`?disclosureId=<uuid>`) | Candidate sees own proofs; Employer sees **only** proofs whose entire `evidenceIds` list is covered by an active, non-revoked, non-expired `DisclosureGrant`. |
| `GET /api/proofs/{id}` | Owner Candidate or Authorized Employer (`?disclosureId=<uuid>`) | Returns `ProofArtifact` if authorized, `403` otherwise, `404` if absent. |
| `POST /api/proofs/{id}/verify` | Owner Candidate or Authorized Employer (`{ disclosureId }`) | Verifies stored proof using Layer 1 `verifyEvidenceProof` in `"historical_audit"` context with server `db_verified_at` (`proof.verifiedAt`) anchor, records `PROOF_VERIFIED` / `PROOF_VERIFICATION_FAILED` audit event, and returns `ProofVerificationReport`. |
| `POST /api/proofs/verify` | Authenticated verifier | Independently verifies a portable proof envelope + events against `KeyResolver` (optionally scoped by `disclosureId` for employers) and records an audit event. |
| `GET /api/crypto/keys/{keyId}` | Verifiers | Returns SPKI public key and lifecycle metadata (`active`, `rotated`, `expired`, `revoked`) without private key material. |

## 3. Trust Boundary Guarantee (Cryptographic Validity vs Issuer Trust)

`ProofVerificationReport` (and `viewSummary` compatible with Member 4's `VerificationViewModel`) strictly separates:

- **`cryptographicValidity`**: `"verified" | "invalid" | "unknown_or_untrusted" | "not_assessed" | "verification_error"`
- **`issuerTrust`**: always `status: "not_assessed"`, `signerIdentity: "not_assessed"`, `signerAuthorization: "not_assessed"`, `timestampAuthenticity: "not_assessed"`, `evidenceProvenance: "not_assessed"`
- **`trustBoundary`**: `{ establishesRealWorldIdentity: false, establishesFactualTruth: false, summary: ... }`

Frontend clients (Member 4) must display `viewSummary.overallStatus`, `viewSummary.integrityStatus`, `viewSummary.signatureStatus`, `viewSummary.keyTrustStatus`, and `trustBoundary.summary`, and never present a valid signature as proof of real-world issuer identity or factual truth.

## 4. Cross-Branch Reconciliation & External Blockers

| Dependency | Branch / Owner | Current State & Required Action |
| --- | --- | --- |
| Candidate auth & `evidence_events` ownership + RLS | Member 3 (`origin/feature/database-schema`) | Live Supabase `evidence_events` has no `candidate_id`/`actor_id` and **RLS is disabled**. Apply Member 3's reviewed ownership/RLS migration plus [docs/crypto-persistence-schema-proposal.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/crypto-persistence-schema-proposal.md), [docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql), and [docs/evidence-api-security-remediation-plan.md](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/evidence-api-security-remediation-plan.md) before live integration. |
| Validation service reconciliation | Member 2 (`origin/feature/evidence-validation`) | Uses `node:test`, allows `durationMinutes >= 0` and non-UUID IDs, and defines `lib/validation/evidence.ts` (path conflict). Use `lib/contracts/evidence-reconciliation.ts` as the strict common intersection when merging branches. |
| Frontend screens & clients | Member 4 (`origin/integration/frontend-reconciliation`) | Branched from `6cf3a0a`; uses `node --test` and read-only synthetic/demo clients (`NEXT_PUBLIC_EVIDENCE_API_READS=false`). Connect `/api/proofs*` endpoints using `ProofVerificationReport.viewSummary` after branch merge approval. |
| Runtime environment credentials | Infrastructure / Ops | `.env.local` currently contains `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, but lacks `SUPABASE_ANON_KEY`, `WORKFLOW_ATLAS_SIGNING_KEY_ID`, `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`, and `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON` (or external KMS boundary). |
