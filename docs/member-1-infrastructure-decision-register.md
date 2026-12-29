# Member 1 — Independent Infrastructure Decision Register

**Role:** Member 1 (Technical Lead, Integration Lead & Cryptographic Workstream Owner)  
**Audit Scope (Existing Repository Evidence Only):**
1. [`docs/infrastructure-takeover-audit.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/infrastructure-takeover-audit.md) (on `feature/crypto-integration` @ `fa5ba9fb33410f120e32ec533748014e0927a881`)
2. `docs/database-schema-review.md` (on `origin/feature/database-schema` / `takeover/database-schema` @ `569913126c0ca957b43ce39ab7508b0cc63effa3`)
3. [`docs/infrastructure-verification-plan.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/infrastructure-verification-plan.md) (on `feature/crypto-integration` @ `fa5ba9fb33410f120e32ec533748014e0927a881`; base 153-line version at `569913126c0ca957b43ce39ab7508b0cc63effa3`)
4. [`docs/security-integration-gate.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/security-integration-gate.md) (audited at `1074de9`, preserved on `feature/crypto-integration` @ `fa5ba9fb33410f120e32ec533748014e0927a881`)
5. [`docs/member-2-audit-reconciliation.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-2-audit-reconciliation.md) (on `feature/crypto-integration` @ `fa5ba9fb33410f120e32ec533748014e0927a881`, reconciling `origin/feature/evidence-validation` @ `11fd7b9453c693a78dc7538b0a5aef3b1e3b7c24`)

**Cross-Checked Code & Contract Refs:**
- `feature/crypto-integration`: `fa5ba9fb33410f120e32ec533748014e0927a881`
- Accepted Layer 1 crypto baseline (`WorkFlow-Atlas-crypto`): `85c19c4bfd3eae0b2a8e3e49763dde4e18485637`
- `origin/feature/database-schema` / `takeover/database-schema`: `569913126c0ca957b43ce39ab7508b0cc63effa3`
- `origin/feature/evidence-validation`: `11fd7b9453c693a78dc7538b0a5aef3b1e3b7c24`
- `origin/integration/frontend-reconciliation`: `ccd1fc6e2d007e8111c6c31bc232e4f4a2c26a5c`

**Governance & Verification Notice:**
- The proposed `docs/member-3-infrastructure-verification.md` (`M3-V01`–`M3-V17`) does not exist in this workspace, `origin/feature/database-schema` (`569913126c0ca957b43ce39ab7508b0cc63effa3`), or any reachable branch; nothing from that absent file is reconstructed here.
- **No live Supabase queries were executed in this audit.** All prior live-database assertions recorded in `docs/infrastructure-takeover-audit.md` and `docs/security-integration-gate.md` (table row counts, `relrowsecurity`, role grants, `pg_default_acl`, `pg_replication_slots`, `storage.buckets`, `auth.users`, security advisors) are strictly classified **`NOT VERIFIED`** (`NEEDS EVIDENCE`) until confirmed via authorized read-only queries.
- **Governance status:** Application code, SQL migrations, and frozen contracts are unchanged; **the merge prohibition remains in force**; **Member 2 remains implementation-paused** until Project Lead decisions and Member 3 schema/security sign-offs are recorded.

---

## Legend

- **Evidence status:**
  - `VERIFIED`: Directly confirmed in inspected repository source files, SQL files, configs, `.env.local` key names (values unread), or Git trees in this session.
  - `NOT VERIFIED`: Claimed about live Supabase state or untested runtime behavior; no authorized live queries or live E2E runs were executed in this session.
  - `PROPOSED`: Design recommendation, draft schema, or unapproved policy documented in repository specs/proposals without finalized cross-member sign-off.
- **Decision:**
  - `ACCEPTED`: Confirmed blocker or required engineering/contract control binding before live integration or merge.
  - `REJECTED`: Disproved, stale/already-remediated in current code, or invalid as an asserted blocker.
  - `NEEDS EVIDENCE`: Requires authorized live database queries, operational measurements, or isolated test execution before disposition.
  - `DEFERRED`: Legitimate architectural/operational topic intentionally postponed past MVP or conditional on non-active scope (e.g., binary storage uploads, multi-DB CDC backfill, KMS/HSM custody).

---

## 1. Master Infrastructure Decision Register (`M1-REG-01` – `M1-REG-22`)

