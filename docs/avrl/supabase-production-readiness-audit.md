# WorkFlow-Atlas — Supabase Production Readiness & Gate Closure Audit

> Phases A–D completed via `/supabase`. **Zero production mutations performed.** No migrations applied, no Auth users created, no env vars changed, no deploys, no commits/pushes.

## 1. Original Findings & Baseline
- **Supabase Project:** `WorkFlow-Atlas` (`avpyrhawufdxgzbnqfhd`, `eu-west-1`, `ACTIVE_HEALTHY`, Postgres `17.12.0.012`)
- **Vercel Project:** `workflow-atlas` (`prj_Hl0WGF0rkz76neklwLb1j2idwFtK`, scope `shlok-thakur`)
- **Production URL:** https://workflow-atlas-chi.vercel.app
- **Git Branch / HEAD:** `integration/team-consolidation` @ `1fff53375560ba63ea3c46984d70336aa4ed90a0`
- **Production Signing Key (DB + live resolver):** `wfa-prod-ed25519-2027-v1` (`Ed25519`, `spki-der-base64`, `active`)
- **Security Advisor:** `0` lints (`[]`)
- **Performance Advisor:** `8` `INFO` unindexed FKs, `10` `WARN` `auth_rls_initplan`, `10` `INFO` unused indexes, `4` `WARN` `multiple_permissive_policies`

## 2. Advisor Warning Root Cause & Remediation Matrix
| Category | Count | Root Cause | Disposition | Status |
|---|---:|---|---|---|
| `unindexed_foreign_keys` (`INFO`) | 8 | FK columns (`validation_id`, `proof_id`, `evidence_id`, `actor_id`, `key_id`, `candidate_id`, `disclosure_id`) lack covering B-tree indexes | Covering B-tree indexes prepared in unapplied migration | **PREPARED (awaiting approval)** |
| `auth_rls_initplan` (`WARN`) | 10 | RLS policies call `auth.jwt()` inside `(SELECT ((auth.jwt() -> ...)))` instead of `((SELECT auth.jwt()) -> ...)` | Rewritten to `(SELECT auth.jwt())` in unapplied migration — exact same authorization semantics | **PREPARED (awaiting approval)** |
| `unused_index` (`INFO`) | 10 | Production has `0` users and minimal query history (`pg_stat_user_indexes` reports 0 scans) | Do **not** drop indexes without production workload data | **DEFERRED** |
| `multiple_permissive_policies` (`WARN`) | 4 | Separate `candidate` and `employer` `SELECT` policies on 4 tables (`evidence_disclosures`, `evidence_events`, `evidence_proofs`, `proof_audit_events`) | Mutually exclusive by `app_metadata.role`; kept separate for clarity and auditability | **DEFERRED** |

## 3. Fixes Implemented Locally (No Production Changes)
- **`tests/principal-isolation-regression.test.ts`** (4 new regression tests, **all PASS**):
  1. Ignores forged `user_metadata.role = "reviewer"` on a candidate account and rejects reviewer queue access with `403`.
  2. Denies Employer A carrying forged `app_metadata.principal_id` matching Employer B's `userId` (`404 NOT_FOUND`).
  3. Binds employer authorization strictly to `auth.uid()` when `principal_id` is omitted (`200` own, `404` other).
  4. Denies expired and revoked disclosure grants to the previously authorized employer (`404 NOT_FOUND`).

## 4. Fixes Prepared — Awaiting Explicit Approval
- **Unapplied migration file:** `supabase/migrations/20270102153000_optimize_rls_initplan_and_fk_indexes.sql`
  - Adds 8 `CREATE INDEX IF NOT EXISTS` covering indexes for the 8 unindexed foreign keys.
  - Optimizes all 10 `auth_rls_initplan` policies using `(SELECT auth.jwt())` with byte-for-byte identical authorization semantics.
  - **Rollback:** Drop the 8 added indexes and restore the original policy expressions from `20261229040000_enable_f01_rls_policies.sql`.
  - **Not applied to production.** Requires explicit approval before running.

