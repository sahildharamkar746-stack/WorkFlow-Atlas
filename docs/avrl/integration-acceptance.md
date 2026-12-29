# AVRL — Integration Acceptance Register

**Cycle:** `Cycle 001` (`2026-12-29T16:53Z`)  
**Integration Acceptance Status:** **`BLOCKED`** (Cross-branch conflicts, unverified live DB, paused Member 2, held PR #1)

| Integration Surface (Part 3 Stage 6) | Branches Involved | Cycle 001 Evidence | Status | Blocking Findings |
| --- | --- | --- | --- | --- |
| TypeScript check (`tsc --noEmit`) | `feature/crypto-integration@198dfec` | `npm run typecheck` passed (`exit 0`); combined `11fd7b9` + `ccd1fc6` fails on `.ts` extensions (`TS5097`) and module collisions | **`FAILED` (combined)** / **`VERIFIED` (M1 only)** | `AVRL-F19` |
| Production build (`next build`) | `feature/crypto-integration@198dfec` | `npm run build` passed (`exit 0`, `7` API routes); excludes Member 2 & Member 4 trees | **`VERIFIED` (M1 only)** / **`BLOCKED` (combined)** | `AVRL-F19` |
| Unit & mocked integration suites | `198dfec` vs `11fd7b9` vs `ccd1fc6` | `198dfec`: `10` Vitest files / `85` tests pass; `11fd7b9` & `ccd1fc6` still use `node:test` and `ccd1fc6:package.json` drops `zod`/`vitest`/`@supabase/supabase-js` | **`FAILED` (runner parity)** | `AVRL-F19` |
| API contracts & error envelopes | Member 1 vs Member 2 (`11fd7b9`) vs Member 4 (`ccd1fc6`) | Member 2 emits lowercase errors & unwrapped `201`/`422`; `ccd1fc6:parseEvidenceApiError` drops `401`/`403`/`409`/`422`/`503`; `AD-05` `404` updates pending in `orchestrator.ts` | **`FAILED`** | `AVRL-F11`, `AVRL-F20`, `AVRL-F26` |
| Frontend auth & trust-boundary UI | Member 4 (`ccd1fc6`, PR `#1`) | Zero Bearer headers/login UI; HTTP errors fall back to `demoEvents` (`use-evidence-feed.ts:29`); `VerificationViewModel` expects `merkleRoot` & omits `issuerTrust: "not_assessed"` / `trustBoundary` (`app/employer/verify/page.tsx:18`) | **`FAILED`** | `AVRL-F06`, `AVRL-F17`, `AVRL-F18` |
| Database contract compatibility | `198dfec` adapters vs live `avpyrhawufdxgzbnqfhd` | `runtime.ts` still instantiates non-atomic `SupabaseProofRepository`; live DB lacks ownership/proof/disclosure/audit/validation schemas | **`FAILED`** | `AVRL-F04`, `AVRL-F07`, `AVRL-F08`, `AVRL-F10`, `AVRL-F14` |
| Frozen Layer 1 crypto baseline | `WorkFlow-Atlas-crypto@85c19c4` vs `198dfec` | `git diff` = `0`; all `26` Layer 1 tests in `tests/crypto-verify.test.ts` pass | **`VERIFIED`** | None (preserve untouched) |