### `M1-REG-01` — Base `evidence_events` Migration Lacks Ownership, Insertion Timestamp, Privilege Revocations, and RLS
- **Finding ID:** `M1-REG-01`
- **Source document and exact line references:**
  - `docs/infrastructure-takeover-audit.md`: lines `38–57`, `79`, `97–102`, `211–217`
  - `docs/security-integration-gate.md`: lines `15`, `39`, `94`, `113–116`
  - `5699131:docs/database-schema-review.md`: lines `15`, `21–32`, `85–87`, `104–108`
  - `docs/member-2-audit-reconciliation.md`: lines `173–182`, `277–286` (`R-12`, `R-20`)
  - Source verified: [`supabase/migrations/20261227181308_create_evidence_events.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/supabase/migrations/20261227181308_create_evidence_events.sql#L1-L14)
- **Technical issue:** The only migration in `supabase/migrations/` defines `public.evidence_events` without `candidate_id`, `actor_id`, `inserted_at`, `REVOKE ALL`, or `ENABLE ROW LEVEL SECURITY` / RLS policies, leaving the schema unable to isolate tenant ownership or track DB insertion order.
- **Evidence status:** `VERIFIED`
- **Severity:** `CRITICAL`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 3 (Database / RLS Owner) & Security Reviewer
- **Corrective action:** Author a new additive migration adding `candidate_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT`, `actor_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT`, `inserted_at timestamptz NOT NULL DEFAULT now()`, index `(candidate_id, timestamp DESC, id DESC)`, parity constraint `CHECK ((candidate_id IS NULL AND actor_id IS NULL) OR (candidate_id IS NOT NULL AND actor_id = candidate_id))`, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`, and candidate/disclosed-employer policies excluding `candidate_id IS NULL`. Do not mutate the historical `20261227181308` file if already applied (`M1-REG-02`).
- **Objective acceptance criteria:** New reviewed migration exists in `supabase/migrations/`; schema catalog confirms `candidate_id`, `actor_id`, `inserted_at`, composite index, `relrowsecurity = true`, and explicit candidate `SELECT`/`INSERT` policies (`candidate_id = (select auth.uid()) AND actor_id = (select auth.uid())`).
- **Dependencies:** `M1-REG-02`, `M1-REG-14`, Project Lead identity/retention sign-off.

---

### `M1-REG-02` — Live Supabase `public.evidence_events` Exposure, Role Grants, Permissive `pg_default_acl`, and Catalog Inventory
- **Finding ID:** `M1-REG-02`
- **Source document and exact line references:**
  - `docs/infrastructure-takeover-audit.md`: lines `33–70`, `97–105`, `241`, `246`
  - `docs/security-integration-gate.md`: lines `15–16`, `35–48`, `94`, `96`
  - `docs/member-2-audit-reconciliation.md`: lines `176`, `202`, `277–286` (`R-12`, `R-14`, `R-20`)
  - Live evidence added `2026-12-29T16:43Z`: [`docs/member-1-live-infrastructure-acceptance.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-live-infrastructure-acceptance.md) (`LV-01`–`LV-09`)
- **Technical issue:** Authorized read-only queries on project `avpyrhawufdxgzbnqfhd` (`PostgreSQL 17.12`, `2026-12-29T16:43Z`) confirmed `public.evidence_events` has `0` live rows (with `n_tup_ins = 5`, `n_tup_del = 5`, `n_dead_tup = 5` prior mutations), `relrowsecurity = false`, `relforcerowsecurity = false`, `0` RLS policies, critical advisor error `0013_rls_disabled_in_public`, `SELECT`/`INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`/`REFERENCES`/`TRIGGER` granted to `anon` and `authenticated`, permissive `pg_default_acl` in `public` (`postgres` and `supabase_admin`) auto-granting `arwdDxtm` on tables, `X` on functions, and `rwU` on sequences to `anon`/`authenticated`, `0` rows in `auth.users` and `storage.buckets`, `0` functions in `public`, `1` entry in `schema_migrations` (`20261227181308`), and `wal_level = logical` with `0` replication slots. (Single-writer exclusivity remains unverified under `LV-07` due to prior `5` inserts/deletes and open `anon` writes.)
- **Evidence status:** `VERIFIED` *(updated from `NOT VERIFIED` via authorized read-only `supabase_mcp` inspection at `2026-12-29T16:43Z`)*
- **Severity:** `CRITICAL`
- **Decision:** `ACCEPTED` *(confirmed live `CRITICAL` blocker; upgraded from `NEEDS EVIDENCE`)*
- **Responsible member:** Member 3 & Database Operations (with Security Reviewer)
- **Corrective action:** Enforce a write barrier, re-verify `count(*) = 0`, apply `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ... FROM PUBLIC, anon, authenticated` alongside `M1-REG-01` remediation, and verify `0` `rls_disabled_in_public` advisor errors and `0` `anon` privileges. Keep `NEXT_PUBLIC_EVIDENCE_API_READS=false` until verified fixed.
- **Objective acceptance criteria:** Post-migration read-only queries show `0` `rls_disabled_in_public` advisor errors, `0` privileges for `anon` across `public` tables/functions/sequences, and restricted `pg_default_acl`.
- **Dependencies:** Gates `M1-REG-01`, `M1-REG-04`, `M1-REG-15`; see [`docs/member-1-live-infrastructure-acceptance.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-live-infrastructure-acceptance.md).

---

### `M1-REG-03` — Unauthenticated Evidence API Endpoints Using `SUPABASE_SERVICE_ROLE_KEY` (RLS Bypass)
- **Finding ID:** `M1-REG-03`
- **Source document and exact line references:**
  - `docs/infrastructure-takeover-audit.md`: lines `107–109`, `201`, `245`
  - `docs/security-integration-gate.md`: lines `14`, `22–34`, `95`, `130–133`
  - Source verified: [`app/api/evidence/route.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/route.ts#L1-L7), [`app/api/evidence/[id]/route.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/%5Bid%5D/route.ts#L1-L10), [`lib/evidence/handlers.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts#L22-L63), [`lib/evidence/repository.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/repository.ts#L24-L62), [`lib/supabase/server.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/server.ts#L34-L45)
- **Technical issue:** `GET /api/evidence`, `POST /api/evidence`, and `GET /api/evidence/[id]` accept anonymous requests without Bearer JWT verification, perform no role/ownership/disclosure scoping, return rows regardless of missing ownership, and call `getSupabaseClient()` configured with `SUPABASE_SERVICE_ROLE_KEY`, bypassing PostgreSQL RLS unconditionally even after `M1-REG-01` lands.
- **Evidence status:** `VERIFIED`
- **Severity:** `CRITICAL`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 1 (with Member 3 schema & Member 4 client coordination)
- **Corrective action:** Implement [`docs/evidence-api-security-remediation-plan.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/evidence-api-security-remediation-plan.md): authenticate via `SupabaseBearerAuthenticator`, restrict writes to `actor.role === "candidate"` (`candidate_id = actor_id = actor.userId`), enforce user-scoped Supabase clients (`SUPABASE_ANON_KEY` + user Bearer token) so DB RLS governs candidate/disclosed-employer queries, reject `candidate_id IS NULL` legacy rows fail-closed, and align `401`/`403`/`503` error codes.
- **Objective acceptance criteria:** Unauthenticated requests return `401` (or `503` if auth config absent); Candidate A receives `403` on mismatched `?candidateId=` or unauthorized writes and never sees Candidate B or `candidate_id IS NULL` rows; Employer requires a valid active `disclosureId` and receives `403` on unshared/revoked/expired rows; pagination `total` matches scoped predicates.
- **Dependencies:** `M1-REG-01`, `M1-REG-04`, `M1-REG-10`, `M1-REG-11`, `M1-REG-14`, `M1-REG-21`.

---

### `M1-REG-04` — Required Proof, Key-Registry, Disclosure, Audit, and Validation Tables and Atomic RPC Absent from `supabase/migrations/`
- **Finding ID:** `M1-REG-04`
- **Source document and exact line references:**
  - `docs/infrastructure-takeover-audit.md`: lines `77–92`, `198–199`, `218–224`
  - `docs/security-integration-gate.md`: lines `16`, `48`, `97`, `117–123`
  - `docs/member-2-audit-reconciliation.md`: lines `173–182` (`R-12`)
  - Source verified: [`supabase/migrations/`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/supabase/migrations/20261227181308_create_evidence_events.sql) (only `.gitkeep` + `20261227181308`), [`docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql#L1-L409), `11fd7b9:docs/evidence_validation_results.migration.sql:1-41`
- **Technical issue:** Active migrations do not define `crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`, `evidence_validation_results`, or `public.create_evidence_proof_atomic(...)`. Both the atomic proof SQL and Member 2's validation SQL exist only as unapproved proposals outside `supabase/migrations/`.
- **Evidence status:** `VERIFIED`
- **Severity:** `HIGH`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 3 (migrations) & Member 1 / Member 2 (contracts)
- **Corrective action:** After resolving `M1-REG-08`, `M1-REG-09`, and `M1-REG-18`, promote hardened proof/key/disclosure/audit DDL and reconciled validation DDL into ordered migrations under `supabase/migrations/` and apply through the approved migration workflow after `M1-REG-01`.
- **Objective acceptance criteria:** Ordered migrations exist in `supabase/migrations/` with explicit `REVOKE ALL FROM PUBLIC, anon, authenticated`, `ENABLE ROW LEVEL SECURITY`, verified rollback guidance, and zero security advisor errors upon staging execution.
- **Dependencies:** `M1-REG-01`, `M1-REG-02`, `M1-REG-08`, `M1-REG-09`, `M1-REG-18`.

---

### `M1-REG-05` — Stale `security-integration-gate.md` Claim: `CompositeKeyResolver` Env-Before-DB Precedence Flaw
- **Finding ID:** `M1-REG-05`
- **Source document and exact line references:**
  - `docs/security-integration-gate.md`: lines `58`, `98`, `134–135` (audited at `1074de9`)
  - Source verified: [`lib/proof/runtime.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts#L43-L69), [`lib/supabase/crypto-adapters.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts#L144-L199)
- **Technical issue:** `security-integration-gate.md` flagged that `buildRuntimeKeyResolver` used `CompositeKeyResolver([envResolver, SupabaseKeyResolver])`, allowing stale `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON` entries to mask revoked/rotated keys in Supabase. Direct inspection of current `feature/crypto-integration` (`fa5ba9f`, via commit `bb55e84`) confirms `buildRuntimeKeyResolver` now constructs `AuthoritativeKeyResolver({ primary: options.dbResolver, fallback: envResolver ?? undefined, allowFallbackWhenPrimaryMissing: false })`, where DB state is strictly authoritative and DB errors fail closed. (Only the unused `CompositeKeyResolver` utility class at `lib/supabase/crypto-adapters.ts:201-214` remains in code.)
- **Evidence status:** `VERIFIED`
- **Severity:** `LOW`
- **Decision:** `REJECTED`
- **Responsible member:** Member 1
- **Corrective action:** Close as remediated (`bb55e84`); optionally deprecate or remove unused `CompositeKeyResolver` export (`lib/supabase/crypto-adapters.ts:201-214`) during cleanup so it cannot be miswired later. Also verify in live DB tests (`M1-REG-22`) that a `revoked` DB row overrides any matching env key.
- **Objective acceptance criteria:** `buildRuntimeKeyResolver` retains `AuthoritativeKeyResolver` with `allowFallbackWhenPrimaryMissing: false`, and live/unit tests confirm DB `revoked` status beats active env JSON for identical `keyId`.
- **Dependencies:** `M1-REG-04`, `M1-REG-22` (for live DB test verification).

---

### `M1-REG-06` — Stale `security-integration-gate.md` Claim: `listForSharedEvidence` Missing Empty-`evidence_ids` PostgREST Filter
- **Finding ID:** `M1-REG-06`
- **Source document and exact line references:**
  - `docs/security-integration-gate.md`: lines `69`, `105`, `137`
  - Source verified: [`lib/supabase/crypto-adapters.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts#L381-L433)
- **Technical issue:** `security-integration-gate.md` reported `listForSharedEvidence` relied solely on a DB `cardinality(evidence_ids) >= 1` constraint and lacked an explicit PostgREST `.not("evidence_ids", "eq", "{}")` filter. Inspection confirms both the main query (`line 392`) and fallback count query (`line 404`) in `lib/supabase/crypto-adapters.ts` already include `.not("evidence_ids", "eq", "{}")` plus post-query filtering (`line 419`).
- **Evidence status:** `VERIFIED`
- **Severity:** `LOW`
- **Decision:** `REJECTED`
- **Responsible member:** Member 1 & Member 3
- **Corrective action:** Close as already mitigated in application code; retain `CHECK (cardinality(evidence_ids) BETWEEN 1 AND 1000)` in the database DDL (`20261229000000_atomic_proof_persistence.sql:88`) as defense-in-depth so `pagination.total` cannot drift.
- **Objective acceptance criteria:** Both `.not("evidence_ids", "eq", "{}")` filters remain intact alongside the SQL `cardinality` constraint.
- **Dependencies:** `M1-REG-04`.

---

### `M1-REG-07` — Runtime Proof Handlers Still Instantiate Non-Atomic `SupabaseProofRepository` Instead of `SupabaseAtomicProofRepository`
- **Finding ID:** `M1-REG-07`
- **Source document and exact line references:**
  - `docs/infrastructure-takeover-audit.md`: lines `135–136`, `201`
  - `docs/security-integration-gate.md`: lines `67`, `100`, `136–137`
  - Source verified: [`lib/proof/runtime.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts#L118), [`lib/supabase/crypto-adapters.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts#L302-L360), [`lib/supabase/crypto-adapters.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts#L442-L502)
- **Technical issue:** Although `SupabaseAtomicProofRepository` (`lib/supabase/crypto-adapters.ts:450-502`) was implemented in `bb55e84`, `createRuntimeProofHandlers` (`lib/proof/runtime.ts:118`) still instantiates `new SupabaseProofRepository(client)`, which executes two separate PostgREST HTTP requests (`evidence_proofs` then `evidence_proof_items`) and can leave an orphaned proof row without relational items on crash/network failure between calls.
- **Evidence status:** `VERIFIED`
- **Severity:** `HIGH`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 1 (with Member 3 RPC migration)
- **Corrective action:** Switch `lib/proof/runtime.ts:118` from `SupabaseProofRepository` to `SupabaseAtomicProofRepository` in lockstep with migrating `public.create_evidence_proof_atomic(...)` (`M1-REG-04`, `M1-REG-08`).
- **Objective acceptance criteria:** `createRuntimeProofHandlers` uses `SupabaseAtomicProofRepository`; live/integration test inducing an item-insert failure rolls back both `evidence_proofs` and `evidence_proof_items` (`0` orphan rows).
- **Dependencies:** `M1-REG-04`, `M1-REG-08`.

---

### `M1-REG-08` — Proposed `create_evidence_proof_atomic` Cross-Table Dependency, Dual-`Idempotency-Key` Alias Gap, and RPC Error Mapping
- **Finding ID:** `M1-REG-08`
- **Source document and exact line references:**
  - `docs/infrastructure-takeover-audit.md`: lines `133–134`, `137–138`, `249`
  - `docs/security-integration-gate.md`: line `103` (partial index `evidence_proofs_active_digest_uidx` was subsequently added in proposal SQL)
  - Source verified: [`docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql#L101-L103), [`20261229000000_atomic_proof_persistence.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql#L298-L370), [`lib/supabase/crypto-adapters.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts#L476-L481)
- **Technical issue:** Three defects affect the staged atomic RPC and its adapter:
  1. `create_evidence_proof_atomic` checks `e.candidate_id is not null and e.candidate_id = p_candidate_id` (`sql:331-335`); promoting it before `M1-REG-01` adds `candidate_id` will break at execution/compile time.
  2. When `p_reuse_active_by_digest = true`, step 3 (`sql:346-367`) returns an existing active proof under a new `p_idempotency_key` (`idempotent_replay = true`) without recording an alias for that second `idempotency_key`; reusing that second key later with a *different* `request_digest` will fail to raise `IDEMPOTENCY_CONFLICT` and instead mint/replay erroneously.
  3. `SupabaseAtomicProofRepository.createProof` (`crypto-adapters.ts:476-481`) only maps `23505` / `IDEMPOTENCY_CONFLICT` to `ProofIdempotencyConflictError`, turning `42501` (`CANDIDATE_OWNERSHIP_REQUIRED`, `EVIDENCE_OWNERSHIP_OR_EXISTENCE_FAILED`, `SIGNING_KEY_NOT_ACTIVE`) and `22023` (`INVALID_EVIDENCE_IDS_LENGTH`, `DUPLICATE_EVIDENCE_IDS`) into generic `Error("Atomic proof persistence failed")` -> `503 SERVICE_UNAVAILABLE` if invoked outside orchestrator pre-checks.
- **Evidence status:** `VERIFIED`
- **Severity:** `HIGH`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 3 (RPC DDL) & Member 1 (adapter error mapping & replay policy)
- **Corrective action:** Sequence atomic RPC migration strictly after `M1-REG-01`; either persist an `(candidate_id, idempotency_key) -> proof_id, request_digest` alias row during step 3 digest reuse or return the existing row strictly on exact `idempotency_key` / explicit digest-reuse contract; map SQLSTATE `42501` and `22023` explicitly in `SupabaseAtomicProofRepository` to domain `FORBIDDEN` / `SIGNING_UNAVAILABLE` / `INVALID_REQUEST` errors.
- **Objective acceptance criteria:** Sending `(key1, digestA)` -> `(key2, digestA)` -> `(key2, digestB)` deterministically detects conflict (`409`); `42501`/`22023` RPC exceptions map cleanly without leaking SQL; `pg_advisory_xact_lock` + `evidence_proofs_active_digest_uidx` limit parallel duplicate requests to `1` active proof row.
- **Dependencies:** `M1-REG-01`, `M1-REG-04`, `M1-REG-07`.

---

### `M1-REG-09` — Staged Atomic Migration Lacks `proof_audit_events` Immutability Trigger and `evidence_disclosures` Integrity Constraints
- **Finding ID:** `M1-REG-09`
- **Source document and exact line references:**
  - `docs/infrastructure-takeover-audit.md`: lines `84–85`, `198`, `219–221`, `247`
  - `docs/security-integration-gate.md`: line `121`
  - Source verified: [`docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql#L118-L130), [`20261229000000_atomic_proof_persistence.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql#L194-L230)
- **Technical issue:** In `20261229000000_atomic_proof_persistence.sql`:
  1. `evidence_disclosures` (`sql:118-130`) omits `CHECK (candidate_id <> grantee_id)`, `CHECK (expires_at IS NULL OR expires_at > created_at)`, `CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))`, and duplicate/existence validation across `evidence_ids uuid[]` (Postgres arrays cannot enforce element-level foreign keys).
  2. `proof_audit_events` (`sql:194-230`) grants `ALL` to `service_role` (`sql:222`) with no `BEFORE UPDATE OR DELETE` trigger blocking mutations by `service_role` or table owner bugs.
- **Evidence status:** `VERIFIED`
- **Severity:** `HIGH`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 3 (with Member 1 & Security Reviewer)
- **Corrective action:** Before promoting `20261229000000_atomic_proof_persistence.sql` to `supabase/migrations/`, add all missing `CHECK` invariants (plus duplicate/ownership trigger or relational disclosure-items join table if required) on `evidence_disclosures`, revoke `UPDATE`/`DELETE`/`TRUNCATE` from `service_role` where compatible, and add an explicit `BEFORE UPDATE OR DELETE` immutability trigger raising `42501` on `proof_audit_events`.
- **Objective acceptance criteria:** Self-disclosures (`candidate_id = grantee_id`), mismatched `status='revoked'`/`revoked_at`, and inverted `expires_at <= created_at` fail DB constraints; `UPDATE` and `DELETE` on `proof_audit_events` fail even under `service_role`.
- **Dependencies:** `M1-REG-04`, `M1-REG-12`.

---

### `M1-REG-10` — Missing Runtime Auth and Server Signing Environment Variables (`SUPABASE_ANON_KEY`, Signing Keys)
- **Finding ID:** `M1-REG-10`
- **Source document and exact line references:**
  - `docs/infrastructure-takeover-audit.md`: lines `71–73`, `200`, `234`
  - `docs/security-integration-gate.md`: lines `17`, `61`, `99`, `149`
  - Source verified: `.env.local` key names only (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` present; `SUPABASE_ANON_KEY`, `WORKFLOW_ATLAS_SIGNING_KEY_ID`, `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`, `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON` absent), [`.env.example`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/.env.example#L1-L10), [`lib/auth/authenticator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts#L126-L136), [`lib/crypto/signing-boundary.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/signing-boundary.ts#L219-L249)
- **Technical issue:** Runtime `.env.local` omits `SUPABASE_ANON_KEY`, `WORKFLOW_ATLAS_SIGNING_KEY_ID`, `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`, and `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON`. Consequently, `createEnvAuthenticator` and `createEnvSigningBoundary` fail closed (`503 AUTH_UNAVAILABLE` / `503 SIGNING_UNAVAILABLE`) against any live request, and no user-scoped Supabase PostgREST client (`SUPABASE_ANON_KEY` + user JWT) can initialize.
- **Evidence status:** `VERIFIED`
- **Severity:** `HIGH`
- **Decision:** `ACCEPTED`
- **Responsible member:** Infrastructure / Ops & Project Owner (with Member 1 & Member 3)
- **Corrective action:** Provision `SUPABASE_ANON_KEY`, server-only Ed25519 signing key material (`WORKFLOW_ATLAS_SIGNING_KEY_ID`, `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`), matching active SPKI public key row in `public.crypto_signing_keys`, and test Auth principals (`candidate`, `employer`, `reviewer`) with server-controlled `app_metadata.role` outside Git/chat.
- **Objective acceptance criteria:** Server environment contains required non-empty non-`NEXT_PUBLIC_*` signing and auth keys; `POST /api/proofs`, `GET /api/crypto/keys/[keyId]`, and user-scoped DB reads pass isolated E2E tests; `.next/static` bundle scan confirms zero leakage.
- **Dependencies:** `M1-REG-04` (`crypto_signing_keys`), `M1-REG-11`.

---

### `M1-REG-11` — `resolveServerRole` Defaults Missing/Unknown `app_metadata.role` to `"candidate"` & Member 2 Multi-Role / UUID Auth Gaps
- **Finding ID:** `M1-REG-11`
- **Source document and exact line references:**
  - `docs/member-2-audit-reconciliation.md`: lines `132–143` (`R-09`)
  - `docs/security-integration-gate.md`: line `76` (`app_metadata.role` provisioning)
  - Source verified: [`lib/auth/authenticator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts#L8-L19), `11fd7b9:lib/validation/supabase.ts:25-31`, `11fd7b9:lib/validation/http.ts:33,140`
- **Technical issue:**
  1. In Member 1's `SupabaseBearerAuthenticator.resolveServerRole` (`lib/auth/authenticator.ts:13-19`), any authenticated Supabase account lacking `app_metadata.role` or holding an unrecognized role string silently defaults to `"candidate"`.
  2. In Member 2's `SupabaseValidationAuthenticator` (`11fd7b9:lib/validation/supabase.ts:25-31`), `user.id` is checked only as `typeof === "string"` (no UUID validation before `actor_id uuid` insertion), and `appMetadata.roles.find(item => typeof item === "string")` makes authorization order-dependent (`["reviewer", "candidate"]` denied vs `["candidate", "reviewer"]` allowed).
- **Evidence status:** `VERIFIED`
- **Severity:** `HIGH`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 1 (role contract & `authenticator.ts`) & Member 2 (`SupabaseValidationAuthenticator`)
- **Corrective action:** Freeze singular server-controlled `app_metadata.role` (`"candidate" | "employer" | "reviewer"`) or explicit multi-role precedence policy; remove the default-to-`"candidate"` fallback in `lib/auth/authenticator.ts:18` so missing/invalid roles fail closed (`403 FORBIDDEN`) once test users carry explicit `app_metadata.role` claims; enforce `z.uuid()` on `user.id` across both authenticators.
- **Objective acceptance criteria:** Authenticated users with missing, unknown, or `user_metadata`-spoofed roles receive `403 FORBIDDEN` on candidate/employer routes; non-UUID `user.id` payloads fail before DB persistence; tests cover singular and ordered role-array claims per approved contract.
- **Dependencies:** `M1-REG-10`, Project Lead role-claim policy approval.

---

### `M1-REG-12` — Missing Disclosure CRUD / Employer-Read / Reviewer Endpoints & Synchronous Audit Failure Masking `403`/`404`
- **Finding ID:** `M1-REG-12`
- **Source document and exact line references:**
  - `docs/infrastructure-takeover-audit.md`: lines `201`, `238–239`
  - `docs/security-integration-gate.md`: lines `72`, `101`, `106`, `138–140`
  - Source verified: `app/api/` directory tree (zero `/api/disclosures*` or `/api/reviewer*` routes), [`lib/proof/orchestrator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L155-L238), [`lib/proof/handlers.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/handlers.ts#L84-L89)
- **Technical issue:**
  1. `SupabaseDisclosureRepository` and `createDisclosureAuthorizationService` only *read* `evidence_disclosures`; no candidate disclosure creation/listing/revocation routes (`POST/GET/DELETE /api/disclosures*`) or reviewer authorization routes exist.
  2. `ProofOrchestrationService` awaits `auditRepository.record(...)` before throwing `ProofOrchestrationError(403/404)` (`orchestrator.ts:165-238`). Until `proof_audit_events` is migrated, denied requests fail in `auditRepository.record` and surface as `503 SERVICE_UNAVAILABLE` rather than `403`/`404`.
- **Evidence status:** `VERIFIED`
- **Severity:** `HIGH`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 1, Member 3 & Member 4
- **Corrective action:** Deploy `proof_audit_events` + `evidence_disclosures` in `M1-REG-04`; implement authenticated candidate disclosure CRUD (`POST`/`GET`/`DELETE /api/disclosures*`) and decide whether employer evidence reads stay at `GET /api/evidence?disclosureId=...` or move to `GET /api/disclosures/[id]/evidence`; define reviewer access scope explicitly before creating `/api/reviewer*`.
- **Objective acceptance criteria:** Candidate can create, list, and revoke `evidence_disclosures` with real JWTs; employer can read only disclosed evidence/proofs; `403`/`404` denials record persisted `proof_audit_events` rows and return exact `403`/`404` status codes.
- **Dependencies:** `M1-REG-04`, `M1-REG-09`, `M1-REG-11`, Project Lead route decision.

---

### `M1-REG-13` — Post-MVP Operational Hardening: KMS/HSM Key Custody, `server-only` Package Guard, Key-Endpoint Rate Limiting, and Org-Scoped Disclosures
- **Finding ID:** `M1-REG-13`
- **Source document and exact line references:**
  - `docs/security-integration-gate.md`: lines `54`, `59`, `71`, `84`, `104`, `107`, `141`, `143`
  - `docs/infrastructure-takeover-audit.md`: lines `147–148`, `239`
  - [`docs/server-only-evaluation.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/server-only-evaluation.md#L1-L27)
  - Source verified: [`lib/crypto/signing-boundary.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/signing-boundary.ts#L219-L249), [`app/api/crypto/keys/[keyId]/route.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/crypto/keys/%5BkeyId%5D/route.ts#L1-L12), [`package.json`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/package.json#L13-L27), [`20261229000000_atomic_proof_persistence.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql#L121)
- **Technical issue:** Four operational improvements do not block isolated Phase 2 schema/API verification but affect production hardening:
  1. `createEnvSigningBoundary` stores one PKCS#8 private key in process env without external KMS/HSM custody.
  2. `server-only` npm package is absent (evaluated in `docs/server-only-evaluation.md`: adding it now breaks Vitest and Member 2/4 `node --test` unless `react-server` resolve conditions are unified).
  3. `GET /api/crypto/keys/[keyId]` is intentionally public for verifiers without caching/rate limiting.
  4. `evidence_disclosures.grantee_id` assumes 1:1 `auth.users(id)` rather than multi-reviewer organization membership.
- **Evidence status:** `VERIFIED`
- **Severity:** `MEDIUM`
- **Decision:** `DEFERRED`
- **Responsible member:** Member 1 & Infrastructure / Ops
- **Corrective action:** Keep `createIsolatedEd25519SigningBoundary` closure isolation + `assertServerOnlyExecution` + `.next/static` bundle scan for MVP; adopt `import "server-only"` after all branches unify on Vitest (`M1-REG-21`); schedule KMS/HSM adapter, key-endpoint rate limit/cache headers, and organization-membership indirection only if required for post-MVP scale/multi-reviewer orgs.
- **Objective acceptance criteria:** Documented security exceptions/deferrals signed off by Project Lead; zero server secrets in `.next/static`; if/when `server-only` is added, `npm test` and `npm run build` pass cleanly.
- **Dependencies:** `M1-REG-21` (for `server-only` runner alignment); Project Lead scope prioritization.

---

### `M1-REG-14` — Candidate `?candidateId=` Filter vs Self-Scoped Reads, `INSERT` Parity, and `ON DELETE RESTRICT` Policy
- **Finding ID:** `M1-REG-14`
- **Source document and exact line references:**
  - `5699131:docs/database-schema-review.md`: lines `21–46`, `114`, `140–145`
  - `docs/infrastructure-takeover-audit.md`: lines `80`, `111–115`, `147–148`, `212–217`
  - [`docs/evidence-api-security-remediation-plan.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/evidence-api-security-remediation-plan.md#L36-L57)
- **Technical issue:** Member 3's register (§3) proposed an optional `?candidateId=` query filter alongside unfiltered listing when omitted, whereas the Evidence API security remediation requires candidate reads to scope strictly to `actor.userId` (`403` on cross-candidate `?candidateId=`) and employer reads to require an authorized `disclosureId` (never unfiltered). Member 3's register (§2) also left `ON DELETE RESTRICT` retention/deletion behavior and `candidate_id = actor_id` self-submission enforcement open for team approval.
- **Evidence status:** `PROPOSED`
- **Severity:** `HIGH`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 1 (Project Lead), Member 3 & Data Owner
- **Corrective action:** Lock the security-scoped model: self-submission only (`candidate_id = actor_id = actor.userId`), `ON DELETE RESTRICT` on `auth.users(id)` and `evidence_events(id)` references, `NULL` ownership permanently excluded from candidate/employer API & proof flows, optional `?candidateId=` permitted only when equal to `actor.userId` (`403` otherwise), and identical `candidate_id` / disclosure predicates applied across list query, exact count, and `PGRST103` fallback count.
- **Objective acceptance criteria:** Project Lead records sign-off on ownership/delegation/retention and `?candidateId=` rejection rules; repository tests verify page, `pagination.total`, and `PGRST103` empty-page totals match scoped counts.
- **Dependencies:** `M1-REG-01`, `M1-REG-03`, `M1-REG-12`.

---

### `M1-REG-15` — Logical-Replication Snapshot, 7-Day (`604,800 s`) Spool Retention, and CDC Backfill Protocol vs Single-DB Transactional DDL
- **Finding ID:** `M1-REG-15`
- **Source document and exact line references:**
  - `5699131:docs/database-schema-review.md`: lines `83–102`, `118`, `130–137`, `181–234`
  - `docs/infrastructure-verification-plan.md`: lines `20–104`, `126–175`
  - `docs/infrastructure-takeover-audit.md`: lines `155–179`, `248`
  - `docs/member-2-audit-reconciliation.md`: lines `277–299` (`R-20`, `R-21`)
- **Technical issue:** Member 3's verification plan (§§2–6, 8–9) and register (§§6, 9.1, 10) require logical-replication snapshot pairing, a durable change-capture spool, 7-day (`604,800 s`) deletion-marker retention, and dual-writer cutover/rollback machinery to backfill populated legacy rows concurrently. `docs/infrastructure-takeover-audit.md` noted that if `public.evidence_events` has `0` rows and Next.js is the sole writer, creating idle replication slots risks WAL exhaustion for zero benefit and single-DB transactional DDL (`BEGIN ... COMMIT`) suffices. However, the `0`-row / `0`-slot live database state is `NOT VERIFIED` here (`M1-REG-02`).
- **Evidence status:** `PROPOSED`
- **Severity:** `MEDIUM`
- **Decision:** `DEFERRED`
- **Responsible member:** Member 3 & Migration / Ops Owner
- **Corrective action:** First verify via authorized live DB queries (`M1-REG-02`) that `public.evidence_events` has `0` rows and zero external writers. If confirmed empty/single-writer, defer §§2–6 CDC/7-day spool infrastructure and execute transactional single-DB DDL migrations (`BEGIN ... COMMIT`) with tested DDL forward + rollback scripts (§8) and DB RLS/RPC failure tests (`M1-REG-22`). If any populated unowned legacy dataset is introduced prior to cutover, activate Member 3's snapshot + write-pause / CDC backfill gate (`database-schema-review.md` §10).
- **Objective acceptance criteria:** Live row count and writer inventory confirmed (`M1-REG-02`); rollback SQL and cutover barrier procedure rehearsed in staging without unmonitored replication slots left open.
- **Dependencies:** `M1-REG-02`, `M1-REG-22`.

---

### `M1-REG-16` — Storage Bucket Provisioning, `evidence_files`, `file_removal_jobs`, Shared-File Ownership, Supersession, and Object Deletion Gate (§7 & §11)
- **Finding ID:** `M1-REG-16`
- **Source document and exact line references:**
  - `5699131:docs/database-schema-review.md`: lines `48–67`, `147–169`, `236–260`
  - `docs/infrastructure-verification-plan.md`: lines `106–124`, `167–170`
  - `docs/infrastructure-takeover-audit.md`: lines `117–128`, `176`, `181–187`, `203`, `225–227`, `240`
  - `docs/security-integration-gate.md`: lines `47`, `86`, `124`
  - `docs/member-2-audit-reconciliation.md`: lines `262–273` (`R-19`)
  - Source verified: [`supabase/migrations/20261227181308_create_evidence_events.sql`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/supabase/migrations/20261227181308_create_evidence_events.sql#L10), `11fd7b9:docs/evidence_validation_results.migration.sql:39`, `11fd7b9:lib/validation/supabase.ts:58`
- **Technical issue:** Current code persists only plain `evidence_reference` text (`1..2048` chars) and validation metadata (`issues`, `evidence_reference`), discarding uploaded bytes without hashing or storing objects (`evidence_validation_results.migration.sql:39`). No `evidence_files` or `file_removal_jobs` SQL DDL exists, live `storage.buckets` state is `NOT VERIFIED`, and Member 3's register leaves single-owner vs shared-file cardinality, replacement supersession, removal retry state machines, and §7 version-checked / non-reused-key deletion verification unresolved.
- **Evidence status:** `PROPOSED`
- **Severity:** `MEDIUM`
- **Decision:** `DEFERRED`
- **Responsible member:** Data Owner, Storage Ops, Member 3 & Member 1 (with Member 2 for validation attempt links)
- **Corrective action:** Confirm explicitly whether MVP stays metadata-only (`evidenceReference` text + in-request file metadata/signature checks without object storage). While metadata-only, keep file bytes unstored and clearly documented as non-durable (`R-19`), and defer `evidence_files` / `file_removal_jobs` / `storage.buckets` migration. Before enabling binary uploads or object deletion, require Member 3 + Data Owner approval of 1:many single ownership (`UNIQUE (bucket_id, object_key)` with immutable UUID object paths), `ON DELETE RESTRICT`, server byte SHA-256 + magic-byte checks, `file_removal_jobs` state machine + §7/§9 deletion-ambiguity rehearsal, and `evidenceSchemaVersion = 2` if file hashes enter signed proofs.
- **Objective acceptance criteria:** Project Lead records MVP metadata-only vs binary upload decision; if binary uploads are later enabled, private bucket RLS, `evidence_files`, `file_removal_jobs`, and §7/§9 isolated failure rehearsals (`abandoned removal job`, `concurrent replacement`) pass before release.
- **Dependencies:** Project Lead MVP scope lock; `M1-REG-02`, `M1-REG-18`, `M1-REG-22`.

---

### `M1-REG-17` — Member 2 Validation Boundary Violations vs Frozen Member 1 & DB Contracts (`R-02`–`R-06`, `R-08`, `R-15`, `R-16`)
- **Finding ID:** `M1-REG-17`
- **Source document and exact line references:**
  - `docs/member-2-audit-reconciliation.md`: lines `41–105` (`R-02`–`R-06`), `119–130` (`R-08`), `210–234` (`R-15`, `R-16`)
  - `docs/infrastructure-takeover-audit.md`: lines `139–142`, `235`
  - `docs/security-integration-gate.md`: lines `74`, `102`
  - `5699131:docs/database-schema-review.md`: lines `19`, `78`
  - Source verified: `11fd7b9:lib/validation/evidence.ts:127-172`, `11fd7b9:lib/validation/http.ts:83,91,148`, `11fd7b9:lib/validation/supabase.ts:55-64,99-114` vs [`lib/contracts/evidence-reconciliation.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/contracts/evidence-reconciliation.ts#L16-L24), [`lib/validation/evidence.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/validation/evidence.ts#L3-L12), [`lib/crypto/verify.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/verify.ts#L41-L67)
- **Technical issue:** Reconciled Member 2 code (`11fd7b9`) contains eight verified contract violations against frozen Member 1 schemas and DB `CHECK` constraints:
  1. Accepts arbitrary non-UUID `event.id` strings and substitutes `"unknown"` (`R-02`).
  2. Permits `durationMinutes = 0`, `-0`, int4 overflow (`> 2147483647`), and unsafe integers vs `1..2147483647` (`R-03`).
  3. Uses `Date.parse()`, admitting timezone-less, date-only, rollover, natural-language, and >millisecond strings disallowed by Layer 1 `verify.ts` (`R-04`).
  4. Omits `200`/`4000`/`2048` length limits and string trimming parity (`R-05`).
  5. Silently admits unknown properties on envelope and event vs `.strict()` (`R-06`).
  6. Uses `contentType.startsWith("application/json")` prefix match (`application/jsonfoo` passes into JSON parse, `R-08`).
  7. Persists raw untrimmed `"   "` `event_id`/`evidence_reference` in `saveForUser` while returning `"unknown"`/`undefined` in `POST`, causing `POST`-vs-`GET` round-trip divergence (`R-15`).
  8. `findForUser` trusts `Array.isArray(row.failure_reasons)` without validating `{ field, code, message }` element shapes (`R-16`).
- **Evidence status:** `VERIFIED`
- **Severity:** `HIGH`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 2 (implementation once unpaused) & Member 1 (contract review)
- **Corrective action:** Remediate all eight defects in Member 2's branch strictly after Project Lead unpauses Member 2: enforce `reconciledEvidenceEventSchema` rules (`uuid` for resolved events, safe int `1..2147483647`, offset ISO `<= ms`, trimmed `200`/`4000`/`2048`, strict keys), parse media types cleanly (`415` on `application/jsonfoo`), normalize once before persistence, and validate `ValidationIssue[]` shape on DB reads.
- **Objective acceptance criteria:** Boundary tests verify rejection of non-UUIDs (on resolved path), `0`/`-0`/`2147483648`/unsafe ints, permissive dates, >max-length/whitespace strings, unknown keys, `application/jsonfoo`, and malformed DB JSONB rows; `POST` and `GET` round-trip payloads match identically.
- **Dependencies:** `M1-REG-18`, `M1-REG-20`, Project Lead approval to resume Member 2.

---

### `M1-REG-18` — Member 2 `evidence_validation_results` Draft SQL Divergence & Security Hardening Gaps (`R-12`, `R-13`, `R-14`)
- **Finding ID:** `M1-REG-18`
- **Source document and exact line references:**
  - `docs/member-2-audit-reconciliation.md`: lines `171–208` (`R-12`, `R-13`, `R-14`)
  - `docs/infrastructure-takeover-audit.md`: lines `88`, `143–144`, `199`, `223–224`
  - `5699131:docs/database-schema-review.md`: lines `69–81`, `104–120`, `171–177`
  - Source verified: `11fd7b9:docs/evidence_validation_results.migration.sql:1-41`, `11fd7b9:lib/validation/supabase.ts:55-64,86-114`
- **Technical issue:** Member 2's draft SQL sits outside `supabase/migrations/`, defines `event_id text` and `failure_reasons jsonb` (while TS exposes `issues`), omits `candidate_id` / nullable `resolved_evidence_id uuid REFERENCES public.evidence_events(id)` / `submitted_event_id text` / `request_digest` / `status`-`issues` cardinality check, runs `REVOKE ALL ... FROM anon, authenticated` without `PUBLIC`, and comments `'Append-only'` without a `BEFORE UPDATE OR DELETE` trigger blocking elevated-role mutations.
- **Evidence status:** `VERIFIED`
- **Severity:** `HIGH`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 3 (schema), Member 2 (repository mapping) & Member 1 (contract coordination)
- **Corrective action:** Sign off one joint field matrix locking `submitted_event_id` vs nullable `resolved_evidence_id uuid`, `candidate_id` + `actor_id` parity, `issues` vs `failure_reasons`, status/issue cardinality constraint, `request_digest` (if replay approved under `M1-REG-19`/`M1-REG-20`), `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, and an append-only `BEFORE UPDATE OR DELETE` trigger before promoting the migration into `supabase/migrations/`.
- **Objective acceptance criteria:** One approved SQL/TS/API matrix exists; SQL, `SupabaseValidationRepository`, and tests share exact column names/nullability; `UPDATE`/`DELETE` and `anon`/`PUBLIC` access fail in isolated PostgreSQL privilege tests.
- **Dependencies:** `M1-REG-02`, `M1-REG-04`, `M1-REG-17`, `M1-REG-19`, `M1-REG-20`.

---

### `M1-REG-19` — Disproved Standalone Audit Claims (`R-01` ESM Failure, `R-07` Validation `409` Violation) & Out-of-Scope Malware Scanning (`R-10`)
- **Finding ID:** `M1-REG-19`
- **Source document and exact line references:**
  - `docs/member-2-audit-reconciliation.md`: lines `28–39` (`R-01`), `106–117` (`R-07`), `145–156` (`R-10`), `311`
  - Source verified: `11fd7b9:lib/validation/http.ts:183-186`, `11fd7b9:lib/validation/evidence.ts:81,96,111`, `11fd7b9:docs/member-2-contract-freeze.md:26-28`
- **Technical issue:** Three prior audit assertions in `docs/member-2-independent-audit.md` were reconciled as false positives or unapproved policy expansions:
  1. `R-01`: Claim that `node --test tests/evidence-validation.test.ts tests/route-integration.test.ts` fails in clean `11fd7b9` without an untracked `package.json` was disproved on Node `v26.15.1` (**20 passed, 0 failed** on clean export).
  2. `R-07`: Claim that Member 2's `409 duplicate_submission` on repeated `Idempotency-Key` violates frozen contracts incorrectly projected `POST /api/proofs`'s `request_digest` replay contract onto validation; Member 2's `409` is the currently documented validation behavior until a joint idempotency rule is approved.
  3. `R-10`: Claim that Member 2 lacks full document decoding / malware scanning exceeded metadata validation's agreed scope (though a real duplicate `malformed_file` emission on 0-byte `text/plain` at `11fd7b9:lib/validation/evidence.ts:81,96,111` should be deduplicated if unique issues per failure are required).
- **Evidence status:** `VERIFIED`
- **Severity:** `LOW`
- **Decision:** `REJECTED`
- **Responsible member:** Member 1 (audit correction) & Member 2 (test docs / optional empty-file dedupe)
- **Corrective action:** Do not add a package manifest to `11fd7b9` solely for `R-01`, and do not instruct Member 2 to implement `request_digest` replay or malware scanning without an approved contract decision (`M1-REG-20`). Document supported Node version (`v26.15.1`) and optionally deduplicate empty `text/plain` double-reporting (`line 81` `malformed: false` when `byteLength === 0`).
- **Objective acceptance criteria:** Clean `R-01`/`R-07` policy boundaries recorded; Member 2 does not alter idempotency or add AV scanning absent signed-off contract approval; combined runner integration is handled solely under `M1-REG-21`.
- **Dependencies:** `M1-REG-20`, `M1-REG-21`.

---

### `M1-REG-20` — Unresolved Validation-to-Ingest / Proof Eligibility Sequence (`TOCTOU` Risk) and Validation Idempotency Policy
- **Finding ID:** `M1-REG-20`
- **Source document and exact line references:**
  - `docs/infrastructure-takeover-audit.md`: lines `145–146`, `235`
  - `5699131:docs/database-schema-review.md`: lines `75`, `80`
  - `docs/security-integration-gate.md`: line `74`
  - `docs/member-2-audit-reconciliation.md`: lines `106–117` (`R-07`), `50–51` (`R-02`)
  - Source verified: `11fd7b9:app/api/v1/evidence/validate/route.ts`, [`lib/proof/orchestrator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L185-L238)
- **Technical issue:** `POST /api/v1/evidence/validate` writes to `evidence_validation_results` without writing `evidence_events`, and `POST /api/proofs` (`ProofOrchestrationService.createProof`) checks `evidence_events` ownership without checking `evidence_validation_results`. No approved contract fixes: (a) whether validation runs inside `POST /api/evidence` or against an already-created `evidence_events.id` UUID bound to a payload digest (preventing validating payload A and signing persisted row B), (b) whether `POST /api/proofs` must reject unvalidated events, or (c) whether validation `Idempotency-Key` retries replay `200` on identical `request_digest` vs return `409`.
- **Evidence status:** `VERIFIED`
- **Severity:** `HIGH`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 1 (Project Lead), Member 2 & Member 3
- **Corrective action:** Require Project Lead sign-off before Member 2 or Member 3 writes validation persistence/proof-gating code: freeze pipeline order (`POST /api/evidence` -> UUID assigned -> validate bound to `(event_id uuid, payload_digest)` OR unified validate-and-create), proof eligibility gating rule (preserving `issuerTrust: "not_assessed"`), and validation idempotency matrix (same-key/same-payload, same-key/different-payload, concurrent retries).
- **Objective acceptance criteria:** Signed decision table covers workflow order, TOCTOU digest binding, proof gating status code, and all idempotency cases before implementation resumes.
- **Dependencies:** `M1-REG-17`, `M1-REG-18`, `M1-REG-19`.

---

### `M1-REG-21` — Cross-Branch Collisions, TypeScript Config, Test Runners, and Member 4 API Client Mismatches (`R-11`, `R-17`, `R-18`)
- **Finding ID:** `M1-REG-21`
- **Source document and exact line references:**
  - `docs/member-2-audit-reconciliation.md`: lines `158–169` (`R-11`), `236–260` (`R-17`, `R-18`)
  - `docs/security-integration-gate.md`: lines `77`, `85`, `102`
  - `docs/infrastructure-takeover-audit.md`: lines `139–140`
  - Source verified: [`lib/validation/evidence.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/validation/evidence.ts) vs `11fd7b9:lib/validation/evidence.ts:1-2`, [`tsconfig.json`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/tsconfig.json#L11-L16), [`package.json`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/package.json#L1-L29), [`types/evidence.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/evidence.ts#L28-L33) vs `11fd7b9:types/validation.ts`, `ccd1fc6:package.json`, `ccd1fc6:components/api/evidence-contracts.ts:13-19,57-63`, `ccd1fc6:components/api/evidence-client.ts:26-41`
- **Technical issue:** Merging `feature/crypto-integration`, `feature/evidence-validation` (`11fd7b9`), and `integration/frontend-reconciliation` (`ccd1fc6`) faces six verified integration conflicts:
  1. Both Member 1 and Member 2 define `lib/validation/evidence.ts` with incompatible exports.
  2. Member 2 uses `.ts` import suffixes (`lib/validation/evidence.ts:1-2`), incompatible with `WorkFlow-Atlas/tsconfig.json` (`"moduleResolution": "bundler"` without `"allowImportingTsExtensions"`).
  3. Member 1 uses `vitest` (`vitest.config.ts`) while Member 2 and Member 4 use `node:test`, and `ccd1fc6:package.json` drops `zod`, `vitest`, and `@supabase/supabase-js`.
  4. Shared `ValidationResult` (`types/evidence.ts:28-33`, with `confidence` & `reasons`) conflicts with Member 2 `EvidenceValidationResult` (`types/validation.ts`), and Member 2 emits unwrapped `201`/`422` + lowercase error codes vs Member 1 `{ data }` / uppercase `ProofApiErrorCode`.
  5. Member 4's `parseEvidenceApiError` (`ccd1fc6:components/api/evidence-contracts.ts:60`) rejects all error codes outside `INVALID_REQUEST`/`NOT_FOUND`/`INTERNAL_ERROR`, and `evidence-client.ts:26-31` sends no `Authorization: Bearer` token.
  6. Member 2 docs (`11fd7b9:docs/member-2-contract-freeze.md:5-6`, `docs/evidence-validation.md:7,31`) retain stale SHA/`16`-test counts despite `20`/`28` source tests (`R-18`).
- **Evidence status:** `VERIFIED`
- **Severity:** `HIGH`
- **Decision:** `ACCEPTED`
- **Responsible member:** Member 1 (integration), Member 2 (module/test/doc alignment) & Member 4 (frontend client/auth)
- **Corrective action:** Rename conflicting validation modules (`evidence-creation.ts` vs `evidence-metadata.ts`), standardize extensionless TypeScript imports and Vitest execution (or document dual test command explicitly), keep `ValidationResult` distinct from `EvidenceMetadataValidationResult` without synthetic `confidence`, align `{ error }` codes & `422` handling across API/UI contracts, add Bearer session propagation in `evidence-client.ts`, reconcile `package.json`, and update Member 2 doc revision headers after tested execution.
- **Objective acceptance criteria:** Reconciled integration branch passes `npm run typecheck` (`tsc --noEmit`), all agreed unit/integration test commands, and `npm run build` with zero path/TS5097/package conflicts.
- **Dependencies:** `M1-REG-03`, `M1-REG-12`, `M1-REG-17`, `M1-REG-20`.

---

### `M1-REG-22` — Missing Live Isolated Verification Evidence and Unassigned Infrastructure Ops Owners (§1, §9, §10, `R-21`)
- **Finding ID:** `M1-REG-22`
- **Source document and exact line references:**
  - `docs/infrastructure-verification-plan.md`: lines `5`, `7–18`, `145–189`
  - `docs/infrastructure-takeover-audit.md`: lines `170`, `178–179`, `251–268`
  - `docs/security-integration-gate.md`: lines `80–86`, `147–156`, `174–181`
  - `docs/member-2-audit-reconciliation.md`: lines `288–299` (`R-21`)
- **Technical issue:** Every test suite run across Member 1 (`vitest`), Member 2 (`node:test`), and Member 4 (`node:test`) relies on mocked adapters/fetch handlers. No authorized live/staging Supabase verification has executed for Auth JWT claims, database RLS isolation, effective `PUBLIC`/`anon`/`authenticated` grants, `create_evidence_proof_atomic` rollback and `pg_advisory_xact_lock` + `23505` concurrency races, `proof_audit_events` immutability triggers, DB key revocation precedence, DDL rollback rehearsal, or E2E persistence round-trips. Operational owners for credential custody, DB backups, and retention targets (`docs/infrastructure-verification-plan.md` §1 & §10) remain unrecorded.
- **Evidence status:** `NOT VERIFIED`
- **Severity:** `CRITICAL`
- **Decision:** `NEEDS EVIDENCE`
- **Responsible member:** Member 3 / Infrastructure Ops, Member 1, Member 2 & Member 4
- **Corrective action:** Designate ops/credential/retention owners, provision isolated staging/test Supabase credentials outside chat, and execute the Phase 2 live Supabase security, RLS, concurrency, key-revocation, audit-immutability, DDL rollback, and E2E verification suite, recording exact environment versions, SQL/HTTP outputs, and reviewer sign-offs per §10.
- **Objective acceptance criteria:** Recorded §10 verification report passes all gate checks in `docs/security-integration-gate.md` §9 and `docs/infrastructure-takeover-audit.md` §10.3 with zero skipped assertions or unresolved failures before enabling `NEXT_PUBLIC_EVIDENCE_API_READS=true` or merging to `main`.
- **Dependencies:** `M1-REG-01` through `M1-REG-21`.

---

## 2. Decision Summary Matrix

| Decision | Finding IDs | Binding Effect |
| --- | --- | --- |
| **`ACCEPTED`** (15) | `M1-REG-01`, `M1-REG-02`, `M1-REG-03`, `M1-REG-04`, `M1-REG-07`, `M1-REG-08`, `M1-REG-09`, `M1-REG-10`, `M1-REG-11`, `M1-REG-12`, `M1-REG-14`, `M1-REG-17`, `M1-REG-18`, `M1-REG-20`, `M1-REG-21` | Binding technical blockers / mandatory corrective deliverables before live integration or merge (`M1-REG-02` live baseline verified failed at `2026-12-29T16:43Z`). |
| **`NEEDS EVIDENCE`** (1) | `M1-REG-22` | Remaining unverified live gates (`LV-05` `0` Auth users, `LV-07` writer exclusivity, `LV-10` platform backup/PITR/restore & recovery owner) plus post-migration isolated verification suite. |
| **`DEFERRED`** (3) | `M1-REG-13`, `M1-REG-15`, `M1-REG-16` | Post-MVP operational hardening (`KMS/HSM`, `server-only` package, key-endpoint rate limit, org disclosures), multi-writer CDC/7-day spool (conditional on `0`-row verification), and binary Storage/file-removal lifecycle (conditional on metadata-only MVP lock). |
| **`REJECTED`** (3) | `M1-REG-05`, `M1-REG-06`, `M1-REG-19` | Stale claims already fixed in `feature/crypto-integration` (`AuthoritativeKeyResolver`, empty `evidence_ids` PostgREST filter) or disproved/out-of-scope audit assertions (`R-01`, `R-07`, AV scanning). |

---

## 3. Required Thematic Assessments

### 3.1 Critical Security Blockers
1. **Unauthenticated Service-Role Evidence API (`M1-REG-03` — `VERIFIED`, `CRITICAL`):** `/api/evidence` and `/api/evidence/[id]` accept anonymous calls and query PostgREST via `SUPABASE_SERVICE_ROLE_KEY`, bypassing any DB RLS unconditionally.
2. **Unprotected Base Evidence Schema (`M1-REG-01` — `VERIFIED`, `CRITICAL`):** `20261227181308_create_evidence_events.sql` creates `public.evidence_events` with zero ownership columns (`candidate_id`, `actor_id`), zero `REVOKE ALL`, and no RLS.
3. **Unverified Live DB Exposure & Default ACLs (`M1-REG-02` — `NOT VERIFIED`, `CRITICAL`):** Prior audits reported RLS disabled (`0013_rls_disabled_in_public`), `ALL` grants to `anon`/`authenticated`, and permissive `pg_default_acl` in `public`. Must be freshly queried before DDL rollout and closed immediately.
4. **Role Escalation Fallback & Missing Runtime Secrets (`M1-REG-10`, `M1-REG-11` — `VERIFIED`, `HIGH`):** `resolveServerRole` silently promotes missing/unknown `app_metadata.role` claims to `"candidate"`, while missing `SUPABASE_ANON_KEY` and signing keys leave live auth/signing inoperable (`503`).
5. **Unverified Live Isolation (`M1-REG-22` — `NOT VERIFIED`, `CRITICAL`):** Zero live RLS, JWT, or concurrency tests have ever executed; `NEXT_PUBLIC_EVIDENCE_API_READS` must stay `false`.

### 3.2 Database Migration and RLS Blockers
1. Only `20261227181308_create_evidence_events.sql` exists in `supabase/migrations/` (`M1-REG-04`).
2. `20261229000000_atomic_proof_persistence.sql` is an unpromoted proposal that **fails** without `public.evidence_events.candidate_id` (`M1-REG-08`) and requires `proof_audit_events` immutability triggers + `evidence_disclosures` invariant checks (`M1-REG-09`) before promotion.
3. `11fd7b9:docs/evidence_validation_results.migration.sql` is an unapproved draft outside `supabase/migrations/` missing `PUBLIC` revocation, append-only trigger protection, and reconciled `event_id`/`issues`/`candidate_id`/`request_digest` columns (`M1-REG-18`).
4. `ALTER DEFAULT PRIVILEGES IN SCHEMA public` must accompany Migration 1 (`M1-REG-02`) so newly added tables/functions/sequences cannot inherit `anon`/`authenticated` grants.
5. Note on `docs/database-schema-review.md` vs `docs/infrastructure-takeover-audit.md`: if authorized live inspection (`M1-REG-02`) confirms `0` rows and single-writer Next.js access, transactional DDL (`BEGIN ... COMMIT`) supersedes heavy CDC/7-day WAL spooling (`M1-REG-15`).

### 3.3 Ownership and Immutability Requirements
- **Evidence ownership (`M1-REG-01`, `M1-REG-14`):** `candidate_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT`, `actor_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT`, server-generated `inserted_at timestamptz NOT NULL DEFAULT now()`, and self-submission parity `actor_id = candidate_id` for new rows.
- **Fail-closed legacy rows:** Any row with `candidate_id IS NULL` must remain invisible to `anon` and `authenticated` RLS policies (`(select auth.uid()) = candidate_id`), rejected in repository mappers (`M1-REG-03`), and rejected (`42501`) by `create_evidence_proof_atomic`.
- **Token-derived authorization:** Candidate routes scope solely to `actor.userId` (`403` on cross-candidate `?candidateId=`), while employer routes require an active, non-revoked, unexpired `evidence_disclosures` grant covering all requested evidence/proof IDs (`evidence_ids <@ d.evidence_ids`).
- **Immutability:** `evidence_proof_items.evidence_id REFERENCES public.evidence_events(id) ON DELETE RESTRICT` prevents deleting evidenced events; `proof_audit_events` and `evidence_validation_results` must enforce append-only immutability via both least-privilege grants (`REVOKE ALL ... FROM PUBLIC, anon, authenticated`) and `BEFORE UPDATE OR DELETE` database triggers (`M1-REG-09`, `M1-REG-18`).
- **Verified crypto baseline:** The 6 frozen Layer 1 files (`85c19c4`) remain untouched (`types/crypto.ts`, `lib/crypto/canonicalize.ts`, `lib/crypto/hash.ts`, `lib/crypto/key-resolver.ts`, `lib/crypto/verify.ts`, `tests/crypto-verify.test.ts`), and `AuthoritativeKeyResolver` (`M1-REG-05`) guarantees DB key revocations cannot be masked by static env JSON.

### 3.4 Atomic Persistence and Idempotency Requirements
1. **Atomic proof persistence (`M1-REG-07`, `M1-REG-08`):** Wire `lib/proof/runtime.ts:118` to `SupabaseAtomicProofRepository` (`create_evidence_proof_atomic`) so `evidence_proofs` and ordered `evidence_proof_items` commit or roll back inside one PostgreSQL transaction serialized via `pg_advisory_xact_lock`.
2. **Active-digest & key idempotency:** Preserve `UNIQUE (candidate_id, idempotency_key)` and partial unique index `evidence_proofs_active_digest_uidx` (`(candidate_id, key_id, request_digest) WHERE status = 'active'`), and fix `create_evidence_proof_atomic` step 3 so secondary `idempotency_key` values replaying an active proof still detect subsequent `request_digest` conflicts (`M1-REG-08`).
3. **Validation idempotency & pipeline ordering (`M1-REG-19`, `M1-REG-20`):** Preserve Member 2's documented `409 duplicate_submission` (`UNIQUE (actor_id, idempotency_key)`) until Project Lead signs off on whether validation adds `request_digest` `200` replay, and bind validation records to persisted `evidence_events.id` (`uuid`) + payload digest if `POST /api/proofs` is gated on `status === "validated"`.

### 3.5 Member 2 Corrective Dependencies
Member 2 remains **paused** until Project Lead signs off on `M1-REG-20` and `M1-REG-18`; resuming implementation then requires fixing:
1. All eight schema/validation/round-trip defects (`M1-REG-17`: UUID `event.id` vs separate `submitted_event_id`, `durationMinutes` `1..2147483647` safe int, offset ISO `<= ms`, trimmed `200`/`4000`/`2048` lengths, `.strict()` unknown-key rejection, strict Content-Type parsing, whitespace `saveForUser`/`findForUser` parity, and `ValidationIssue[]` runtime validation on DB read).
2. Reconciled `evidence_validation_results` mapping (`M1-REG-18`: column names `issues` vs `failure_reasons`, `submitted_event_id` vs nullable `resolved_evidence_id uuid`, `candidate_id`, `request_digest` if approved).
3. Auth & issue cleanup (`M1-REG-11`: UUID check on `user.id` and approved `app_metadata.role` policy; `M1-REG-19`: optional empty `text/plain` duplicate-issue fix and Node `v26.15.1` test doc accuracy).
4. Branch merge prep (`M1-REG-21`: rename `lib/validation/evidence.ts`, remove `.ts` import suffixes, align test runner, separate `EvidenceMetadataValidationResult` from `types/evidence.ts:ValidationResult`, update stale doc SHAs/counts).

### 3.6 Cross-Branch Compatibility Risks
- **Module collision & TS5097 (`M1-REG-21`):** Combining `feature/crypto-integration` and `11fd7b9` breaks on duplicate `lib/validation/evidence.ts` and `.ts` import extensions under `WorkFlow-Atlas/tsconfig.json` (`"moduleResolution": "bundler"`, `"allowImportingTsExtensions"` unset).
- **Test & dependency split (`M1-REG-21`, `M1-REG-13`):** `WorkFlow-Atlas` uses `vitest` (`zod`, `@supabase/supabase-js`); `11fd7b9` and `ccd1fc6` use `node:test`, and `ccd1fc6:package.json` drops `zod`, `vitest`, and `@supabase/supabase-js`. Prematurely installing `"server-only"` breaks Vitest and `node:test` (`docs/server-only-evaluation.md`).
- **API & UI contract mismatch (`M1-REG-21`):** Member 4 (`ccd1fc6`) sends no Bearer headers and drops all error codes outside `INVALID_REQUEST`/`NOT_FOUND`/`INTERNAL_ERROR`, while Member 1 emits `{ data }` / uppercase `ProofApiErrorCode` and Member 2 emits unwrapped `201`/`422` + lowercase snake-case errors.

### 3.7 Live Supabase Verification Requirements
No live capability may be labeled `VERIFIED` until executed against an authorized isolated/staging Supabase project (`avpyrhawufdxgzbnqfhd` or designated staging project, never production user data) with recorded command outputs (`M1-REG-02`, `M1-REG-22`):
1. **Pre-migration baseline & post-migration catalog gate:** Confirm current row counts, active writers, replication slots, `schema_migrations`, `pg_default_acl`, `role_table_grants`, `relrowsecurity = true`, and `get_advisors(type: "security")` returning `0` `rls_disabled_in_public` errors.
2. **Real JWT & `anon` RLS isolation suite:** Test `anon` rejection across all 7 tables/RPCs; Candidate A vs Candidate B isolation; `candidate_id IS NULL` invisibility and `42501` RPC rejection; Employer B access limited strictly to active, non-revoked, unexpired disclosures (`<@ d.evidence_ids`).
3. **Atomic RPC & concurrency tests:** Transaction rollback on invalid/unowned `evidence_id` or non-`active` `key_id`; `idempotent_replay` vs `23505` conflict (including dual-key digest-reuse sequence `M1-REG-08`); parallel race yielding exactly `1` active proof row.
4. **Immutability & key-lifecycle tests:** Reject `PRIVATE KEY` inserts in `crypto_signing_keys`; reject `UPDATE`/`DELETE` on `proof_audit_events` and `evidence_validation_results` even as `service_role`; prove DB `revoked` key overrides matching active env key.
5. **DDL rollback rehearsal & E2E verification:** Rehearse migration rollback in isolated staging (`M1-REG-15`), then run reconciled `npm run typecheck`, unit/integration suites, `npm run build`, and E2E `Auth -> Validate -> Create Evidence -> Atomic Sign -> Disclose -> Employer Verify (issuerTrust: not_assessed) -> Audit Trail`.

### 3.8 Prioritized Implementation Sequence

| Phase | Gate / Prerequisite | Workstream & Actions | Owners |
| --- | --- | --- | --- |
| **Phase 0 — Decisions & Live Baseline** | Current freeze (`NOW`) | Execute authorized read-only live Supabase baseline check (`M1-REG-02`) and record Project Lead approvals on open contract decisions (§4). **Keep Member 2 paused and merges blocked.** | Project Lead (Member 1), Member 3 / Ops |
| **Phase 1 — Database Security & Schema Migrations** | Phase 0 approved | 1) Migration 1: restrict `public` `pg_default_acl`, `REVOKE ALL` from `PUBLIC, anon, authenticated`, add `candidate_id`/`actor_id`/`inserted_at`, index, and RLS to `evidence_events` (`M1-REG-01`, `M1-REG-02`).<br>2) Migration 2: promote hardened `20261229000000` proof/key/disclosure/audit DDL + immutability trigger + disclosure checks + fixed `create_evidence_proof_atomic` (`M1-REG-04`, `M1-REG-08`, `M1-REG-09`).<br>3) Migration 3: deploy reconciled `evidence_validation_results` DDL with `PUBLIC` revoke + append-only trigger (`M1-REG-18`). | Member 3 & Security Reviewer |
| **Phase 2 — Credentials & Auth Principals** | Phase 1 applied | Provision `SUPABASE_ANON_KEY`, server-only Ed25519 signing env vars, active `crypto_signing_keys` row, and Auth test users with server-controlled `app_metadata.role` (`M1-REG-10`, `M1-REG-11`). | Infra / Ops & Member 3 |
| **Phase 3 — Backend Remediation & Member 2 Unpause** | Phases 0–2 complete | 1) Member 1: harden `/api/evidence*` (`M1-REG-03`), fix `resolveServerRole` (`M1-REG-11`), switch `runtime.ts` to `SupabaseAtomicProofRepository` (`M1-REG-07`), map `42501`/`22023` (`M1-REG-08`), implement `/api/disclosures*` (`M1-REG-12`).<br>2) Member 2 (only after explicit unpause): fix validation rules, `SupabaseValidationRepository`, `user.id` UUID check, module rename, `.ts` imports, and docs (`M1-REG-17`, `M1-REG-18`, `M1-REG-21`). | Member 1 & Member 2 |
| **Phase 4 — Frontend Reconciliation & Live Verification** | Phase 3 & `M1-REG-21` merged on integration branch | Reconcile Member 4 `package.json`, error parser, Bearer auth, and disclosure/proof UI; run full live RLS/concurrency/E2E suite (`M1-REG-22`) before enabling `NEXT_PUBLIC_EVIDENCE_API_READS=true` or lifting the `main` merge hold. | Member 4, Member 1 & Member 3 |

---

## 4. Decisions Requiring Project-Lead Approval Before Implementation Resumes

Implementation by **Member 2** and Phase 1–3 code/migration work **must remain paused** until Project Lead explicitly approves these seven open decisions:

1. **Validation Pipeline Sequence & Proof Gating (`M1-REG-20`):** Approve whether validation runs inside `POST /api/evidence` or as a post-create step bound by `(event_id uuid, payload_digest)`, and whether `POST /api/proofs` requires a persisted `status === "validated"` row.
2. **Validation Persistence Matrix (`M1-REG-18`):** Approve `submitted_event_id text` vs nullable `resolved_evidence_id uuid`, `candidate_id` inclusion, `issues` vs `failure_reasons` column name, status/issues cardinality constraint, and retention/deletion behavior.
3. **Validation Idempotency Contract (`M1-REG-19`, `M1-REG-20`):** Approve keeping `409 duplicate_submission` on reused `Idempotency-Key` vs adding `request_digest` `200` replay (plus whether empty `text/plain` duplicate-issue deduplication is required).
4. **Role-Claim Format & Auth Fail-Closed Rule (`M1-REG-11`):** Approve singular `app_metadata.role` (`"candidate" | "employer" | "reviewer"`) vs multi-role array precedence, and authorize removing the default-to-`"candidate"` fallback in `lib/auth/authenticator.ts`.
5. **Evidence Access & Disclosure Route Surface (`M1-REG-03`, `M1-REG-12`, `M1-REG-14`):** Approve `403 FORBIDDEN` vs non-enumerating `404 NOT_FOUND` on cross-candidate `GET /api/evidence/[id]`, confirm whether employer evidence reads use `GET /api/evidence?disclosureId=...` or `GET /api/disclosures/[id]/evidence`, and lock `?candidateId=` rejection when `!= actor.userId`.
6. **MVP Scope Boundaries (`M1-REG-13`, `M1-REG-15`, `M1-REG-16`):** Confirm that (a) MVP stays metadata-only (deferring Storage buckets/`evidence_files`/`file_removal_jobs`), (b) CDC/7-day WAL spooling stays deferred pending `M1-REG-02` confirming `0` rows & single writer, and (c) `server-only`, KMS/HSM custody, key-endpoint rate limiting, and org-level multi-reviewer indirection remain deferred post-MVP.
7. **Cross-Branch Error & Runner Convergence (`M1-REG-21`):** Approve shared `{ error }` taxonomy and `422` handling across Member 1, Member 2, and Member 4, module renames (`evidence-creation.ts` vs `evidence-metadata.ts`), and standardizing on Vitest + extensionless TypeScript imports.

---

## 5. Provisional Architecture Decision Freeze (`AD-01` – `AD-07`)

> **Preservation notice:** Sections 1–4 above (`M1-REG-01` through `M1-REG-22`) remain unchanged from the baseline audit record. On `2026-12-29`, the Project Lead approved the seven architectural recommendations below as **`PROVISIONALLY APPROVED`** pending resolution of explicit technical locks (`docs/provisional-architecture-decisions.md`) and Member 3 read-only live database verification (Section 6). Member 2 remains **paused**, and the branch merge prohibition remains in force.

### `AD-01` — Validation Before Ingestion with Immutable Event ID and Payload Digest Binding
- **Decision statement:** Evidence submissions must pass metadata and schema validation **before** persistence into `public.evidence_events`, with the validated outcome cryptographically bound to an immutable event UUID and a deterministic SHA-256 `payload_digest` over the canonicalized 9-field evidence event so neither `POST /api/evidence` nor `POST /api/proofs` can ingest or sign unvalidated or mutated payloads.
- **Approval status:** `PROVISIONALLY APPROVED`
- **Technical rationale:** Eliminates split-route TOCTOU drift (`M1-REG-20`) where an attacker could validate one payload (`"evt-1"`) and ingest or sign a modified payload in `public.evidence_events`, while keeping `issuerTrust` strictly `"not_assessed"` (metadata completeness is never equated with real-world factual truth).
- **Affected files and contracts:**
  - `lib/contracts/evidence-reconciliation.ts`, `lib/validation/evidence.ts`, `types/evidence-api.ts`
  - `lib/evidence/handlers.ts`, `lib/evidence/repository.ts`, `lib/proof/orchestrator.ts`
  - `11fd7b9:lib/validation/evidence.ts`, `11fd7b9:lib/validation/http.ts`, `11fd7b9:lib/validation/supabase.ts`
  - `11fd7b9:app/api/v1/evidence/validate/route.ts`, `app/api/evidence/route.ts`, `app/api/proofs/route.ts`
- **Dependencies:** `AD-02`, `AD-03`, `M1-REG-01`, `M1-REG-04`, `M1-REG-17`, `M1-REG-18`, `M1-REG-20`, Member 3 Section 6 verification.
- **Acceptance criteria:**
  - No `public.evidence_events` row can be persisted or signed without a matching passing validation record binding `candidate_id`, immutable UUID `event_id`, and `payload_digest` (`SHA-256(JCS(NormalizedEvidencePayloadV1))`).
  - `POST /api/proofs` verifies both ownership (`candidate_id`) and validation eligibility (`status = 'validated'`) bound to the persisted `evidence_events` payload digest before signing.
- **Conditions required for final approval:**
  1. Lock UUID minting ownership (`POST /api/v1/evidence/validate` server-generated/client-UUID reservation vs unified pre-ingest transaction in `POST /api/evidence` — resolving `CreateEvidenceRequest = Omit<EvidenceEvent, "id">` compatibility).
  2. Lock the exact mechanism linking `resolved_evidence_id` from pre-ingest validation (`NULL`) to `public.evidence_events(id)` without breaking `evidence_validation_results` append-only immutability triggers (`AD-02`).
  3. Lock exact `payload_digest` canonicalization inputs (strictly `NormalizedEvidencePayloadV1` via Layer 1 `canonicalizeToUtf8Bytes`).

---

### `AD-02` — Canonical Validation Persistence Schema (`submitted_event_id`, Nullable `resolved_evidence_id`, `candidate_id`, Structured `issues`)
- **Decision statement:** `public.evidence_validation_results` uses `submitted_event_id text`, nullable `resolved_evidence_id uuid REFERENCES public.evidence_events(id) ON DELETE RESTRICT`, `candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT` (matching `actor_id` under self-submission parity), `payload_digest text`, `request_digest text`, and `issues jsonb` storing structured `{ field, code, message }[]` entries with strict status/issue cardinality (`validated` iff `0` issues; `needs_review` iff `>= 1` issue).
- **Approval status:** `PROVISIONALLY APPROVED`
- **Technical rationale:** Reconciles Member 2's draft (`failure_reasons`, `event_id text`) with Member 3's register (`database-schema-review.md` §5, §9.6) and frozen Member 1 UUID semantics (`M1-REG-18`), preserves failed `422` diagnostic history without corrupting foreign keys, removes `"unknown"` string encoding in persistence, and keeps `EvidenceMetadataValidationResult` cleanly separated from Sentinel's `types/evidence.ts:ValidationResult` (`confidence`, `reasons`).
- **Affected files and contracts:**
  - `11fd7b9:docs/evidence_validation_results.migration.sql` (draft) -> new approved migration in `supabase/migrations/`
  - `11fd7b9:types/validation.ts`, `11fd7b9:lib/validation/supabase.ts`
  - `types/evidence.ts` (unchanged — Sentinel `ValidationResult` preserved)
- **Dependencies:** `AD-01`, `AD-03`, `M1-REG-01`, `M1-REG-02`, `M1-REG-04`, `M1-REG-18`.
- **Acceptance criteria:**
  - SQL DDL, TypeScript types, and repository mappers share exact column names (`submitted_event_id`, `resolved_evidence_id`, `candidate_id`, `actor_id`, `payload_digest`, `request_digest`, `issues`), nullability, and `ON DELETE RESTRICT` FKs.
  - Database `CHECK` constraints enforce `status`/`issues` cardinality, `payload_digest` hex format on `validated` rows, non-empty `submitted_event_id` if non-null, and append-only immutability via `REVOKE ALL ... FROM PUBLIC, anon, authenticated` + `BEFORE UPDATE OR DELETE` trigger.
- **Conditions required for final approval:**
  1. Confirm `payload_digest` nullability on malformed `422` rows that cannot be canonicalized.
  2. Confirm whether `resolved_evidence_id` allows multiple historical revalidation rows or one unique `'validated'` row per event.
  3. Confirm retention/cleanup policy for unresolved `needs_review` attempts (`resolved_evidence_id IS NULL`) and `submitted_event_id` max length.

---

### `AD-03` — Idempotent Retry Replay and HTTP `409` Conflict on Key Reuse
- **Decision statement:** Both `POST /api/proofs` and `POST /api/v1/evidence/validate` require a UUID `Idempotency-Key` scoped per owner (`(candidate_id, idempotency_key)` / `(actor_id, idempotency_key)`) paired with deterministic `request_digest` (`SHA-256(JCS(...))`): identical retries replay the original stored result, while reusing an `Idempotency-Key` with a different `request_digest` fails atomically with HTTP `409` (`CONFLICT`).
- **Approval status:** `PROVISIONALLY APPROVED`
- **Technical rationale:** Supersedes `R-07` policy ambiguity (`M1-REG-19`, `M1-REG-20`) with uniform safe retry semantics across validation and signing, and requires fixing `create_evidence_proof_atomic` step 3 (`M1-REG-08`) so secondary `idempotency_key` aliases during active-proof digest reuse also enforce `409` on differing subsequent payloads.
- **Affected files and contracts:**
  - `11fd7b9:lib/validation/http.ts`, `11fd7b9:lib/validation/supabase.ts`, `11fd7b9:docs/evidence_validation_results.migration.sql`
  - `docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql`, `lib/supabase/crypto-adapters.ts`, `lib/proof/orchestrator.ts`
- **Dependencies:** `AD-02`, `AD-07`, `M1-REG-08`, `M1-REG-18`, `M1-REG-20`.
- **Acceptance criteria:**
  - First request creates the durable row (`201` on `validated` / `201` on proof); exact duplicate `Idempotency-Key` + `request_digest` replays stored result without creating a second row; different `request_digest` under same `Idempotency-Key` returns `409 CONFLICT` across sequential and concurrent requests.
  - `create_evidence_proof_atomic` tracks alias keys when `p_reuse_active_by_digest = true` so subsequent mismatched payloads under that key raise `23505` / `409`.
- **Conditions required for final approval:**
  1. Lock the HTTP status code on replayed `422 needs_review` validation rows (`200` replay wrapper vs replaying original `422` status).
  2. Freeze exact canonical inputs for validation `request_digest` (`schemaVersion`, `candidateId`, `event`, `file` metadata, and whether uploaded `file.bytes` SHA-256 and `validatorVersion` are included).

---

### `AD-04` — Explicit Server-Controlled Role Claims Only (Fail Closed on Missing or Unknown Roles)
- **Decision statement:** Authentication trusts strictly server-controlled `app_metadata.role` (`"candidate" | "employer" | "reviewer"`) on verified Supabase Auth subjects (`z.uuid()` on `user.id`); missing, unrecognized, array-ambiguous, or `user_metadata`-supplied roles must fail closed with HTTP `403` (`FORBIDDEN`).
- **Approval status:** `PROVISIONALLY APPROVED`
- **Technical rationale:** Eliminates privilege escalation in `lib/auth/authenticator.ts:13-19` (`M1-REG-11`), removes order-sensitive `app_metadata.roles[]` parsing in Member 2 (`11fd7b9:lib/validation/supabase.ts:29`), and prevents non-UUID Auth subjects from causing `503` DB errors.
- **Affected files and contracts:**
  - `lib/auth/authenticator.ts`, `types/auth.ts`, `lib/proof/handlers.ts`, `lib/evidence/handlers.ts`
  - `11fd7b9:lib/validation/supabase.ts`, `11fd7b9:lib/validation/http.ts`
- **Dependencies:** `M1-REG-10`, `M1-REG-11`, `AD-07`, Member 3 Section 6 auth-user verification.
- **Acceptance criteria:**
  - Missing `app_metadata.role`, unknown role strings, or `user_metadata.role` claims fail closed (`403 FORBIDDEN`) across `/api/evidence*`, `/api/v1/evidence/validat*`, `/api/proofs*`, and `/api/disclosures*`.
  - Non-UUID `user.id` values from Auth fail closed (`401 UNAUTHORIZED`) before any DB query.
- **Conditions required for final approval:**
  1. Confirm `AuthResult` typing in `types/auth.ts` (`401 | 403 | 503`) vs representing `"unassigned"` for handler-level `403` + audit logging.
  2. Confirm `app_metadata.roles[]` array support is retired completely in favor of singular `app_metadata.role` across all Auth test users.
  3. Define explicit authorization boundaries for `"reviewer"` prior to exposing `/api/reviewer*`.

---

### `AD-05` — Non-Enumerating HTTP `404` for Cross-Candidate Inaccessible Resources
- **Decision statement:** Requests by an authenticated user targeting a specific resource ID (`GET /api/evidence/[id]`, `GET /api/v1/evidence/validation?id=...`, `GET /api/proofs/[id]`, `POST /api/proofs/[id]/verify`, `GET/DELETE /api/disclosures/[id]`, or candidate-inaccessible evidence IDs inside `POST /api/proofs`) belonging to another candidate, having `candidate_id IS NULL`, or lacking an active disclosure grant must return **HTTP `404` (`NOT_FOUND`)** rather than `403`. HTTP `403` (`FORBIDDEN`) remains scoped to caller role/parameter policy rejections that do not leak target resource existence.
- **Approval status:** `PROVISIONALLY APPROVED`
- **Technical rationale:** Prevents cross-tenant UUID existence enumeration across candidate, validation, proof, and disclosure endpoints (`M1-REG-03`, `M1-REG-14`) while maintaining accurate internal denial audit logs in `proof_audit_events`.
- **Affected files and contracts:**
  - `lib/proof/orchestrator.ts` (currently returns `403` at lines `525-541`, `610-632`), `lib/evidence/handlers.ts`, `lib/evidence/repository.ts`
  - `11fd7b9:lib/validation/http.ts`, `11fd7b9:lib/validation/supabase.ts`
  - `docs/crypto-integration-contract.md`, `docs/evidence-api-security-remediation-plan.md`, `tests/proof-*.test.ts`
- **Dependencies:** `AD-04`, `AD-07`, `M1-REG-03`, `M1-REG-12`, `M1-REG-14`.
- **Acceptance criteria:**
  - Candidate B requesting Candidate A's `evidence`, `validation`, `proof`, or `disclosure` ID receives identical `404 NOT_FOUND` payload as a nonexistent UUID, while `proof_audit_events` still captures internal denial reason (`FORBIDDEN` / `DISCLOSURE_*`).
  - Employer querying with a revoked, expired, mismatched-grantee, or partial-coverage `disclosureId` receives `404 NOT_FOUND` on single-resource reads (and `403 FORBIDDEN` when omitting `disclosureId` on employer-scoped endpoints).
- **Conditions required for final approval:**
  1. Confirm `POST /api/proofs` behavior when `evidenceIds` includes a UUID owned by another candidate (`404 NOT_FOUND` vs `403 FORBIDDEN`).
  2. Authorize updating `ProofOrchestrationService` (`lib/proof/orchestrator.ts`), `docs/crypto-integration-contract.md`, and existing proof tests from `403` to `404` for cross-candidate `proofId` / `disclosureId` resource lookups.

---

### `AD-06` — Metadata-Only MVP Scope (Defer Storage Buckets, CDC Backfill, and External KMS)
- **Decision statement:** MVP persists only `evidence_reference` (`1..2048` text) and in-memory file validation metadata/diagnostics (`issues`), discarding uploaded file bytes after validation; Supabase Storage buckets/`evidence_files`/`file_removal_jobs`, logical-replication CDC/7-day WAL spooling, and external KMS/HSM adapters are formally deferred past MVP (retaining `createIsolatedEd25519SigningBoundary` closure custody + DB-authoritative `crypto_signing_keys`).
- **Approval status:** `PROVISIONALLY APPROVED`
- **Technical rationale:** Keeps MVP focused on verified core security/schema/crypto integration (`M1-REG-13`, `M1-REG-15`, `M1-REG-16`), avoids WAL exhaustion from idle replication slots, and prevents shipping unverified object-deletion race paths.
- **Affected files and contracts:**
  - `docs/infrastructure-verification-plan.md` (§§2–7, 9), `5699131:docs/database-schema-review.md` (§§4, 6, 9–11)
  - `11fd7b9:lib/validation/evidence.ts`, `11fd7b9:lib/validation/http.ts`, `lib/crypto/signing-boundary.ts`
- **Dependencies:** `M1-REG-02`, `M1-REG-13`, `M1-REG-15`, `M1-REG-16`, Member 3 Section 6 verification (`0` rows / single writer / `0` storage buckets).
- **Acceptance criteria:**
  - No Storage bucket, `evidence_files`, `file_removal_jobs`, or logical replication slot is provisioned in MVP migrations.
  - API documentation and Member 4 UI explicitly identify file validation as in-request metadata/syntax checks, never durable storage or malware scanning.
- **Conditions required for final approval:**
  1. Authorized live verification (`Section 6`) confirms `public.evidence_events` currently has `0` rows, `0` replication slots, and zero concurrent external writers before skipping CDC backfill.
  2. Confirm whether `GET /api/crypto/keys/[keyId]` rate-limiting/caching and `server-only` package installation occur inside `AD-07` hardening or post-MVP.

---

### `AD-07` — Standardized Module Conventions, Vitest Runner, and Unified API Error Envelope
- **Decision statement:** Combined codebase standardizes on extensionless `@/*` TypeScript imports compatible with `tsconfig.json` (`"moduleResolution": "bundler"`), resolves the `lib/validation/evidence.ts` collision by placing Member 2's metadata validator in a dedicated module (e.g., `lib/validation/evidence-metadata.ts`), consolidates all unit/integration tests onto `Vitest` (`npm test`) using one `package.json`, and adopts one unified uppercase `{ error: { code, message, issues? } }` API error envelope across Member 1, Member 2, and Member 4.
- **Approval status:** `PROVISIONALLY APPROVED`
- **Technical rationale:** Eliminates cross-branch merge breakage (`M1-REG-21`: TS5097 errors, dual `lib/validation/evidence.ts` files, `node:test` vs `vitest`, `ccd1fc6:package.json` dependency removals, and `ccd1fc6:parseEvidenceApiError` dropping `401`/`403`/`409`/`422`/`503` errors).
- **Affected files and contracts:**
  - `lib/validation/evidence.ts`, `11fd7b9:lib/validation/evidence.ts`, `11fd7b9:lib/validation/http.ts`, `11fd7b9:lib/validation/supabase.ts`, `11fd7b9:types/validation.ts`
  - `types/evidence-api.ts`, `types/proof.ts`, `package.json`, `tsconfig.json`, `vitest.config.ts`
  - `ccd1fc6:components/api/evidence-contracts.ts`, `ccd1fc6:components/api/evidence-client.ts`, `ccd1fc6:package.json`
- **Dependencies:** `AD-01`–`AD-05`, `M1-REG-13`, `M1-REG-21`.
- **Acceptance criteria:**
  - Zero duplicate file paths or `.ts` import suffixes remain; unified `npm run typecheck`, `npm test` (`vitest run`), and `npm run build` pass cleanly.
  - All API routes emit the canonical uppercase `{ error: { code, message, issues? } }` envelope, and Member 4 `evidence-contracts.ts` / `evidence-client.ts` parse every canonical code and propagate `Authorization: Bearer` tokens.
- **Conditions required for final approval:**
  1. Lock whether `POST /api/v1/evidence/validate` `201`/`200`/`422` success/validation-review payloads wrap `{ data: EvidenceMetadataValidationResult, idempotentReplay? }` (matching `/api/evidence*` and `/api/proofs*`) or keep unwrapped `EvidenceMetadataValidationResult` on `201`/`422` alongside unified `{ error }` on endpoint errors.
  2. Lock exact module naming (`lib/validation/evidence.ts` retained for ingestion vs renamed `evidence-creation.ts` + `evidence-metadata.ts`).
  3. Lock `vitest.config.ts` `react-server` condition + `server-only` package installation timing (`docs/server-only-evaluation.md`).

---

## 6. Member 3 Read-Only Live Verification Checklist (Part D)

> **Execution rule:** Strictly **read-only** queries against the authorized target Supabase project (`avpyrhawufdxgzbnqfhd` or designated staging project). **Do not run DDL, `INSERT`, `UPDATE`, `DELETE`, `ALTER`, or `GRANT/REVOKE`, and do not claim any check passed without saving exact command/query output.**  
> **Status update (`2026-12-29T16:43Z`):** Member 1 executed authorized read-only live checks (`LV-01`–`LV-10`) in [`docs/member-1-live-infrastructure-acceptance.md`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/member-1-live-infrastructure-acceptance.md). Checks 1–5 and 8 are **verified FAILED** on live infrastructure; check 7 is **verified PASS** (`0` buckets/objects); checks 6 and 9 remain **`NOT VERIFIED`** due to prior unattributed writes (`n_tup_ins = 5`, `n_tup_del = 5`) and unavailable Supabase platform backup/restore evidence.

| Check Area | Required Read-Only Inspection / Query Target | Observed Live State (`2026-12-29T16:43Z`) & Gate Criteria | Status |
| --- | --- | --- | --- |
| **1. Applied migration history** | Query `supabase_migrations.schema_migrations` (version, name) and compare against `supabase/migrations/` in Git (`20261227181308`). | `20261227181308` (`create_evidence_events`) only; Phase 1/2 security/proof/validation migrations absent (`LV-01`). | `VERIFIED — FAILED` |
| **2. RLS enabled and forced where required** | Query `pg_class` + `pg_namespace` (`relname`, `relrowsecurity`, `relforcerowsecurity`) and `pg_policies` for all tables in `public` (and `storage`), plus `get_advisors(type: "security")`. | `public.evidence_events` has `relrowsecurity = false`, `relforcerowsecurity = false`, `0` policies, critical `rls_disabled_in_public` lint (`LV-03`). | `VERIFIED — FAILED` |
| **3. Grants and default privileges** | Query `information_schema.role_table_grants`, `information_schema.routine_privileges`, `pg_namespace.nspacl` for `public`, and `pg_default_acl` (`defaclrole`, `defaclobjtype`, `defaclacl`). | `anon` & `authenticated` hold `ALL` 7 privileges on `public.evidence_events`; `pg_default_acl` auto-grants `ALL` to `anon`/`authenticated` (`LV-04`). | `VERIFIED — FAILED` |
| **4. Database ownership boundaries** | Query `information_schema.columns`, `pg_constraint`, and `pg_indexes` on `public.evidence_events` (and `auth.users` schema/column types). | `candidate_id`, `actor_id`, `inserted_at`, `auth.users` FKs, parity `CHECK`, and candidate index all absent (`LV-02`). (`auth.users` has `0` rows, `LV-05`.) | `VERIFIED — FAILED` |
| **5. Immutability protections** | Query `pg_trigger` (`tgname`, `tgrelid`, `tgenabled`) and `pg_proc` on `public` tables, plus `service_role` / table-owner grants on audit and validation tables. | `0` triggers, `0` FKs, `0` audit/validation tables, and `anon`/`authenticated` hold `UPDATE`/`DELETE`/`TRUNCATE` on `evidence_events` (`LV-06`). | `VERIFIED — FAILED` |
| **6. Existing data and row counts** | Query exact row counts (`count(*)`) and `pg_stat_user_tables` / active writers inventory across `public.evidence_events`, `auth.users`, `vault.secrets`, plus `pg_replication_slots` and `pg_publication`. | `0` live rows & `0` replication slots, **but** `pg_stat_user_tables` shows `n_tup_ins = 5`, `n_tup_del = 5` with open `anon` writes (`edge_logs` absent); single-writer exclusivity unverified (`LV-07`). | `NOT VERIFIED` |
| **7. Storage configuration** | Query `storage.buckets`, `storage.objects` count, and `pg_policies` where `schemaname = 'storage'`. | `0` buckets, `0` objects, `relrowsecurity = true`, `0` user policies — supports `AD-06` metadata-only MVP (`LV-08`). | `VERIFIED — PASS` |
| **8. Required atomic persistence functions** | Query `pg_proc` (`proname`, `prosecdef`, `proconfig`, `proacl`) for `public` functions (specifically `create_evidence_proof_atomic` and any validation/ingestion RPCs). | `0` functions in `public`; `create_evidence_proof_atomic` absent (`LV-09`). | `VERIFIED — FAILED` |
| **9. Rollback readiness** | Inspect PostgreSQL version (`version()`), WAL/PITR/backup settings, active extensions (`pg_extension`), and verify tested forward/rollback DDL compatibility against live catalog state (read-only dry-run plan, no DDL executed). | `archive_mode = on` (`28` archived WALs, `0` failed), **but** platform backup retention, PITR tier, latest verified basebackup, restore test, recovery owner, and rollback rehearsal missing (`LV-10`). | `NOT VERIFIED` |