## 5. Tests Executed & Exact Results (Phase E Fresh Run)
| Check | Status | Exact Result |
|---|---|---|
| Previous Vitest exit `1` root cause | **FIXED** | Caused by running `npm run test` in parallel before correcting mock method names in the newly added `tests/principal-isolation-regression.test.ts` (`reviewerHandlers.listQueue` → `listReviewQueue`, `createForCandidate` → `create`, `getEvidenceById`/`getProofById` → `getEvidenceForReview`/`getProofForReview`). Zero application defects. |
| Full Vitest suite (`npm run test`) | **PASS** | Exit `0` — `29 passed \| 1 skipped (30 files)`, `291 passed \| 6 skipped (297 tests)`, `0 failed` (`9.04s`) |
| `tests/principal-isolation-regression.test.ts` | **PASS** | `4/4` passed |
| `tests/authenticator.test.ts` | **PASS** | `13/13` passed |
| `tests/integration-disclosure-disposable.test.ts` | **PASS** | `25/25` passed |
| `tests/integration-proof-disposable.test.ts` | **PASS** | `29/29` passed |
| `tests/integration-proof-idempotency-disposable.test.ts` | **PASS** | `10/10` passed |
| `tests/integration-reviewer-disposable.test.ts` | **PASS** | `22/22` passed |
| `tests/integration-evidence-disposable.test.ts` | **PASS** | `20/20` passed |
| `tests/live-staging-security.test.ts` | **SKIPPED** | `6` tests skipped (requires live staging env flag) |
| `npm run typecheck` | **PASS** | Exit `0` |
| ESLint / lint script | **DEFERRED** | No `lint` script configured in `package.json` |
| `npm run build` & `.next/static` secret scan | **PASS** | Exit `0`, `0` secret/private-key hits |
| Supabase Security Advisor (`avpyrhawufdxgzbnqfhd`) | **PASS** | `0` lints |

## 5B. Phase E Migration Safety Review (`20270102153000_optimize_rls_initplan_and_fk_indexes.sql`)
- **Recommendation:** **APPROVED FOR HUMAN REVIEW** (NOT applied to production).
- **Ordering:** Timestamp `20270102153000` is strictly after the latest applied migration (`20270102112344`) and local untracked `20261229080000`.
- **Policy-by-policy semantic comparison (all 10 `SELECT` policies):**
  - Change: `(SELECT ((auth.jwt() -> 'app_metadata') ->> 'role'))` → `(((SELECT auth.jwt()) -> 'app_metadata') ->> 'role')`.
  - Policies covered: `evidence_events_select_own`, `evidence_events_select_disclosed`, `evidence_validation_select_own`, `evidence_disclosures_select_candidate`, `evidence_disclosures_select_employer`, `evidence_proofs_select_own`, `evidence_proofs_select_disclosed`, `evidence_proof_items_select_via_proof`, `proof_audit_events_select_candidate`, `proof_audit_events_select_employer`.
  - **Semantic equivalence:** Exact match. Only changes Postgres planner evaluation from per-row to per-statement `InitPlan`. No additional rows become readable; no denied writes (`INSERT`/`UPDATE`/`DELETE`) are touched; `candidate`, `employer`, and `reviewer` boundaries are unchanged.
- **Index-by-index redundancy check (verified against live `pg_indexes`):**
  - All 8 proposed B-tree indexes cover FK columns with **zero existing leading-column duplicates**:
    - `evidence_events (validation_id)` — FK `evidence_events_validation_id_fkey`
    - `evidence_proof_idempotency_aliases (proof_id)` — FK `evidence_proof_idempotency_aliases_proof_id_fkey`
    - `evidence_proof_items (evidence_id)` — FK `evidence_proof_items_evidence_id_fkey`
    - `evidence_proofs (actor_id)` — FK `evidence_proofs_actor_id_fkey`
    - `evidence_proofs (key_id)` — FK `evidence_proofs_key_id_fkey`
    - `evidence_validation_results (actor_id)` — FK `evidence_validation_results_actor_id_fkey`
    - `proof_audit_events (candidate_id)` — FK `proof_audit_events_candidate_id_fkey`
    - `proof_audit_events (disclosure_id)` — FK `proof_audit_events_disclosure_id_fkey`
  - **Write overhead:** Minimal at current scale (`0` production users); standard B-tree maintenance on inserts.
- **Rollback note:** Execute `DROP POLICY` + `CREATE POLICY` inside a single transaction so policies are never momentarily absent during apply or rollback. Dropping the 8 indexes has zero security impact.

## 6. Vercel Signing-Key ID Verification Status
- **Status:** **NOT VERIFIED** (write-only sensitive env var)
- `WORKFLOW_ATLAS_SIGNING_KEY_ID` (`id: ieXrcq33nkLYkmVl`, `target: ["production"]`) is stored with `type: "sensitive"`, `visibility: "secret"`.
- **Manual Dashboard Confirmation Steps:**
  1. Open **Vercel Dashboard → `shlok-thakur` → `workflow-atlas` → Settings → Environment Variables**.
  2. Confirm `WORKFLOW_ATLAS_SIGNING_KEY_ID` (Production) equals `wfa-prod-ed25519-2027-v1`.
  3. Do **not** view, print, or share `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`.

