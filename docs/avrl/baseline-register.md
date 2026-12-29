# AVRL — Baseline Register

**Active Cycle:** `Cycle 001`  
**Snapshot Timestamp:** `2026-12-29T16:53Z` (`2026-12-29 22:23 +05:30`)  
**Authority:** Member 1 (Technical Lead, Chief Architect, Security Acceptance Authority & Coordinator)

---

## 1. Repository & Branch Snapshot (Cycle 001)

| Worktree / Ref | Exact Commit SHA | Working Tree / State | Scope & Notes |
| --- | --- | --- | --- |
| Local `feature/crypto-integration` (`origin/feature/crypto-integration`) | `198dfeceb769115c725c5605a363a062dd82270d` (`decision`) | Clean before Cycle 001 (`git status` clean) | Holds Layer 2 signing boundary, proof APIs, adapters, `20261227181308_create_evidence_events.sql`, proposal `20261229000000_atomic_proof_persistence.sql`, audits, provisional decisions (`AD-01`–`AD-07`), and live acceptance report. |
| Frozen Layer 1 Worktree (`WorkFlow-Atlas-crypto`) | `85c19c4bfd3eae0b2a8e3e49763dde4e18485637` (detached `HEAD`) | Clean (`0` diff against `198dfec` across 6 Layer 1 files) | **FROZEN BASELINE:** `types/crypto.ts`, `lib/crypto/canonicalize.ts`, `lib/crypto/hash.ts`, `lib/crypto/key-resolver.ts`, `lib/crypto/verify.ts`, `tests/crypto-verify.test.ts`. |
| `origin/feature/database-schema` | `c1da04b608e381390ebeb45901d7ff80ae38958c` (`reconciliation`) | Remote ahead of `5699131` | Adds `docs/member-3-infrastructure-reconciliation.md` and `docs/member-3-resumption-handoff.md`. **Contains 0 SQL migrations** in `supabase/migrations/`. Missing `docs/member-3-live-infrastructure-verification.md`. |
| Local `takeover/database-schema` | `569913126c0ca957b43ce39ab7508b0cc63effa3` | Clean | Preserved Member 3 initial docs baseline (`docs/database-schema-review.md`, `docs/infrastructure-verification-plan.md`). |
| `origin/feature/evidence-validation` | `11fd7b9453c693a78dc7538b0a5aef3b1e3b7c24` (`read me changes`) | Unmerged remote ref | Member 2 validation service, `node:test` suites, draft `docs/evidence_validation_results.migration.sql`, G1 freeze docs. **Audit verdict: REJECTED — CHANGES REQUIRED.** |
| `origin/integration/frontend-reconciliation` (PR `#1` open -> `feature/frontend-dashboard` `6621dee`) | `ccd1fc6e2d007e8111c6c31bc232e4f4a2c26a5c` | Open PR `#1` (`VINI13-GIT`) | Member 4 Next.js dashboard/passport/disclosure/employer/reviewer pages behind `NEXT_PUBLIC_EVIDENCE_API_READS=false`; unmerged. |
| `main` / `origin/main` | `6cf3a0acc28c0fe8f946f3ca3361e9dba5538098` | Clean baseline ancestor | Initial project scaffold + `types/evidence.ts` only. |

---

## 2. Live Infrastructure Baseline (Supabase `avpyrhawufdxgzbnqfhd`)

- **Project:** `avpyrhawufdxgzbnqfhd` (`WorkFlow-Atlas`), `eu-west-1`, `ACTIVE_HEALTHY`, PostgreSQL `17.12.0.012`.
- **Other org projects:** `hcvtppkntpjrmqoqqdnd`, `ymrnwmymsitidkvyrqsd`, `dnqrgefvqkrznwyxkvmw`, `yjxxcgewgclhyldwskhl` (all `INACTIVE`; no separate staging DB provisioned for WorkFlow-Atlas).
- **Live acceptance baseline:** **`REJECTED`** ([`docs/member-1-live-infrastructure-acceptance.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-live-infrastructure-acceptance.md) — `1 VERIFIED`, `6 FAILED`, `3 NOT VERIFIED`).

---

## 3. Frozen Baselines & Previously Accepted Work

1. **Frozen Layer 1 Cryptographic Core (`85c19c4`):** `types/crypto.ts`, `lib/crypto/canonicalize.ts`, `lib/crypto/hash.ts`, `lib/crypto/key-resolver.ts`, `lib/crypto/verify.ts`, `tests/crypto-verify.test.ts` — verified unmodified (`0` diff) and passing `26` tests in `tests/crypto-verify.test.ts`.
2. **Accepted Evidence Domain Contract (`6cf3a0a`):** `types/evidence.ts` (shared `EvidenceEvent`, Sentinel `ValidationResult`, `SentinelResult`, legacy `ProofRecord`) — unmodified.
3. **Accepted Layer 2 Controls (`feature/crypto-integration@198dfec`):**
   - `AuthoritativeKeyResolver` DB-first key lifecycle enforcement (`lib/proof/runtime.ts:43-69`, `lib/supabase/crypto-adapters.ts:144-199`).
   - `listForSharedEvidence` explicit `.not("evidence_ids", "eq", "{}")` filter (`lib/supabase/crypto-adapters.ts:392-393,404-405`).
   - `createIsolatedEd25519SigningBoundary` closure isolation & `assertServerOnlyExecution` (`0` secrets in `.next/static`, `0` `console.*` calls).
   - Strict `reconciledEvidenceEventSchema` (`lib/contracts/evidence-reconciliation.ts`).
4. **Provisionally Approved Architecture Decisions (`AD-01`–`AD-07`):** Recorded in [`docs/provisional-architecture-decisions.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/provisional-architecture-decisions.md); open technical details remain to be locked before implementation.

---

## 4. Currently Authorized Tasks & Active Holds

| Party | Current Authorization Status | Active Constraints |
| --- | --- | --- |
| **Member 1 (Coordinator / Auditor)** | Authorized for read-only inspection, static/unit/build verification, architecture locks, and AVRL reporting | No unilateral source/SQL/frozen-contract edits without authorization; no commits/pushes/merges. |
| **Member 2 (Validation / Backend)** | **`PAUSED`** | Zero edits or commits until `AD-01`–`AD-07` locks finalize, Member 3 Phase 1 migrations apply, and Member 1 issues explicit corrective assignment per [`docs/member-2-corrective-implementation-specification.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-2-corrective-implementation-specification.md). |
| **Member 3 (Database / Infra)** | **`READ-ONLY`** | No SQL migration authoring or DB execution authorized; permitted only read-only dashboard backup/PITR/recovery-owner check (`LV-10`). |
| **Member 4 (Frontend)** | **`HOLD`** | Keep `NEXT_PUBLIC_EVIDENCE_API_READS=false`; PR `#1` (`ccd1fc6`) unmerged until backend/DB/security gates clear. |
