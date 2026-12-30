# INCURSION 2027 — Limited Live Staging Acceptance Preflight

**Prepared:** `2026-12-30` (`WorkFlow-Atlas`)  
**Target Staging Project:** `zmkgbhubdbhdmbcmykwy` (`https://zmkgbhubdbhdmbcmykwy.supabase.co`)  
**Prohibited Production Project:** `avpyrhawufdxgzbnqfhd` *(strictly isolated; untouched)*  
**Status:** **`CONDITIONAL GO — READY FOR MEMBER 1 LIVE EXECUTION AUTHORIZATION`** *(All local execution-safety blockers remediated; awaiting Member 1 sign-off before running `npm run test:staging:live` against `zmkgbhubdbhdmbcmykwy`.)*

---

## 1. Branch, HEAD & Working-Tree Status

- **Current branch:** `security/f01-rls-remediation`
- **Current `HEAD`:** `2116a76131a10e9496f7e087c58d38151fb51058`
- **`main` `HEAD`:** `6cf3a0acc28c0fe8f946f3ca3361e9dba5538098` *(unchanged)*
- **Files implementing Cycle 003 execution-safety & preflight remediation:**
  - `scripts/staging-target-guard.mjs` & `scripts/staging-target-guard.d.mts` — Positive allowlist (`zmkgbhubdbhdmbcmykwy` + canonical HTTPS origin), strict parent-env OS allowlist (`ALLOWED_PARENT_ENV_VARS`), pre-client guard (`createValidatedStagingClient`), `.env.staging.local` loader, and sanitized errors.
  - `scripts/issue-staging-ephemeral-jwts.mjs` & `scripts/issue-staging-ephemeral-jwts.d.mts` — Non-destructive staging Auth authenticator (`listUsers` two-phase check + `generateLink(magiclink)` + `verifyOtp(magiclink)`) exporting `STAGING_USER_ID_*` and `STAGING_JWT_*` solely in memory.
  - `scripts/run-live-staging-security.mjs` & `scripts/run-live-staging-security.d.mts` — CWD-independent runner resolving paths via `import.meta.url`, invoking `resolveStagingAuthSessions` into child env only, and launching `vitest run tests/live-staging-security.test.ts --bail 1` (`shell: false`).
  - `scripts/provision-staging-auth-users.mjs` & `scripts/seed-staging-signing-keys.mjs` — Refactored to reuse `staging-target-guard.mjs` and `import.meta.url`-anchored `.env.staging.local`.
  - `vitest.config.ts` & `package.json` — Disables Vite `.env`/`.env.local` loading (`envDir: false`) when `STAGING_LIVE_ACCEPTANCE === "1"`; adds `"test:staging:live": "node scripts/run-live-staging-security.mjs"`.
  - `tests/live-staging-security.test.ts` & `tests/helpers/live-staging-assertions.ts` — `beforeAll` / `beforeEach` positive target gating, `assertSelectDeniedOrEmpty` (`[]`/`null` with no error or `42501`), all 3 RPCs checked in Test 5, pre-generated `discId` inside `try ... finally` with observable `revokeAndVerifyDisclosure`, and explicit F05 `UNVERIFIED` retention.
  - `tests/staging-execution-safety.test.ts` — `11` unit and static-inspection tests verifying allowlists, pre-client validation blocking, non-destructive JWT helper, CWD independence, RLS read denial helper, observable disclosure revocation errors, and lifecycle ordering.
  - `LIMITED_STAGING_ACCEPTANCE_PREFLIGHT.md` & `STAGING_EXECUTION_SECURITY_AUDIT.md`.
- **Pre-existing Cycle 003 working-tree files:** `M docs/avrl/migration-acceptance.md`, `M tests/migrations-spec.test.ts`, `?? supabase/migrations/20261229060000_fix_crypto_signing_keys_key_id_check.sql`, `?? tests/crypto-signing-key-id-check.test.ts`.
- **Ignored env files (`.gitignore` `.env*`):** `.env.local` and `.env.staging.local` *(unmodified and untracked)*.

---

## 2. Exact Target-Validation & Authentication Order

1. **Runner initialization (`scripts/run-live-staging-security.mjs`):**
   - Resolves `repoRoot`, `.env.staging.local`, `tests/live-staging-security.test.ts`, and `vitest.mjs` from `import.meta.url` (independent of caller `process.cwd()`).
   - Loads `.env.staging.local` only (never touches `.env.local`).
   - Calls `buildIsolatedBaseStagingEnv(stagingFileEnv, process.env)`:
     - Fails immediately if any sensitive parent var references `avpyrhawufdxgzbnqfhd`.
     - Copies **only** `ALLOWED_PARENT_ENV_VARS` OS essentials (excluding `NODE_OPTIONS`, `DOTENV_*`, `VITE_*`, `VITEST_*`, `DATABASE_URL`, `POSTGRES_*`, and any `SUPABASE_*`/`STAGING_*` parent values).
     - Applies `.env.staging.local` config and executes `validateStagingTarget` + `validateRequiredStagingVars` (`STAGING_PROJECT_REF`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `WORKFLOW_ATLAS_SIGNING_KEY_ID`).