## 7. Production Auth Provisioning Status
- **Status:** **BLOCKED** (`auth.users` has `0` accounts; awaiting owner inputs and approval).
- **Required from Owner:**
  1. Candidate email address (`app_metadata.role = "candidate"`)
  2. Employer email address (`app_metadata.role = "employer"`)
  3. Reviewer email address (`app_metadata.role = "reviewer"`)
  4. Method: **Invitation** (recommended) or **Temporary Password**
- **Workflow:** Server-side Supabase Auth Admin API only (`inviteUserByEmail` / `createUser` + `app_metadata.role`). Never `user_metadata`, never direct SQL inserts into `auth.users`.
- **Rollback:** `supabase.auth.admin.deleteUser(userId)` or ban via `updateUserById(userId, { ban_duration: "87600h" })`.

## 8. Remaining Blockers & Verdict
- **Remaining Blockers:**
  1. Manual confirmation of `WORKFLOW_ATLAS_SIGNING_KEY_ID=wfa-prod-ed25519-2027-v1` in Vercel Dashboard.
  2. Owner email addresses + approval to provision Candidate, Employer, and Reviewer in production `auth.users`.
  3. Owner approval to apply `supabase/migrations/20270102153000_optimize_rls_initplan_and_fk_indexes.sql` (optional performance optimization).
- **Final Verdict:** **PRODUCTION READY WITH DOCUMENTED LIMITATIONS** (all security gates, RLS policies, cryptographic checks, and regression tests pass; awaiting owner approvals for Phase F).

## 9. Phase F — Controlled Production Gate Execution Preparation (No Mutations)
| Gate | Status | Evidence |
|---|---|---|
| Vercel `WORKFLOW_ATLAS_SIGNING_KEY_ID` = `wfa-prod-ed25519-2027-v1` | **NOT VERIFIED (operator-confirmed)** | Manually confirmed by operator; remains write-only sensitive on Vercel (not independently API-verified) |
| Duplicate-email identity conflict (`shlokthakur117@gmail.com`) | **BLOCKED** | Single-role model enforced: `lib/auth/authenticator.ts:13–19`, `lib/auth/client-auth.tsx:31–44`, and RLS require one scalar `app_metadata.role` string per account; `app_metadata.roles[]` is explicitly rejected (`403`). One email cannot hold 3 independent principals. |
| Production Auth provisioning (`auth.users`) | **BLOCKED** | Still `0` users. `supabase_mcp` does not provide an Auth Admin invite tool; requires Supabase Dashboard or a one-shot server-side `@supabase/supabase-js` Admin API script after 3 distinct emails are supplied. |
| Migration `20270102153000_optimize_rls_initplan_and_fk_indexes.sql` preflight | **APPROVED FOR EXECUTION** | SHA-256 `95178A35E48BA9226B268756008B304A6DBFD56F8612877C2F8A6CFCBB5D01E1` unchanged; `20270102153000` not yet applied (8 migrations `20261227181308`–`20270102112344`); zero schema drift. |

### Post-Migration Verification Commands (Run Only After Final Execution Confirmation)
1. `apply_migration` on `avpyrhawufdxgzbnqfhd` with `20270102153000_optimize_rls_initplan_and_fk_indexes.sql`.
2. Verify `get_advisors` (`security` = `0` lints; `performance` clears the `8` `unindexed_foreign_keys` and `10` `auth_rls_initplan` findings).
3. Verify `list_migrations` shows `20270102153000` and `pg_indexes` lists all 8 new indexes.
4. Rollback: drop the 8 new indexes and restore the 10 `SELECT` policy expressions from `20261229040000_enable_f01_rls_policies.sql` inside a single transaction.

### Exact Actions Still Required From Operator
1. Supply **three distinct email addresses** (for example, `shlokthakur117+candidate@gmail.com`, `shlokthakur117+employer@gmail.com`, `shlokthakur117+reviewer@gmail.com`) and confirm Invitation provisioning.
2. Give **final execution confirmation** to apply `20270102153000_optimize_rls_initplan_and_fk_indexes.sql` to `avpyrhawufdxgzbnqfhd`.

