# AVRL — Prioritized Remediation Plan & Log

**Active Cycle:** `Cycle 002` (`2026-12-29T17:02Z`)  
**Code / SQL / Live DB Mutations Executed in Cycle 002:** **None** (`0` application edits, `0` SQL file additions in `supabase/migrations/`, `0` live DB mutations, `0` commits/pushes/merges).

---

## 1. Prioritized Remediation Roadmap

| Priority Wave | Findings Addressed | Required Action Category | Prerequisites | Authorized Status |
| --- | --- | --- | --- | --- |
| **Wave 0A — Containment Assessment & Architecture Freeze** | `AVRL-F26` *(Resolved)*, `AVRL-F01`–`AVRL-F03` *(Assessed)*, `AVRL-F07` *(Design)* | Architecture freeze (`AD-01`–`AD-07`), containment plan, staging environment plan, ordered SQL migration design (`AVRL-F21` verification logs superseded, doc alignment remains in Waves 1/3) | Cycle 002 completed deliverables (`docs/member-1-final-architecture-decisions.md`, `cycle-002-containment-assessment.md`, `staging-environment-plan.md`, `staging-migration-design.md`) | **COMPLETED IN CYCLE 002** (Design & read-only assessment only) |
| **Wave 0B — Operator Containment & `LV-10` / Staging Provisioning** | `AVRL-F01`–`AVRL-F03` (edge exposure check), `AVRL-F16` (`LV-10`), `AVRL-F15` (staging env), `AVRL-F07` (staging target) | Ops / Project Owner action: confirm preview/edge exposure (`C1`/`C2`), provision isolated staging Supabase project (`Option A`) or Pro upgrade + Branching (`Option B`), confirm Dashboard backup/PITR & recovery owner (`LV-10`) | Explicit Project Owner approval (required for project creation / Pro billing) | **PENDING OWNER AUTHORIZATION** |
| **Wave 1 — Isolated Staging Migrations & Verification** | `AVRL-F01`, `AVRL-F02`, `AVRL-F04`, `AVRL-F05`, `AVRL-F07`, `AVRL-F08`, `AVRL-F14`, `AVRL-F21` *(M3 docs)*, `AVRL-F22`, `AVRL-F25` | Database implementation by Member 3 on **isolated staging DB first**: apply `20261227181308` baseline, then promote & verify Migrations 1–3 from `staging-migration-design.md` + rollback rehearsal (`LV-10`) & verification report | Wave 0B staging provisioned + explicit Member 1 authorization for Member 3 to leave `READ-ONLY` for staging migrations | **BLOCKED — Member 3 `READ-ONLY`** |
| **Wave 2 — Staging Credentials & Auth Principals (`LV-05`)** | `AVRL-F15`, `AVRL-F09` (`LV-05`) | Ops / Member 3 provisions `.env.staging.local`, dedicated staging Ed25519 keypair, SPKI row in `crypto_signing_keys`, and 6 seeded Auth test users (`app_metadata.role`) | Wave 1 staging `crypto_signing_keys` active + Ops execution outside Git/chat | **BLOCKED — Awaiting Wave 1** |
| **Wave 3 — Backend Remediation & Member 2 Unpause** | `AVRL-F03`, `AVRL-F09`, `AVRL-F10`, `AVRL-F11`, `AVRL-F12`, `AVRL-F13`, `AVRL-F19`, `AVRL-F20`, `AVRL-F21` *(M2 docs & security reviewer designation)* | Controlled Member 1 & unpaused Member 2 fixes per locked `AD-01`–`AD-07` & `member-2-corrective-implementation-specification.md` + Vitest suites | Wave 1 staging DB passing catalog/trigger checks + Wave 2 Auth/key config + explicit Member 1 unpause assignment | **BLOCKED — Member 2 `PAUSED`** |
| **Wave 4 — Live Staging Security, RLS & Concurrency Verification** | `AVRL-F01`–`AVRL-F16` | Independent execution of positive/negative JWT, `anon` denial, `AD-01` ingest-before-proof, `AD-03` dual-key `409`, `AD-04` `403`, `AD-05` `404`, `42501` immutability trigger, and `LV-01`–`LV-10` gates against **staging** | Waves 1–3 complete | **BLOCKED** |
| **Wave 5 — Frontend Alignment (`ccd1fc6`) & Controlled Target Cutover** | `AVRL-F06`, `AVRL-F17`, `AVRL-F18`, `AVRL-F19`, `AVRL-F20` | Unhold Member 4 to wire Bearer auth, remove `demoEvents` error fallback, bind `viewSummary` + `issuerTrust: "not_assessed"` + `AD-06` disclaimer; execute separate explicit cutover authorization onto `avpyrhawufdxgzbnqfhd` only after `LV-10` backup/recovery & `0`-row write barrier pass | Wave 4 **`SECURITY ACCEPTED`** on staging + explicit target cutover approval | **BLOCKED — Member 4 `HOLD`** |
| **Wave 6 — Post-MVP Hardening (Deferred)** | `AVRL-F23` (`server-only`, key rate limit), `AVRL-F24` (Storage buckets, KMS, org disclosures) | Deferred backlog | Post-MVP scope gate | **DEFERRED** |

---

## 2. Cycle 002 Action Log

