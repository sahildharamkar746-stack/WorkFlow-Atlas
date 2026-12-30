# AVRL Cycle 002 — Isolated Staging Environment Strategy

**Cycle:** `Cycle 002`  
**Prepared:** `2026-12-29T17:00Z` (`2026-12-29 22:30 +05:30`)  
**Authority:** Member 1 (Technical Lead & Final Acceptance Authority)  
**Provisioning Executed in Cycle 002:** **NONE** (Plan & prerequisites only; awaiting authorization).

---

## 1. Observed Platform & Workstation Reality (Cycle 002 Verified)

Before choosing a staging mechanism, live inspection established exact constraints:

1. **Supabase Organization & Tier (`list_organizations` / `get_organization`):**
   - Organization `vccwdeoskrehqkiwmlde` (`Shlok Thakur`) is on **`plan = "free"` (`tier = "tier_free"`)**.
2. **Existing Organization Projects (`list_projects`):**
   - Active (`1`): `avpyrhawufdxgzbnqfhd` (`WorkFlow-Atlas`, `eu-west-1`, PostgreSQL `17.12.0.012`, `ACTIVE_HEALTHY`).
   - Inactive (`4`): `hcvtppkntpjrmqoqqdnd`, `ymrnwmymsitidkvyrqsd`, `dnqrgefvqkrznwyxkvmw`, `yjxxcgewgclhyldwskhl` (all paused/`INACTIVE`).
3. **Database Branching Capability (`list_branches`):**
   - `list_branches(avpyrhawufdxgzbnqfhd)` returns `[]`. Supabase Branching (`create_branch`) is a Pro-tier paid add-on and is **not available** on `tier_free`.
4. **Local Workstation Tooling Check:**
   - Neither `docker` nor `supabase` CLI is installed on `%PATH%` (`CommandNotFoundException` confirmed on workstation). Local `supabase start` cannot execute without installing Docker + Supabase CLI.

---

## 2. Recommended Provisioning Strategy

| Option | Mechanism | Feasibility Right Now | Isolation & Recovery Properties | Recommendation |
| --- | --- | --- | --- | --- |
| **Option A (Primary Free-Tier Path)** | **Dedicated Separate Supabase Project** (`WorkFlow-Atlas-staging`, `eu-west-1`, PostgreSQL `17`) under `vccwdeoskrehqkiwmlde` | **Feasible cleanly** if 2nd active Free-tier project slot is free ($0 quota confirmed via Project Owner approval of `create_project`) | Complete separate DB/Auth/PostgREST/key isolation from `avpyrhawufdxgzbnqfhd`. Note: Free-tier projects lack automated PITR (`LV-10`), so schema rollback scripts + logical exports must run explicitly around tests. | **Recommended immediate staging path if staying on `tier_free`** |
| **Option B (Recommended Before Production Launch)** | **Upgrade `vccwdeoskrehqkiwmlde` to Pro + Enable Supabase Branching & Managed PITR** | Requires explicit Project Owner billing approval | Unlocks ephemeral & persistent `staging` DB branches, daily backups, and point-in-time recovery (`PITR`) satisfying `LV-10` before any target cutover. | **Mandatory upgrade decision before production readiness (`AVRL-F16`)** |
| **Option C (Local Secondary Dev Only)** | Local Docker + Supabase CLI (`supabase start`) | Blocked locally (`docker` & `supabase` CLI absent) | Offline ephemeral reset (`supabase db reset`), **not** a substitute for remote Supabase Auth / PostgREST / security advisors. | **Optional developer convenience only** |

---

## 3. Mandatory Staging Environment Requirements (All 8 Gates)

### 3.1 Zero Production Data Copied
- Staging starts completely empty of production data (`0` copied `evidence_events`, `0` copied `auth.users`, `0` copied proofs).
- Notice live `avpyrhawufdxgzbnqfhd` currently has `0` rows anyway (`LV-07`), and remains strictly untouched during staging setup.
- All staging test datasets are deterministic synthetic UUID fixtures generated purely inside automated test scripts.