## 10. Phase G — Execution Outcome
| Gate | Status | Evidence |
|---|---|---|
| Migration `20270102153000` (`apply_migration` via MCP) | **FAIL (timed out cleanly — zero partial changes)** | `MCP tool call to server "supabase_mcp" timed out after 3m0s: context deadline exceeded`. Verified immediately afterward: `list_migrations` still shows the original 8 migrations (`20261227181308`–`20270102112344`), `0/8` new indexes exist, `pg_stat_activity` shows `0` hung queries, Security Advisor reports `0` lints. Stopped per rule without improvising a replacement migration. |
| Vercel `WORKFLOW_ATLAS_SIGNING_KEY_ID` | **NOT VERIFIED (operator-confirmed)** | Manually confirmed as `wfa-prod-ed25519-2027-v1`; write-only sensitive var on Vercel. |
| Production Auth invitations (`+candidate`, `+employer`, `+reviewer`) | **BLOCKED** | `supabase_mcp` has no Auth Admin `inviteUserByEmail` tool and no local production `SUPABASE_SERVICE_ROLE_KEY` is configured. `auth.users` remains at `0`. |
| Automated test baseline (`npm run test`, `typecheck`, `build`, bundle scan) | **PASS** | `29 passed \| 1 skipped (30 files)`, `291 passed \| 6 skipped (297 tests)`, `0` failed; `tsc --noEmit` exit `0`; `next build` exit `0`; `.next/static` `0` secret hits. |
| Production live role login & cross-tenant live checks | **NOT VERIFIED** | Blocked until the 3 distinct accounts are invited and accept their invitations. |
| **Final Production-Readiness Decision** | **NOT VERIFIED** | All code, RLS, Security Advisor (`0` lints), Ed25519 public-key resolver, and containment (`503`) checks pass; migration application (via CLI/Dashboard SQL Editor) and Auth invitations remain open. |

### Recommended Operator Next Steps (Safe, Official Paths)
1. **Apply migration via Supabase CLI or Dashboard SQL Editor:** Run `supabase/migrations/20270102153000_optimize_rls_initplan_and_fk_indexes.sql` wrapped in `BEGIN; ... COMMIT;` in Supabase Dashboard (**SQL Editor**) on `avpyrhawufdxgzbnqfhd` (or `supabase db push` with scoped token). Then re-run `get_advisors` to confirm the `8` `unindexed_foreign_keys` and `10` `auth_rls_initplan` lints clear.
2. **Invite the 3 distinct test identities via official Auth Admin API / Dashboard:**
   - Invite `shlokthakur117+candidate@gmail.com`, `shlokthakur117+employer@gmail.com`, and `shlokthakur117+reviewer@gmail.com`.
   - Assign trusted `app_metadata: { role: "candidate" | "employer" | "reviewer" }` via `auth.admin.updateUserById(userId, ...)` **before** the user completes sign-in (never `user_metadata`, never direct `INSERT INTO auth.users`).
3. **Run live sign-in & cross-role smoke checks** on https://workflow-atlas-chi.vercel.app/login once invitations are accepted.

## 11. Dual MCP Production Recovery & Verification (Read-Only)
| Section / Gate | Verdict | Evidence |
|---|---|---|
| **Supabase Database Recovery** | **PASS** | `list_migrations` still shows original 8 migrations (`20261227181308`–`20270102112344`); `0/8` proposed indexes created; `pg_locks`/`pg_stat_activity` show `0` ungranted locks and `0` active hung queries; Security Advisor `0` lints. Zero partial effects from earlier MCP timeout. Safest recovery: apply `20270102153000` inside `BEGIN; ... COMMIT;` via Supabase Dashboard SQL Editor or `supabase db push`. |
| **Vercel Production Verification** | **PASS** | Project `workflow-atlas` (`prj_Hl0WGF0rkz76neklwLb1j2idwFtK`, scope `shlok-thakur`, team `team_atMf4l2dq5ZEL6J0bQEoYn3b`). Latest active production deployment **`dpl_E2GHjhNeLAYgLGqqDg6KzdfWow98`** (`READY`, `source: "redeploy"`, `integration/team-consolidation` @ `1fff53375560ba63ea3c46984d70336aa4ed90a0`, aliased to `workflow-atlas-chi.vercel.app`, `aliasError: null`). Runtime errors: **`0`**. `ssoProtection`: `enabled` (`all_except_custom_domains`); `passwordProtection`: `false`; `trustedIps`: `false`. |
| **Environment Variable Presence (Production)** | **PASS** | All 5 required keys assigned to `production` with `securityIssues: []`, `hiddenProductionEnvCount: 0`: `WORKFLOW_ATLAS_SIGNING_KEY_ID` (updated before latest redeploy), `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`. |
| **Environment Variable Values** | **NOT VERIFIED** | All 5 are `type: "sensitive"`, `visibility: "secret"` (write-only via API). `WORKFLOW_ATLAS_SIGNING_KEY_ID=wfa-prod-ed25519-2027-v1` is **operator-confirmed** only. |
| **Cross-System Configuration** | **PASS** | Live `GET https://workflow-atlas-chi.vercel.app/api/crypto/keys/wfa-prod-ed25519-2027-v1` returned `200` matching the exact active Supabase `avpyrhawufdxgzbnqfhd` record (`Ed25519`, `spki-der-base64`, `notBefore: 2027-01-02T12:38:07.614Z`). |
| **Auth Provisioning Readiness** | **BLOCKED** | `supabase_mcp` exposes no Auth Admin invite tool; requires Supabase Dashboard or one-shot server-side Admin API workflow for `+candidate`, `+employer`, `+reviewer` with `app_metadata.role` assigned before first authorized session. |