| Timestamp (UTC) | Action | Outcome | Notes |
| --- | --- | --- | --- |
| `2026-12-29T16:56Z–16:58Z` | Stage 0 baseline verification: checked `git branch -vv`, `git show-ref`, `ls-remote`, Layer 1 diff (`85c19c4..04dc5a6`), PR `#1` ref (`ccd1fc6`), and re-verified `tsc --noEmit` & `vitest run` (`85/85`) | Passed (`0` errors; `0` Layer 1 diff) | Identified Cycle 001 `HEAD` advanced to `04dc5a6` (`readme`, committing Cycle 001 `docs/avrl/*`). |
| `2026-12-29T16:58Z–16:59Z` | Executed fresh read-only Supabase MCP queries (`list_organizations`, `get_organization`, `list_projects`, `list_branches`, `get_advisors`, `query_logs`, `execute_sql` for `LV-03`, `LV-04`, `LV-05`, `LV-07`, `LV-10`) | Observed `tier_free`, `0` auth users, `0` live evidence rows (`n_tup_ins=5`/`n_tup_del=5`), `edge_logs` absent, `0013_rls_disabled_in_public` & `anon` `ALL` grants still active; `docker`/`supabase` CLI absent | Confirmed `AVRL-F01`–`F03` uncontained & `LV-05`/`LV-07`/`LV-10` still `NOT VERIFIED`. |
| `2026-12-29T17:00Z–17:02Z` | Authored Cycle 002 containment assessment, finalized `AD-01`–`AD-07` architecture freeze, staging plan, dependency-ordered SQL migration design, and updated AVRL registers | Documentation complete (`0` code/SQL/DB mutations) | Next step: independent Cycle 002 verification review prior to sign-off. |

---

## 3. Member Authorization Recommendations (Task 7 — Holds Preserved)

**Do NOT lift holds automatically.** Current statuses remain **`Member 2: PAUSED`**, **`Member 3: READ-ONLY`**, and **`Member 4: HOLD`**. Explicit authorization recommendations for each member:

### 3.1 Member 3 (`Samarth-Kathar` — Database & Infrastructure)
- **Current Status:** `READ-ONLY` (keep hold until Owner acts on staging/backup gate).
- **Recommended Next Authorization (Wave 1 Staging Scope ONLY):** Authorize Member 3 to leave `READ-ONLY` **strictly against the newly provisioned isolated staging DB** (`staging-environment-plan.md`), NOT `avpyrhawufdxgzbnqfhd`, specifically to:
  1. Reconcile `feature/database-schema` onto `feature/crypto-integration` (`20261227181308` baseline),
  2. Author and promote Migrations 1–3 (`staging-migration-design.md`) under `supabase/migrations/`,
  3. Apply to staging, seed staging test keys (`crypto_signing_keys` public SPKI only) & run staging `LV-01`–`LV-10` + DDL rollback rehearsal.
  - *Prohibition retained:* **No** direct execution on `avpyrhawufdxgzbnqfhd` until staging passes Wave 4 and Owner resolves `LV-10` backup/recovery ownership.

### 3.2 Member 2 (`sahildharamkar746-stack` — Backend / Validation)
- **Current Status:** `PAUSED` (keep hold until Wave 1 staging Migration 2 succeeds and Owner authorizes Wave 3).
- **Recommended Next Authorization (Wave 3 Bounded Scope):** Lift `PAUSED` strictly after `staging-migration-design.md` Migration 2 (`evidence_validation_results`, `create_evidence_validation_atomic`, `ingest_validated_evidence_atomic`) passes staging verification, assigning Member 2 **only**:
  1. Refactor validation modules into `lib/validation/evidence-metadata.ts`, `metadata-http.ts`, `metadata-supabase.ts`, `types/validation.ts`, `app/api/v1/evidence/validate/**` & `validation/**` per [`docs/member-2-corrective-implementation-specification.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-2-corrective-implementation-specification.md) and finalized `AD-01`–`AD-04`, `AD-07`,
  2. Adopt shared `SupabaseBearerAuthenticator` and `types/api-error.ts`,
  3. Port all tests to `tests/*.test.ts` (`Vitest`) and eliminate `.ts` import suffixes and draft SQL deviations.
  - *Prohibition retained:* Zero edits to frozen Layer 1 files, `types/evidence.ts`, or `supabase/migrations/*.sql`.

### 3.3 Member 4 (`VINI13-GIT` — Frontend / Integration)
- **Current Status:** `HOLD` (`NEXT_PUBLIC_EVIDENCE_API_READS=false`, PR `#1` `ccd1fc6` unmerged).
- **Recommended Next Authorization (Wave 5 Only — Keep `HOLD` Now):** Keep Member 4 on `HOLD` throughout Waves 1–4. Recommend unholding Member 4 **only after** Wave 4 backend + staging DB achieve `SECURITY ACCEPTED`, scoped to:
  1. Adding Supabase Auth Bearer session handling in `components/api/evidence-client.ts`,
  2. Removing silent `demoEvents`/`demoValidationByEvent` fallback on HTTP errors (`use-evidence-feed.ts`, `app/candidate/**`),
  3. Widening `parseEvidenceApiError` (`types/api-error.ts`),
  4. Replacing `merkleRoot` UI assumptions (`app/employer/verify/page.tsx`, `demo-data.ts`) with `ProofVerificationReport.viewSummary`, `issuerTrust: "not_assessed"`, and the locked `AD-06` metadata disclaimer,
  5. Wiring live `/api/disclosures*` & `/api/proofs*` and porting `tests/evidence-api.test.mjs` to Vitest while preserving root `package.json`.