### 3.2 Zero Production Credentials Committed
- `.gitignore` preserves `.env*` exclusion (`!.env.example` only).
- Staging credentials are stored exclusively outside Git in local `.env.staging.local` (or dedicated Preview Environment secrets, never shared with `avpyrhawufdxgzbnqfhd`).
- Production `.env.local` values (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) must never point staging processes to `avpyrhawufdxgzbnqfhd`.

### 3.3 Separate Environment Configuration
Non-secret staging variable checklist (matching [`.env.example`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/.env.example)):
- `SUPABASE_URL=<staging_project_url>`
- `SUPABASE_ANON_KEY=<staging_anon_key>`
- `SUPABASE_SERVICE_ROLE_KEY=<staging_service_role_key>`
- `WORKFLOW_ATLAS_SIGNING_KEY_ID=staging-ed25519-2026-v1`
- `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM=<staging_only_pkcs8_pem>`
- `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON=[]` *(or omitted; authoritative lookup reads staging `public.crypto_signing_keys`; stale env fallback disabled by `AuthoritativeKeyResolver`. When populated, entries must use canonical `{ keyId, algorithm, format, publicKey, status, notBefore, ... }` schema; malformed non-empty values fail closed.)*
- `STAGING_SEED_PUBLIC_KEYS_JSON=<canonical_3_key_json>` *(dedicated seed-only variable consumed by [`scripts/seed-staging-signing-keys.mjs`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/scripts/seed-staging-signing-keys.mjs), separate from runtime `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON`)*
- `NEXT_PUBLIC_EVIDENCE_API_READS=false` until Waves 1–4 pass **`SECURITY ACCEPTED`**.

### 3.4 Separate Ed25519 Signing Keys
- Generate dedicated Ed25519 keys purely for staging (`crypto.generateKeyPairSync("ed25519")` locally in an unlogged shell/keystore, **never** logged or committed).
- Seed staging `public.crypto_signing_keys` with:
  1. `staging-ed25519-2026-v1` (`status = 'active'`, matching `WORKFLOW_ATLAS_SIGNING_KEY_ID`).
  2. `staging-ed25519-rotated-test` (`status = 'rotated'`, `grace_until = <future>` for grace-window tests).
  3. `staging-ed25519-revoked-test` (`status = 'revoked'`, `revocation_reason = 'compromise'` for historical revocation failure tests).