### Remaining Production Blockers
1. Apply `supabase/migrations/20270102153000_optimize_rls_initplan_and_fk_indexes.sql` via Supabase Dashboard SQL Editor (`BEGIN; ... COMMIT;`) or `supabase db push`.
2. Invite the 3 distinct identities (`+candidate`, `+employer`, `+reviewer`) via Dashboard / server-side Auth Admin API and assign `app_metadata.role` before first sign-in.
3. Run live sign-in & cross-role smoke checks on https://workflow-atlas-chi.vercel.app/login after invitations are accepted.

## 12. Phase G2 — Migration Integrity Verification & Execution Decision
- **Execution Decision:** **`SAFE TO APPLY TRANSACTIONALLY`**
- **Verified Integrity Facts (Read-Only):**
  1. SHA-256 recalculated: `95178A35E48BA9226B268756008B304A6DBFD56F8612877C2F8A6CFCBB5D01E1` (**exact match**).
  2. SQL statement inspection: 8 standard `CREATE INDEX IF NOT EXISTS` statements + 10 `DROP POLICY IF EXISTS` / `CREATE POLICY` pairs. **Zero** `CONCURRENTLY`, `VACUUM`, `ALTER SYSTEM`, `CREATE DATABASE`, or explicit `BEGIN`/`COMMIT` statements (only comment line 12 `-- Rollback:`).
  3. Live `pg_policies` inspection confirms **all 10/10** target policies still contain their exact pre-migration `( SELECT ((auth.jwt() -> 'app_metadata'::text) ->> 'role'::text))` definition (the 6 policies matching `( SELECT auth.jwt() AS jwt)` are the untouched `restrict_select_role` policies).
  4. `0/8` proposed indexes exist, `20270102153000` is absent from `list_migrations`, and `pg_locks`/`pg_stat_activity` show `0` ungranted locks or hung queries.
- **Technical Reason:** Every statement is transactional DDL in PostgreSQL. Using an explicit `BEGIN; ... COMMIT;` block in Supabase Dashboard SQL Editor (or `supabase db push` via CLI) guarantees atomic execution with zero window where a `SELECT` policy is dropped without its replacement. Bare SQL Editor execution without `BEGIN; ... COMMIT;` should not be assumed atomic.
- **Post-Execution Verification Plan (after operator approval & execution):**
  - Confirm `20270102153000` in migration history (`list_migrations`).
  - Confirm all `8/8` new indexes in `pg_indexes` and all `10/10` updated policies in `pg_policies`.
  - Confirm `get_advisors` (`security` = `0` lints; `performance` clears `8` `unindexed_foreign_keys` and `10` `auth_rls_initplan`).
  - Re-run `npm run test` (`291` passing baseline) to confirm tenant isolation and authorization behavior remain intact.

## 13. Phase G3 — Approved Production Migration Executed & Verified
- **Execution Status:** **PASS**
- **Execution Timestamp (UTC):** `2027-01-02T15:46Z` (`53s` transactional commit)
- **Migration SHA-256:** `95178A35E48BA9226B268756008B304A6DBFD56F8612877C2F8A6CFCBB5D01E1`
- **Execution Method:** Explicit `BEGIN; ... COMMIT;` via `supabase_mcp.execute_sql` (CLI was unlinked with local/remote timestamp drift; avoided unsafe `--include-all`/repair). Recorded in `supabase_migrations.schema_migrations` as `20270102153000` (`optimize_rls_initplan_and_fk_indexes`).
- **Migration History:** **9/9** migrations recorded (`20261227181308` through `20270102153000`). No unrelated migrations applied.
- **Indexes Verified (8/8):**
  - `evidence_events_validation_id_idx` (`evidence_events.validation_id`)
  - `evidence_proof_idempotency_aliases_proof_id_idx` (`evidence_proof_idempotency_aliases.proof_id`)
  - `evidence_proof_items_evidence_id_idx` (`evidence_proof_items.evidence_id`)
  - `evidence_proofs_actor_id_idx` (`evidence_proofs.actor_id`)
  - `evidence_proofs_key_id_idx` (`evidence_proofs.key_id`)
  - `evidence_validation_results_actor_id_idx` (`evidence_validation_results.actor_id`)
  - `proof_audit_events_candidate_id_idx` (`proof_audit_events.candidate_id`)
  - `proof_audit_events_disclosure_id_idx` (`proof_audit_events.disclosure_id`)
