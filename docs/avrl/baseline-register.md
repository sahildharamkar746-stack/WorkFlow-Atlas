# AVRL — Baseline Register

**Active Cycle:** `Cycle 002`  
**Snapshot Timestamp:** `2026-12-29T16:59:11Z` (`2026-12-29 22:29:11 +05:30`)  
**Authority:** Member 1 (Technical Lead, Chief Architect, Security Acceptance Authority & Coordinator)

---

## 1. Repository & Branch Snapshot (Cycle 002)

| Worktree / Ref | Exact Commit SHA | Working Tree / State | Scope & Notes |
| --- | --- | --- | --- |
| Local `feature/crypto-integration` (`origin/feature/crypto-integration`) | `04dc5a61b8cbc99e9eb04d20c840d5a529dc43bd` (`readme`) | Modified strictly inside `docs/` for Cycle 002 reports (`0` tracked code/SQL edits) | Advances `198dfeceb769115c725c5605a363a062dd82270d` with Cycle 001 `docs/avrl/*.md` commit (`272` insertions). Holds frozen-compatible Layer 2 code, `20261227181308`, audits, finalized `AD-01`–`AD-07`, and AVRL registers. |
| Frozen Layer 1 Worktree (`WorkFlow-Atlas-crypto`) | `85c19c4bfd3eae0b2a8e3e49763dde4e18485637` (detached `HEAD`) | Clean (`0` diff against `04dc5a6` across 6 Layer 1 files) | **FROZEN BASELINE:** `types/crypto.ts`, `lib/crypto/canonicalize.ts`, `lib/crypto/hash.ts`, `lib/crypto/key-resolver.ts`, `lib/crypto/verify.ts`, `tests/crypto-verify.test.ts`. |
| `origin/feature/database-schema` | `c1da04b608e381390ebeb45901d7ff80ae38958c` (`reconciliation`) | Remote ahead of `5699131` | Adds `docs/member-3-infrastructure-reconciliation.md` and `docs/member-3-resumption-handoff.md`. **Contains 0 SQL migrations** in `supabase/migrations/`. Missing `docs/member-3-live-infrastructure-verification.md`. |
| Local `takeover/database-schema` | `569913126c0ca957b43ce39ab7508b0cc63effa3` | Clean | Preserved Member 3 baseline docs. |
| `origin/feature/evidence-validation` | `11fd7b9453c693a78dc7538b0a5aef3b1e3b7c24` (`read me changes`) | Unmerged remote ref | Member 2 validation service, `node:test`, draft SQL. **Audit verdict: REJECTED — CHANGES REQUIRED.** |
| `origin/integration/frontend-reconciliation` (`refs/pull/1/head`, PR `#1` -> `feature/frontend-dashboard` `6621dee`) | `ccd1fc6e2d007e8111c6c31bc232e4f4a2c26a5c` | Open PR `#1` (`sahildharamkar746-stack/WorkFlow-Atlas`) | Member 4 Next.js dashboard/passport/disclosure/employer/reviewer pages behind `NEXT_PUBLIC_EVIDENCE_API_READS=false`; unmerged. |
| `main` / `origin/main` | `6cf3a0acc28c0fe8f946f3ca3361e9dba5538098` | Clean baseline ancestor | Initial project scaffold + `types/evidence.ts` only. |

---

## 2. Live Infrastructure & Tooling Baseline (Cycle 002)

- **Supabase Organization:** `vccwdeoskrehqkiwmlde` (`Shlok Thakur`), **`plan = "free"` (`tier = "tier_free"`)** — branching (`list_branches = []`) and managed PITR unavailable on current tier.
- **Active Project:** `avpyrhawufdxgzbnqfhd` (`WorkFlow-Atlas`), `eu-west-1`, `ACTIVE_HEALTHY`, PostgreSQL `17.12.0.012`.
- **Inactive Org Projects:** `hcvtppkntpjrmqoqqdnd`, `ymrnwmymsitidkvyrqsd`, `dnqrgefvqkrznwyxkvmw`, `yjxxcgewgclhyldwskhl` (all `INACTIVE`).
- **Local Tooling Check:** `supabase` CLI binary and `docker` are **not** installed locally (`CommandNotFoundException`).
- **Live Acceptance Baseline:** **`REJECTED`** ([`docs/member-1-live-infrastructure-acceptance.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-live-infrastructure-acceptance.md)); re-verified at `2026-12-29T16:59:11Z` (`1 VERIFIED`, `6 FAILED`, `3 NOT VERIFIED`).

---

## 3. Frozen Baselines & Accepted / Finalized Artifacts

1. **Frozen Layer 1 Cryptographic Core (`85c19c4`):** `types/crypto.ts`, `lib/crypto/canonicalize.ts`, `lib/crypto/hash.ts`, `lib/crypto/key-resolver.ts`, `lib/crypto/verify.ts`, `tests/crypto-verify.test.ts` — verified unmodified (`0` diff on `04dc5a6`) and passing `26` tests.
2. **Accepted Evidence Domain Contract (`6cf3a0a`):** `types/evidence.ts` — unmodified.
3. **Finalized Architecture Freeze (`Cycle 002`):** [`docs/member-1-final-architecture-decisions.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-final-architecture-decisions.md) locks all remaining open technical details across `AD-01`–`AD-07`.

---

## 4. Currently Held Member Controls & Boundaries

| Party | Current Authorization Status | Active Constraints |
| --- | --- | --- |
| **Member 1 (Technical Lead / Acceptance Authority)** | Authorized for audits, architecture freeze, staging/migration design, and AVRL reporting | No source/SQL/frozen edits, no production DDL/DML, no commits/pushes/merges. |
| **Member 2 (Validation / Backend)** | **`PAUSED`** | Remains paused until isolated staging migrations deploy & Wave 2/3 authorization issues (`remediation-log.md` §3). |
| **Member 3 (Database / Infra)** | **`READ-ONLY`** | Remains read-only until Project Owner approves staging provisioning & Wave 1 staging migration authorization. |
| **Member 4 (Frontend)** | **`HOLD`** | `NEXT_PUBLIC_EVIDENCE_API_READS=false`; PR `#1` (`ccd1fc6`) unmerged until Waves 1–4 clear `SECURITY ACCEPTED`. |