### 3.5 Explicit Migration History Baseline
- **Step 0:** Apply [`supabase/migrations/20261227181308_create_evidence_events.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/supabase/migrations/20261227181308_create_evidence_events.sql) to staging so staging reproduces the exact starting baseline of `avpyrhawufdxgzbnqfhd` (`1` row in `supabase_migrations.schema_migrations`), OR document if starting clean. Matching `20261227181308` first proves that **Migrations 1–4** execute cleanly on top of the exact live baseline!
- **Steps 1–4:** Apply Migrations 1–4 sequentially from [`staging-migration-design.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/staging-migration-design.md) and [`f01-rls-remediation-report.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/avrl/f01-rls-remediation-report.md) (`F01`), and assert `supabase_migrations.schema_migrations` matches exact version numbers and statement counts.
- **Advisor Check:** Confirm `get_advisors(project_id: <staging>, type: "security")` returns **`0`** `ERROR`/`WARN`/`INFO` lints (explicit deny-all policy on internal `evidence_proof_idempotency_aliases` avoids `0008_rls_enabled_no_policy`).

### 3.6 Staging Seeded Auth Test Accounts (`LV-05` Matrix)
Create `6` synthetic test users in staging Supabase Auth via Admin API outside Git, verifying `/auth/v1/user` JWT payloads match `AD-04`:

| Alias | `app_metadata` | `user_metadata` | Required Test Coverage |
| --- | --- | --- | --- |
| `CANDIDATE_A` | `{"role": "candidate"}` | `{}` | Happy-path validate (`201`/`422`), ingest (`201`), atomic sign (`201`), replay (`200`), disclose (`201`) |
| `CANDIDATE_B` | `{"role": "candidate"}` | `{}` | Cross-candidate isolation: must get `404` on Candidate A IDs (`AD-05`) and `0` rows via RLS |
| `EMPLOYER_1` | `{"role": "employer"}` | `{}` | Authorized disclosed reads/verifies; `404` on unshared/revoked/expired disclosures; `403` on missing `disclosureId` or candidate routes |
| `EMPLOYER_2` | `{"role": "employer"}` | `{}` | Wrong-grantee employer isolation (`404`) |
| `REVIEWER_1` | `{"role": "reviewer"}` | `{}` | Allowed on standalone `POST /api/proofs/verify` (`200`); `403` on candidate/employer private routes |
| `SPOOF_UNASSIGNED` | `{"roles": ["candidate"]}` | `{"role": "candidate"}` | Validates `AD-04` retirement of `roles[]` & untrusted `user_metadata.role` -> must fail closed `403 FORBIDDEN` |

### 3.7 Staging RLS & Positive/Negative Test Coverage Matrix
Before staging can pass Wave 4, all checks below must run against the **real staging PostgREST / Auth / PostgreSQL endpoints** (no mocks):
1. `anon` requests against every `public.*` table and RPC return `401`/`403` or privilege error (`0` rows).
2. `CANDIDATE_A` vs `CANDIDATE_B` PostgREST & API isolation across `evidence_events`, `evidence_validation_results`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`.
3. Privileged staging test fixture inserts `1` synthetic legacy row (`candidate_id = NULL`, `actor_id = NULL`) via SQL trigger bypass/pre-migration fixture -> assert invisible to all `authenticated` JWTs (`404` via API) and rejected by `create_evidence_proof_atomic`.
4. `EMPLOYER_1` vs `EMPLOYER_2` grant lifecycle: active -> valid subset -> partial `evidence_ids` fail -> expired (`expires_at < now()`) fail -> revoked (`DELETE /api/disclosures/[id]`) immediate fail (`404`).
5. Trigger immutability test: `UPDATE` / `DELETE` via `service_role` on `proof_audit_events`, `evidence_validation_results`, and `evidence_events` fails with SQLSTATE `42501`.
6. Concurrency & conflict test: dual simultaneous `POST /api/proofs` with same `(candidate_id, payload)` yields `1` row; secondary alias `Idempotency-Key` reused with altered payload triggers `409 CONFLICT`.
7. **`A2` Actor Identity & Delegation Separation Tests:** Direct SQL confirms `public.evidence_events`, `evidence_validation_results`, and `evidence_proofs` permit `candidate_id <> actor_id` (`Delegated: candidate_id = CandA, actor_id = ActorB` visible via `CandA` JWT under `F01`), while `POST /api/evidence`, `POST /api/v1/evidence/validate`, `POST /api/proofs`, and all `F07` `SECURITY DEFINER` RPCs enforce MVP self-submission (`p_candidate_id = p_actor_id`, failing `403`/`42501` on mismatch or non-candidate role).
8. **`I1` & `L1` Cross-Table Idempotency & Advisory Lock Tests:** `POST /api/v1/evidence/validate` (`source_operation = 'validate'`) and `POST /api/evidence` (`source_operation = 'ingest'`) sharing the same UUID `Idempotency-Key` for `CandA` succeed without collision; `(CandA, K1)` replay returns `200`, mismatch returns `409`, and `(CandB, K1)` succeeds independently (`candidate_id`-scoped); concurrent `'validate:'`, `'ingest:'`, and `'proof:'` requests for `CandA` execute without cross-endpoint lock contention.

### 3.8 Staging Backup & Rollback Rehearsal Plan (`LV-10`)
1. Record baseline catalog & row counts before Migration 1.
2. Apply Migrations 1 -> 2 -> 3 -> 4 (`F01`) sequentially with full verification queries after each migration.
3. Rehearse explicit rollback script (`Rollback Migration 4 -> Rollback Migration 3 -> Rollback Migration 2 -> Rollback Migration 1` on staging with synthetic records purged only in staging rehearsal) and re-verify baseline parity (`20261227181308`), then re-apply Migrations 1 -> 2 -> 3 -> 4 (`F01`) cleanly.
4. Use these measured staging artifacts to define the target backup/recovery SLA and Pro-tier upgrade prerequisite before promoting any DDL to `avpyrhawufdxgzbnqfhd`.