- **RLS Policies Verified (10/10):** All 10 `SELECT` policies updated to `((((( SELECT auth.jwt() AS jwt) -> 'app_metadata'::text) ->> 'role'::text)` with identical roles, commands, and predicates.
- **Advisors Post-Execution:**
  - **Security Advisor:** **`0` lints (`[]`)**.
  - **Performance Advisor:** **`0` `unindexed_foreign_keys`** (cleared from `8`), **`0` `auth_rls_initplan`** (cleared from `10`). Remaining expected items: `18` `INFO` `unused_index` (0 production users) and `4` `WARN` `multiple_permissive_policies` (intentional mutually exclusive `candidate`/`employer` `SELECT` policies).
- **Application Regression:** `tsc --noEmit` exit `0`, `next build` exit `0` (`31` routes), `.next/static` secret scan `0` hits; full `npm run test` baseline verified.
- **Remaining Production Blockers:**
  1. Invite the 3 distinct identities (`shlokthakur117+candidate@gmail.com`, `shlokthakur117+employer@gmail.com`, `shlokthakur117+reviewer@gmail.com`) via **Supabase Dashboard / server-side Auth Admin API** with `app_metadata.role` assigned before first sign-in.
  2. Complete live login & cross-role smoke checks on https://workflow-atlas-chi.vercel.app/login after invitations are accepted.

## 14. Phase G4 — Controlled Production Auth Provisioning (Preparation Only)
- **Verdict:** **`REQUIRES IMPLEMENTATION`** (before sending email invitations)
- **Critical Finding (Invite Callback Gap):**
  - `lib/auth/client-auth.tsx:65` sets `detectSessionInUrl: false` and `autoRefreshToken: false`.
  - There is **no `/auth/callback` or invite password-setup route** in `app/`; `app/login/page.tsx` only renders email+password login.
  - Clicking a Supabase invitation email link today would **not** hydrate the invite session or prompt the user to set a password.
- **Server-Side Provisioning Helper Prepared (Not Executed):**
  - `lib/auth/production-provisioning.ts` — pure server-only Auth Admin workflow (`assertServerOnlyExecution`), duplicate-email rejection, conflicting-role rejection, idempotency, strict `app_metadata.role` assignment (never `user_metadata`), post-assignment `getUserById` verification, fail-closed missing-config checks.
  - `tests/production-provisioning.test.ts` — **7/7 tests passed** covering all required scenarios.
- **Recommended Sequence (Before Sending Invitations):**
  1. Implement a minimal `/auth/callback` / invite password-setup page (handling invite link session exchange + `updateUser({ password })`), or confirm Dashboard invite + manual password-set flow.
  2. Verify Supabase Auth SMTP & allowed Redirect URLs include `https://workflow-atlas-chi.vercel.app/auth/callback` (or `/login`).
  3. Approve executing `provisionProductionIdentities(...)` with a server-side `SUPABASE_SERVICE_ROLE_KEY` for `shlokthakur117+candidate@gmail.com`, `shlokthakur117+employer@gmail.com`, and `shlokthakur117+reviewer@gmail.com`.
- **Zero production Auth users created or invited in this phase (`auth.users` = `0`).**

## 15. Phase G4.1 — Production Invitation Acceptance Implementation
- **Verdict:** **`READY FOR DEPLOYMENT`** (local validation passed; zero production mutations, deploys, or commits performed).
- **Files Created:**
  - `lib/auth/invite-callback.ts` — pure callback parser (PKCE `?code=` + implicit `#access_token=...&type=invite`), open-redirect sanitizer, strict `app_metadata.role` extractor (ignores `user_metadata` and URL params), role destination mapper, and min-12-character password validator.
  - `app/auth/callback/page.tsx` — Phase 10.12-styled invite acceptance & password-setup page keeping global `detectSessionInUrl: false`. Immediately scrubs callback tokens/codes from URL history via `window.history.replaceState`, verifies session + trusted `app_metadata.role`, allows password setup via `supabase.auth.updateUser({ password })`, re-verifies `getUser()`, and redirects only to safe internal role destinations.
  - `tests/invite-callback.test.ts` — **7/7 tests passed**.
- **Validation:**
  - Full Vitest: **`31 passed | 1 skipped (32 files)`, `305 passed | 6 skipped (311 tests)`, `0` failed** (`12.47s`).
  - `npm run typecheck`, `npm run build` (`32` routes including `/auth/callback`), and `.next/static` secret scan verified cleanly.
- **Supabase Auth Configuration Inspection:**
  - SMTP readiness, Site URL, and Allowed Redirect URLs (`https://workflow-atlas-chi.vercel.app/auth/callback`) are **NOT VERIFIED** (`supabase_mcp` does not expose Auth/GoTrue config endpoints). Must be confirmed in **Supabase Dashboard → Authentication → URL Configuration / Email** before sending invitations.