2. **Non-destructive in-memory JWT issuance (`scripts/issue-staging-ephemeral-jwts.mjs`):**
   - Re-validates `zmkgbhubdbhdmbcmykwy` and creates `adminClient` / `anonClient` exclusively via `createValidatedStagingClient`.
   - Verifies all `6` existing synthetic Auth accounts via `listUsers` (presence, email confirmation, exact role claims) **before** authenticating any account—zero `createUser`, `updateUserById`, `deleteUser`, or password-reset calls.
   - Calls `generateLink({ type: "magiclink", email })` (without `options.data`) + `verifyOtp({ token_hash, type: "magiclink" })`, validates JWT `sub` and `exp`, and injects `STAGING_USER_ID_*` and `STAGING_JWT_*` solely into the child `isolatedEnv` passed to `spawnSync`.
   - **Expiration & revocation limits:** JWTs follow staging Auth `exp` (reported non-secretly as `earliest_jwt_exp` Unix timestamp); `generateLink` updates GoTrue internal OTP/session state without modifying account roles/passwords/verification; PostgREST RLS validates JWT signatures and `exp` statelessly until expiration.
3. **Vitest config & suite gates (`vitest.config.ts` & `tests/live-staging-security.test.ts`):**
   - `vitest.config.ts` sets `envDir: false` when `STAGING_LIVE_ACCEPTANCE === "1"`.
   - Suite runs `validateStagingTarget` + `validateRequiredStagingVars` in `beforeAll`, re-validates in `beforeEach`, asserts allowlist in Test 1, and gates all clients (`makeAnonClient`, `makeServiceClient`) through `createValidatedStagingClient`.

---

## 3. Scope, Persistent Writes, Disclosure Safety & Exclusions

- **Included controls:** **F01** (RLS deny-by-default, `SPOOF_UNASSIGNED` `AD-04`, cross-candidate isolation, active disclosure grant/revocation, `PROOF_ACCESS_DENIED` concealment), **F02** (`anon` `42501` across all 8 tables, `authenticated` `42501` on all 3 RPCs & direct writes, `service_role` `SELECT`-only `42501` across all 5 RPC-written tables), **F04** + **F07** + **L1** (concurrent `ingest_validated_evidence_atomic` under advisory lock), **A2** (`create_evidence_validation_atomic` ownership check), **I1** (validate idempotency + proof alias reuse & `23505` conflict), and **Audit FK** integrity.
- **Explicit F05 Exclusion:** F05 proof lifecycle transitions (`active -> superseded -> revoked`) remain **UNVERIFIED** ([tests/live-staging-security.test.ts:395-397](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/tests/live-staging-security.test.ts#L395-L397)). App `/api/evidence*` HTTP `503` containment remains active.
- **Unavoidable persistent writes per full run (`8` synthetic rows; zero deletes):**
  - Test 4 (`L112-L180`): `1` immutable `evidence_validation_results` row (`source_operation = 'validate'`).
  - Test 6 (`L246-L568`): `1` `evidence_events` row (`evtId`), `1` `evidence_validation_results` row (`'ingest'`), `1` `evidence_proofs` row (`proofId`, `'active'`, format-valid synthetic signature `"A".repeat(86)`), `1` `evidence_proof_items` row, `1` `evidence_proof_idempotency_aliases` row, `1` `proof_audit_events` row (`PROOF_ACCESS_DENIED`), and `1` `evidence_disclosures` row (`discId`, created `'active'` at `L514` and revoked at `L549` / `finally` `L559-L566`).
- **Partial-failure risks mitigated:** All non-disclosure checks (`evtId`, isolation, proof/alias, all 12 `service_role` F02 denial checks, and `proof_audit_events`) complete **before** disclosure creation. `discId = randomUUID()` is generated beforehand and supplied to `INSERT` immediately inside `try ... finally`, where `revokeAndVerifyDisclosure` updates `status = "revoked"`, reads back the row, and fails loudly with `discId` if revocation cannot be confirmed (zero deletes). Abrupt process termination (`SIGKILL`/power loss) and network outages can still prevent `finally`-based revocation. Unrevoked earlier-stage rows (`validation_results`, `evidence_events`, `proofs`) remain isolated via unique `randomUUID()` IDs and `sha256Hex` digests.

---

## 4. Local Verification Results

- **`npm test` (`vitest run`):** `17` test files passed (`122` tests passed, including `11/11` in `tests/staging-execution-safety.test.ts` and `5/5` in `tests/migrations-spec.test.ts`), `1` file skipped (`tests/live-staging-security.test.ts`, `6` tests skipped because `STAGING_LIVE_ACCEPTANCE !== "1"`).
- **`npm run typecheck` (`tsc --noEmit`):** Exited `0`.
- **`git diff --check`:** Exited `0`.

---

## 5. Exact Authorized Execution Command & Final Recommendation

- **Command (runnable from `WorkFlow-Atlas/` or via `node WorkFlow-Atlas/scripts/run-live-staging-security.mjs` from any CWD):**
  ```powershell
  npm run test:staging:live
  ```
- **Recommendation: `CONDITIONAL GO`** — Local blocking execution-safety defects are closed and verified (`NO` production fallback, non-destructive in-memory JWT authentication, strict OS env allowlist, CWD-independent runner, hardened disclosure lifecycle). Execution remains gated on explicit **Member 1 authorization** to run `npm run test:staging:live` against staging `zmkgbhubdbhdmbcmykwy`.