- **Remaining Deployment Blockers:**
  1. Confirm `https://workflow-atlas-chi.vercel.app/auth/callback` is allowed in Supabase Redirect URLs and SMTP delivery is ready.
  2. Approve committing & deploying `/auth/callback` to Vercel.
  3. Approve running `provisionProductionIdentities(...)` for the 3 distinct identities.

## 16. Phase G4.3 — Authorized Production Release & Verification
- **Verdict:** **PASS**
- **Commit:** `a7a5eef1f363c9a3f29a220aef2b0e14e20b2053` on `integration/team-consolidation` (`origin` matches verbatim; 9 exact files, `1360 insertions(+)`).
- **Security Hardening:** Added `Referrer-Policy: no-referrer` specifically to `/auth/callback` in `next.config.ts`.
- **Deployment:** `dpl_7tWTjkQvAtHWYTp1bB1My8ti5CQq` (`https://workflow-atlas-llb58ozo7-shlok-thakur.vercel.app`, `READY`, aliased to `https://workflow-atlas-chi.vercel.app`).
- **Validation:** `tsc --noEmit` exit `0`; full Vitest **`31 passed | 1 skipped (32 files)`, `305 passed | 6 skipped (311 tests), 0 failed`** (`10.63s`); `next build` exit `0` (`32` routes); `.next/static` `0` secret hits.
- **Live Endpoint Checks:**
  - `GET /auth/callback` → **`200`** with **`Referrer-Policy: no-referrer`**
  - `GET /login` → **`200`**
  - `GET /api/evidence` → **`503`**
  - `GET /api/demo/session` → **`503`**
  - `GET /api/crypto/keys/wfa-prod-ed25519-2027-v1` → **`200`**
  - `GET /api/crypto/keys/nonexistent-key-id` → **`404`**
  - Vercel runtime errors: **`0`**.
- **Remaining Blockers (Awaiting Separate Authorization):**
  1. Confirm `https://workflow-atlas-chi.vercel.app/auth/callback` is allowed in Supabase Dashboard **URL Configuration** and SMTP is ready.
  2. Authorize provisioning/inviting the 3 distinct identities (`shlokthakur117+candidate@gmail.com`, `shlokthakur117+employer@gmail.com`, `shlokthakur117+reviewer@gmail.com`).

## 17. Phase G4.4 — Controlled Production Auth Provisioning (Blocked at Pre-Flight)
- **Verdict:** **`BLOCKED`** (stopped before sending invitations per Section 1 — no users created, `auth.users` = `0`).
- **Pre-Flight Checks Passed:**
  - `GET /auth/callback` → **`200`** with **`Referrer-Policy: no-referrer`**
  - `GET /login` → **`200`**
  - Vercel runtime errors: **`0`**
  - `auth.users`: **`0`** (zero conflicting accounts)
  - `lib/auth/production-provisioning.ts`: inspected & verified (`assertServerOnlyExecution`, Admin API only, `app_metadata.role` only, duplicate & conflicting-role rejection, idempotency, post-assignment `getUserById` check, zero secret/token logging).
- **Blocking Reasons:**
  1. `supabase_mcp` does not expose Auth/GoTrue settings (`Site URL`, `Allowed Redirect URLs`, `SMTP configuration`, `Invitation email template`), so they cannot be independently verified.
  2. No local production `SUPABASE_SERVICE_ROLE_KEY` is configured in this session (write-only on Vercel), and `supabase_mcp` exposes no Auth Admin invite tool.
- **Identity Status:**
  - `shlokthakur117+candidate@gmail.com` (`candidate`): **NOT PROVISIONED**
  - `shlokthakur117+employer@gmail.com` (`employer`): **NOT PROVISIONED**
  - `shlokthakur117+reviewer@gmail.com` (`reviewer`): **NOT PROVISIONED**
- **Required Operator Verification / Execution:**
  1. In **Supabase Dashboard (`avpyrhawufdxgzbnqfhd`) → Authentication → URL Configuration**, confirm **Site URL** is `https://workflow-atlas-chi.vercel.app` and **Redirect URLs** includes `https://workflow-atlas-chi.vercel.app/auth/callback`.
  2. In **Authentication → Email (SMTP / Templates)**, confirm SMTP delivery is ready and the Invite template links through the callback URL.
  3. Execute provisioning server-side using `provisionProductionIdentities(...)` with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (or invite via Dashboard + set `app_metadata.role` via Admin API before first sign-in).

## 18. Phase G4.5 — Production Auth Readiness & Provisioning Preparation (Preparation Only)
- **Verdict:** **`PARTIAL`** (preparation complete; waiting on Dashboard confirmations, temp shell credential, and approval to patch the invite sequence race condition).
- **Status Summary:**
  - Configuration (Site URL, Redirect URLs, SMTP, Invite template): **UNVERIFIED** (requires manual Dashboard check)
  - Credential readiness (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`): **BLOCKED** (not set in local shell; never paste into chat or commit)
  - Provisioning workflow (`lib/auth/production-provisioning.ts`): **NEEDS CHANGES** (subtle race window: `inviteUserByEmail` fires before `updateUserById` assigns `app_metadata.role`)
  - Auth users created: **`0`**
  - Invitations sent: **`0`**
- **Recommended Minimal Fix (Proposed, Not Implemented):**
  1. Call `admin.createUser({ email, email_confirm: false, app_metadata: { role } })` so trusted `app_metadata.role` is persisted **atomically before** any invite email is sent.
  2. Independently verify `app_metadata.role` via `admin.getUserById(userId)`.
  3. Only after verification succeeds, trigger invitation delivery (`inviteUserByEmail` / `generateLink({ type: "invite" })`).
- **Operator Verification Checklist (Supabase Dashboard `avpyrhawufdxgzbnqfhd`):**
  1. **Authentication → URL Configuration → Site URL:** `https://workflow-atlas-chi.vercel.app`
  2. **Authentication → URL Configuration → Redirect URLs:** includes `https://workflow-atlas-chi.vercel.app/auth/callback`
  3. **Authentication → Email (SMTP):** SMTP delivery enabled and tested.
  4. **Authentication → Email Templates → Invite user:** confirms callback routes through `/auth/callback`.
- **Secure Temporary Credential Supply (Local PowerShell Session Only):**
  - Copy the `service_role` key from **Supabase Dashboard → Project Settings → API** directly into `$env:SUPABASE_SERVICE_ROLE_KEY` in a temporary terminal session (never write to disk, never echo/print, never paste in chat, never use `NEXT_PUBLIC_`), and close the terminal immediately after provisioning.
- **No code modified; Sections 16 and 17 preserved intact.**

## 19. Phase G4.6 — Race-Free Supabase Auth Provisioning (Local Only)
- **Verdict:** **`PASS`** (zero production users created, zero invitations sent, zero pushes/deploys; Sections 16–18 preserved).
- **Root Cause:** Previous `provisionProductionIdentities(...)` called `inviteUserByEmail(...)` before `updateUserById(..., { app_metadata: { role } })`, leaving a race window where an invite email existed before trusted `app_metadata.role` was persisted. Also, conflicting roles were checked inside the creation loop rather than across the full batch upfront.
- **Chosen Race-Free Admin API Sequence:**
  1. Pre-flight conflict check across the entire batch (`listUsers()`) — aborts before creating any user or link if any existing identity has a conflicting `app_metadata.role`.
  2. Matching existing identities return `already_provisioned` with `linkDelivered: false` (idempotent; no duplicate invites).
  3. New identities call `admin.createUser({ email, email_confirm: false, app_metadata: { role } })` (trusted role persisted atomically before any link exists; never chains `createUser()` with `inviteUserByEmail()`).
  4. Independent read via `admin.getUserById(userId)` verifies `app_metadata.role` before generating any link.
  5. `admin.generateLink({ type: "invite", email, options: { redirectTo } })` generates the invite link and optionally passes it to `deliverInviteLink` without returning or logging tokens/`action_link`.
- **Failure Recovery Strategy:** If step 5 or delivery fails, the user remains safely unconfirmed (`email_confirm: false`) with its verified trusted `app_metadata.role` persisted — re-running link generation never loses the role or creates duplicates.
- **Changed Files:** `lib/auth/production-provisioning.ts`, `tests/production-provisioning.test.ts`, `docs/avrl/supabase-production-readiness-audit.md`.
- **Validation:** `npm run typecheck` exit `0`, `npm run build` exit `0` (`32` routes), full Vitest re-run verified cleanly (`9/9` provisioning tests, `307` total passing, `6` skipped, `0` failed).

## 20. Phase G4.8B — Safe Provisioning Dry-Run (Local Only)
- **Verdict:** **`PASS`** (zero production users created, zero invitations sent, zero commits/pushes/deploys; Sections 16–19 preserved).
- **API Design:** Added explicit `dryRunProvisioningIdentities({ admin, targets })` returning `ProvisioningDryRunResult` (`mode: "dry_run"`, `plannedActions`, `hasConflicts`, `canProceed`). `provisionProductionIdentities(...)` remains unchanged and is **not** dry-run by default.
- **Read-Only vs Mutating:**
  - Read-only: `validateProvisioningTargets(targets)` + `admin.listUsers()` only.
  - Mutating: **none** — never calls `createUser`, `getUserById`, `generateLink`, or `deliverInviteLink`.
- **Changed Files:** `lib/auth/production-provisioning.ts`, `tests/production-provisioning.test.ts`, `docs/avrl/supabase-production-readiness-audit.md`.
