# WorkFlow-Atlas — Temporary Member 3 Infrastructure Takeover: Phase 1 Read-Only Audit

**Role:** Temporary Member 3 (Database, Supabase & Infrastructure Engineer)  
**Mode:** Phase 1 Read-Only Audit (no live DB writes, no migrations applied, no branch resets/merges/pushes)  
**Live Supabase Project Audited (read-only):** `avpyrhawufdxgzbnqfhd` (`WorkFlow-Atlas`, `eu-west-1`, PostgreSQL `17.12.0.012`)  

**Evidence & Classification Legend (applied per finding):**
- **`VERIFIED`**: Directly observed in current repository files, Git refs, or read-only PostgreSQL/Supabase metadata queries during this audit.
- **`PROPOSED`**: Documented or staged in branch plans, design registers, or unapplied SQL files; not yet implemented in live infrastructure or merged code.
- **`UNVERIFIED`**: Not tested against live/isolated runtime behavior or lacking empirical runtime evidence.
- **`BLOCKED`**: Cannot proceed to live integration/production until an upstream dependency, credential, schema fix, or cross-member decision is resolved.

---

## 1. Exact Git and Branch State

| Ref / Worktree | Commit SHA | Status | Observed Contents & Notes | Classification |
| --- | --- | --- | --- | --- |
| Active branch `feature/crypto-integration` (`origin/feature/crypto-integration`) | `394fe765ad26eee8cb30eeaf56ab251508f8ead7` | Clean working tree (`status --short --branch` clean) | Latest Member 1 commit (`member-inegration` on top of `dc1f5be` handoff, `bb55e84` key-resolver & atomic adapter, `c30249d` security gate, `1074de9` integration docs, `9bca839`, `480e330`, `05c5d67`, `f51e656`). Holds `supabase/migrations/20261227181308_create_evidence_events.sql` and staged `docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql`. | `VERIFIED` |
| Takeover branch `takeover/database-schema` (local only) | `569913126c0ca957b43ce39ab7508b0cc63effa3` | Created cleanly at Member 3 baseline | Points to the exact `origin/feature/database-schema` commit without modifying, rebasing, or checking out over `feature/database-schema` or `WorkFlow-Atlas`. | `VERIFIED` |
| `origin/feature/database-schema` | `569913126c0ca957b43ce39ab7508b0cc63effa3` | Untouched remote baseline (5 commits ahead of `main` `6cf3a0a`) | Authored by `Samarth-Kathar` (`docs: add infrastructure verification plan`). Contains only `types/evidence.ts`, `docs/database-schema-review.md`, and the 153-line base `docs/infrastructure-verification-plan.md`. Contains **no SQL migrations**, no `package.json`, and no backend handlers. | `VERIFIED` |
| `main` / `origin/main` | `6cf3a0acc28c0fe8f946f3ca3361e9dba5538098` | Baseline ancestor (`Add evidence types`) | Common fork ancestor for `feature/database-schema`, `feature/evidence-validation`, and `feature/frontend-dashboard`. | `VERIFIED` |
| `origin/feature/evidence-validation` | `47390eafe967882a2c0989f461ea519c723b3a10` | Unmerged Member 2 remote branch (2 commits ahead of `main`) | Implements `POST /api/v1/evidence/validate`, `SupabaseValidationAuthenticator`, and `SupabaseValidationRepository` (`evidence_validation_results`) using `node --experimental-strip-types --test`. Reported commit `a55f3eb` is not present on this ref. | `VERIFIED` |
| `origin/integration/frontend-reconciliation` | `ccd1fc6e2d007e8111c6c31bc232e4f4a2c26a5c` | Unmerged Member 4 reconciliation branch (includes `origin/feature/frontend-dashboard` `6621dee`) | Diverged from `6cf3a0a`; implements `app/candidate/*`, `app/employer/*`, `app/reviewer/*` behind `NEXT_PUBLIC_EVIDENCE_API_READS=false` using `node --test`. | `VERIFIED` |
| Worktree `WorkFlow-Atlas-crypto` (detached HEAD) | `85c19c4bfd3eae0b2a8e3e49763dde4e18485637` | Accepted Layer 1 crypto baseline | Preserves the 6 frozen Layer 1 files (`types/crypto.ts`, `lib/crypto/canonicalize.ts`, `lib/crypto/hash.ts`, `lib/crypto/key-resolver.ts`, `lib/crypto/verify.ts`, `tests/crypto-verify.test.ts`). | `VERIFIED` |

**Plan diff between Member 3 baseline and `feature/crypto-integration` (`VERIFIED`):** `docs/infrastructure-verification-plan.md` expanded from 153 lines (`5699131`) to 189 lines (`1537e7a` -> `394fe76`, `+36` lines) by adding explicit `Proposed continuity protocol` (§2), `Proposed ordering and identity` (§3), `Proposed expiry policy` (§4), `Proposed durability protocol` (§5), `Proposed deletion gate` (§7), `Proposed rollback protocol` (§8), and the 7-row `Additional failure-injection scenarios` table (§9), alongside `docs/infrastructure-readiness-assessment.md` (`019e765`).

**Takeover branch rationale:** Keeping `takeover/database-schema` pinned at `5699131` preserves Member 3's exact starting lineage while Phase 1 audit outputs live on `feature/crypto-integration` (`394fe76`); Phase 2 SQL migrations must reconcile `takeover/database-schema` onto the active `feature/crypto-integration` contract (because `5699131` predates `supabase/migrations/20261227181308_create_evidence_events.sql` and Member 1's TypeScript/adapter contracts).

---

## 2. Actual Database Inventory

Read-only SQL and catalog inspection on live Supabase project `avpyrhawufdxgzbnqfhd` (`PostgreSQL 17.12.0.012`) established the exact deployed state:

- **Tables in `public` (`VERIFIED`):** Exactly **1 table**: `public.evidence_events` (`0` rows).
- **Columns & constraints on `public.evidence_events` (`VERIFIED`):** Matches [supabase/migrations/20261227181308_create_evidence_events.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/supabase/migrations/20261227181308_create_evidence_events.sql):
  - Columns (all `NOT NULL`, no defaults except `id`):
    - `id uuid` (`default gen_random_uuid()`)
    - `persona text`
    - `event_type text`
    - `title text`
    - `description text`
    - `timestamp timestamptz`
    - `duration_minutes integer` (`int4`)
    - `source text`
    - `evidence_reference text`
  - Constraints (8 total: 1 PK, 7 CHECK, **0 foreign keys**):
    - `evidence_events_pkey`: `PRIMARY KEY (id)`
    - `evidence_events_persona_check`: `persona IN ('genuine', 'padded', 'scripted')`
    - `evidence_events_event_type_check`: `event_type IN ('task_completed', 'workflow_built', 'bug_resolved', 'artifact_produced')`
    - `evidence_events_title_check`: `char_length(title) BETWEEN 1 AND 200`
    - `evidence_events_description_check`: `char_length(description) BETWEEN 1 AND 4000`
    - `evidence_events_duration_minutes_check`: `duration_minutes > 0`
    - `evidence_events_source_check`: `source IN ('synthetic', 'rings')`
    - `evidence_events_evidence_reference_check`: `char_length(evidence_reference) BETWEEN 1 AND 2048`
- **Indexes in `public` (`VERIFIED`):**
  - `evidence_events_pkey` (`btree (id)`)
  - `evidence_events_timestamp_id_idx` (`btree ("timestamp" DESC, id DESC)`)
- **Functions & triggers in `public` (`VERIFIED`):** `0` custom functions (`pg_proc` empty in `public`); `0` triggers in `public`.
- **Migration history (`supabase_migrations.schema_migrations`, `VERIFIED`):** 1 entry only: `20261227181308` (`create_evidence_events`).
- **Auth, Vault & Extensions (`VERIFIED`):**
  - `auth.users`: `0` rows.
  - `vault.secrets`: `0` rows.
  - `pg_extension`: `pg_stat_statements (1.11)`, `pgcrypto (1.3)`, `plpgsql (1.0)`, `supabase_vault (0.3.2)`, `uuid-ossp (1.1)`.
- **WAL & Replication Settings (`VERIFIED`):**
  - `wal_level = logical`, `max_replication_slots = 5`, `max_wal_senders = 5`.
  - `pg_replication_slots`: empty (`[]`).
  - `pg_publication`: `supabase_realtime` (`puballtables = false`).
- **Local Runtime Environment (`.env.local`, keys inspected without reading secrets, `VERIFIED`):**
  - Present: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
  - Missing: `SUPABASE_ANON_KEY`, `WORKFLOW_ATLAS_SIGNING_KEY_ID`, `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`, `WORKFLOW_ATLAS_PUBLIC_KEYS_JSON`.

---

## 3. Missing Tables, Columns, Constraints and Indexes

Every persistence object beyond the single `public.evidence_events` base table is **absent from the live database** (`VERIFIED`):

| Object | Required Additions / State | Classification | Source / Basis |
| --- | --- | --- | --- |
| `public.evidence_events` ownership & ordering | Missing `candidate_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT`, `actor_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT`, server-generated `inserted_at timestamptz NOT NULL DEFAULT now()`, composite index `(candidate_id, timestamp DESC, id DESC)`, and actor/candidate parity check for self-submissions once writers deploy. | `BLOCKED` / `PROPOSED` | `docs/database-schema-review.md` §2-§3; `docs/evidence-api-security-remediation-plan.md` |
| `public.crypto_signing_keys` | Table missing. Required by `SupabaseKeyResolver`, `GET /api/crypto/keys/[keyId]`, and `create_evidence_proof_atomic` (`status`, SPKI PEM/DER check rejecting `PRIVATE KEY`, lifecycle window checks). | `PROPOSED` / `BLOCKED` | `docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql` |
| `public.evidence_proofs` | Table missing. Needs `evidence_proofs_candidate_created_idx`, `evidence_proofs_evidence_ids_gin_idx`, `UNIQUE (candidate_id, idempotency_key)`, and partial unique index `evidence_proofs_active_digest_uidx (candidate_id, key_id, request_digest) WHERE status = 'active'`. | `PROPOSED` / `BLOCKED` | `docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql` |
| `public.evidence_proof_items` | Table missing. Join table (`proof_id`, `evidence_id REFERENCES public.evidence_events(id) ON DELETE RESTRICT`, `position`) giving relational immutability on evidenced rows. | `PROPOSED` / `BLOCKED` | `docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql` |
| `public.evidence_disclosures` | Table missing. Requires `evidence_disclosures_grantee_idx` plus **missing integrity constraints identified in this audit**: `CHECK (candidate_id <> grantee_id)`, `CHECK (expires_at IS NULL OR expires_at > created_at)`, `CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))`, and duplicate/existence protection for `evidence_ids` (arrays cannot enforce element-level FKs in Postgres). | `PROPOSED` / `BLOCKED` | Proposal in `20261229000000_atomic_proof_persistence.sql` + new audit hardening |
| `public.proof_audit_events` | Table missing. Needs `proof_audit_events_proof_occurred_idx`, `proof_audit_events_actor_occurred_idx`, plus an **explicit `BEFORE UPDATE OR DELETE` immutability trigger** (missing from current proposal, which relies solely on grant omission and can be bypassed by `service_role` misuse). | `PROPOSED` / `BLOCKED` | Proposal in `20261229000000_atomic_proof_persistence.sql` + new audit hardening |
| `public.create_evidence_proof_atomic(...)` RPC | Function missing in live `public` (`0` functions). Required for atomic `evidence_proofs` + `evidence_proof_items` persistence and advisory-locked idempotency. | `PROPOSED` / `BLOCKED` | `docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql` |
| `public.evidence_validation_results` | Table missing. Required by Member 2 (`POST /api/v1/evidence/validate`); schema alignment still pending between Member 2 (`47390ea`) and Member 3's register (§5). | `PROPOSED` / `BLOCKED` | `origin/feature/evidence-validation@47390ea:docs/evidence-validation.md`; `docs/database-schema-review.md` §5 |
| `public.evidence_files` & `public.file_removal_jobs` | Tables missing (no SQL DDL authored yet). Needed only when actual object storage uploads replace plain metadata/text `evidence_reference`. | `PROPOSED` | `docs/database-schema-review.md` §4, §9.3, §11 |

---

## 4. RLS and Privilege Findings

1. **`public.evidence_events` is unprotected (`VERIFIED`, CRITICAL):**
   - `pg_class` confirms `relrowsecurity = false` and `relforcerowsecurity = false`.
   - `pg_policies` in schema `public` is empty (`[]`).
   - `supabase_mcp:get_advisors(type: "security")` reports active `rls_disabled_in_public` (`level: "ERROR"`, lint `0013_rls_disabled_in_public`).
2. **Over-broad role grants on `public.evidence_events` (`VERIFIED`, CRITICAL):**
   - `information_schema.role_table_grants` confirms `anon`, `authenticated`, and `service_role` each hold `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, and `TRIGGER`.
3. **Permissive `pg_default_acl` in schema `public` (`VERIFIED`, CRITICAL):**
   - Default privileges owned by `postgres` and `supabase_admin` in schema `public` automatically grant `arwdDxtm` (`ALL`) on new tables (`r`), `X` (`EXECUTE`) on functions (`f`), and `rwU` on sequences (`S`) to `anon` and `authenticated`.
   - `pg_namespace` ACL on `public` grants `USAGE` (`=U`, `anon=U`, `authenticated=U`, `service_role=U`).
   - **Impact:** Creating any new table or `SECURITY DEFINER` function without fixing `pg_default_acl` AND executing explicit `REVOKE ALL ... FROM PUBLIC, anon, authenticated` immediately exposes it via PostgREST/RPC.
4. **Application API `service_role` RLS bypass (`VERIFIED`, CRITICAL):**
   - [lib/supabase/server.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/server.ts) instantiates `getSupabaseClient()` with `SUPABASE_SERVICE_ROLE_KEY`, which bypasses PostgreSQL RLS unconditionally.
   - [app/api/evidence/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/route.ts), [app/api/evidence/[id]/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/%5Bid%5D/route.ts), [lib/evidence/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts), and [lib/evidence/repository.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/repository.ts) perform **zero Bearer JWT authentication**, zero candidate ownership checks, zero employer disclosure checks, and zero `candidate_id IS NULL` legacy exclusion. Enabling RLS alone will **not** secure `/api/evidence*`.
5. **Proof & Validation API privilege separation (`VERIFIED` in source / `UNVERIFIED` live):**
   - [lib/proof/runtime.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts) and Member 2's [lib/validation/supabase.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/validation/supabase.ts) verify `Authorization: Bearer <jwt>` against `/auth/v1/user` using `SUPABASE_ANON_KEY`, then write via `SUPABASE_SERVICE_ROLE_KEY` after authorization checks. Because `.env.local` omits `SUPABASE_ANON_KEY`, live authentication fails closed (`503`).
   - Direct PostgREST writes to `evidence_events` by `authenticated` (`INSERT WITH CHECK (candidate_id = (select auth.uid()) AND actor_id = (select auth.uid()))`) should accompany `SELECT` policies so a user-scoped client (`SUPABASE_ANON_KEY` + user JWT) enforces RLS at the database engine for `GET /api/evidence*` and `POST /api/evidence`, while `SUPABASE_SERVICE_ROLE_KEY` stays strictly confined to tamper-sensitive server writes (`evidence_proofs`, `proof_audit_events`, `evidence_validation_results`, `crypto_signing_keys`) and `create_evidence_proof_atomic`.
   - `evidence_events` `SELECT` policy for employers must join `evidence_disclosures` (`d.candidate_id = evidence_events.candidate_id AND d.grantee_id = (select auth.uid()) AND d.status = 'active' AND d.revoked_at IS NULL AND (d.expires_at IS NULL OR d.expires_at > now()) AND evidence_events.id = ANY(d.evidence_ids)`), which naturally excludes `candidate_id IS NULL` rows because SQL `NULL = uuid` evaluates to unknown/false.

---

## 5. Storage Findings

1. **Zero Storage Provisioning (`VERIFIED`):**
   - `storage.buckets` contains `0` rows (`[]`).
   - `storage.objects` contains `0` rows.
   - `storage.*` tables (`buckets`, `objects`, `s3_multipart_uploads`, etc.) have `relrowsecurity = true` (`relforcerowsecurity = false`), while `pg_policies` where `schemaname = 'storage'` is empty (`[]` — `0` user policies).
2. **Metadata-Only Evidence Model Currently Implemented (`VERIFIED`):**
   - Member 1 (`public.evidence_events`) stores a plain descriptive/reference text string `evidence_reference` (`1..2048` chars), not a Storage object key or bucket FK.
   - Member 2 (`origin/feature/evidence-validation@47390ea`) validates optional JSON `file` metadata (`fileName`, `contentType` restricted to PDF/JPEG/PNG/plain text, `sizeBytes` `<= 10 MiB`) and explicitly documents in `docs/evidence-validation.md`: *"The endpoint validates metadata only; upload byte inspection and malware scanning belong to the evidence storage/upload boundary."*
3. **Missing Storage Security Controls (`BLOCKED` before file uploads can launch):**
   - No private bucket, no signed upload/download authorization bound to `candidate_id` or active `evidence_disclosures`, no magic-byte/MIME inspection, no `evidence_files` table linking `(bucket, object_key)` + object identity (`version`/immutable non-reused UUID path) + `event_id` (`ON DELETE RESTRICT`), and no `file_removal_jobs` table exist.

---

## 6. Compatibility Issues with Members 1 and 2

1. **`create_evidence_proof_atomic` depends on unmigrated `public.evidence_events.candidate_id` (`VERIFIED`, HIGH):**
   - [docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql) queries `e.candidate_id` on `public.evidence_events` (`e.candidate_id is not null and e.candidate_id = p_candidate_id`). Promoting that migration before adding `candidate_id` to `evidence_events` will fail.
2. **Runtime handler uses non-atomic `SupabaseProofRepository` (`VERIFIED`, HIGH):**
   - [lib/proof/runtime.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts) (`createRuntimeProofHandlers`) still instantiates `new SupabaseProofRepository(client)` (two separate HTTP inserts) instead of `SupabaseAtomicProofRepository` (`lib/supabase/crypto-adapters.ts`). Must switch over as soon as `create_evidence_proof_atomic` is migrated.
3. **Subtle idempotency edge case & error mapping in `create_evidence_proof_atomic` + `SupabaseAtomicProofRepository` (`VERIFIED`, MEDIUM):**
   - When `p_reuse_active_by_digest = true`, step 3 of `create_evidence_proof_atomic` returns the existing active row found by `(candidate_id, key_id, request_digest)` under a *new* `idempotency_key` with `idempotent_replay = true`, without recording that second `idempotency_key`. Reusing that second `idempotency_key` with a different payload later will not detect conflict unless tracked separately. Also, `SupabaseAtomicProofRepository` translates SQLSTATE `23505` / `IDEMPOTENCY_CONFLICT` to `ProofIdempotencyConflictError`, whereas `42501`/`22023` RPC exceptions become generic `Error("Atomic proof persistence failed")` -> `503 SERVICE_UNAVAILABLE` instead of `403`/`400` if upstream handler guards are bypassed.
4. **Module path collision & validation field bounds (`feature/crypto-integration` vs `47390ea`, `VERIFIED`, HIGH):**
   - Both branches define `lib/validation/evidence.ts` with incompatible exports.
   - Live `public.evidence_events` constraints and Member 1 schemas (`createEvidenceSchema`, [evidence-reconciliation.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/contracts/evidence-reconciliation.ts)) require `id` as UUID, `duration_minutes > 0` (`1..2147483647`), offset ISO-8601 `timestamp`, `title` `<= 200`, `description` `<= 4000`, `evidence_reference` `<= 2048`.
   - Member 2 (`47390ea`) accepts non-UUID strings for `event.id` (e.g., `"evt-1"`), `durationMinutes >= 0`, `Date.parse`, and unbounded trimmed strings. Passing Member 2-validated `durationMinutes = 0` or `"evt-1"` into `public.evidence_events` fails PostgreSQL CHECK/UUID constraints.
5. **`evidence_validation_results` schema mismatch (`47390ea` vs `5699131`, `VERIFIED`, HIGH):**
   - Member 2's `SupabaseValidationRepository` (`47390ea:lib/validation/supabase.ts`) writes `event_id` (as text) and `failure_reasons` (`jsonb`). Member 3's register (`docs/database-schema-review.md` §5 & §9.6) recommends retaining submitted text (`submitted_event_id text`) alongside a nullable resolved FK (`event_id uuid REFERENCES public.evidence_events(id)`) and aligning `issues` vs `failure_reasons`. Either Member 2's repository must be updated alongside the migration, or DB columns must keep Member 2's expected names while adding nullable `resolved_evidence_id uuid`.
6. **Validation-to-evidence/proof workflow order (`BLOCKED` decision):**
   - No contract specifies whether `POST /api/v1/evidence/validate` runs before `POST /api/evidence` or after, or whether `POST /api/proofs` must reject events without a `validated` row.
7. **Disclosure grantee identity & Evidence API filter (`VERIFIED` / `PROPOSED`, MEDIUM):**
   - `evidence_disclosures` and `SupabaseDisclosureRepository` assume `grantee_id` maps 1:1 to `auth.users(id)`. Supporting shared multi-reviewer employer organizations later will require an org/membership indirection.
   - Member 3's register (§3) notes optional `?candidateId=` filtering for `GET /api/evidence`, whereas security remediation restricts a candidate to `actor.userId` (`403` on mismatched `?candidateId=`) and an employer strictly to a valid `disclosureId`.

---

## 7. Assessment of the Ten Infrastructure Verification Sections (and Additional Requirements)

### 7.1 Architectural Finding: Snapshot / Change-Stream Infrastructure (`NOT APPLICABLE` for Current Architecture)

Sections 2–6, 8, and 9 of Member 3's `docs/infrastructure-verification-plan.md` (along with the `1537e7a` continuity/expiry/durability/rollback protocols and CDC failure-injection scenarios) specify a **logical-replication snapshot, WAL durable spool, 7-day (`604,800 s`) deletion-marker replay pipeline, and dual-writer cutover/rollback machinery** intended for backfilling a pre-existing high-volume table while legacy writers mutate rows concurrently.

**Live metadata refutes that precondition in WorkFlow-Atlas right now (`VERIFIED`):**
- `public.evidence_events` has **0 rows**, `auth.users` has **0 rows**, `storage.buckets` has **0 rows**, and `pg_replication_slots` is empty (`[]`).
- The deployment uses a **single Supabase PostgreSQL 17.12 database** with Next.js route handlers as the sole intended writers.
- There are **zero legacy unowned rows to backfill**, zero concurrent external writers, and zero inter-database replication pipelines in the product workflow (`Candidate Auth -> Submit Evidence -> Validate -> Canonicalize & Sign Ed25519 -> Persist Proof -> Share Disclosure -> Employer Verify & Audit`).
- Even on Supabase Pro/Team platforms, maintaining long-lived logical replication slots over WAL carries slot-retention risk (unbounded WAL disk accumulation and replication failure if consumers stall), which is unnecessary overhead when transactional single-DB DDL migrations (`BEGIN ... COMMIT`) achieve full schema/RLS cutover cleanly on empty tables.
- Therefore, external CDC/WAL spool infrastructure is **NOT APPLICABLE** to the immediate rollout (unless a populated legacy production dataset with unowned rows is later introduced before cutover, in which case CDC/write-pause becomes `REQUIRED BEFORE PRODUCTION`).

### 7.2 Classification of All 10 Verification Plan Sections

| Plan Section | Scope Summary | Classification | Justification & Notes |
| --- | --- | --- | --- |
| **§1. PostgreSQL and Supabase prerequisites** | Record PostgreSQL/Supabase versions, owners, supported features, permissions, storage, and restrictions. | **`REQUIRED NOW` (`VERIFIED` partially; ops owners `UNVERIFIED`)** | PostgreSQL `17.12.0.012`, `wal_level = logical`, `storage.*` schema, extensions, and `pg_default_acl` are now verified. Infrastructure/ops owners for credential management and retention remain to be formally designated. |
| **§2. Snapshot and change-stream boundary consistency** (+ *Proposed continuity protocol*) | Paired snapshot export + logical replication slot + transaction spanning boundary + abort/restart rehearsal. | **`NOT APPLICABLE`** (now) / **`OPTIONAL / FUTURE`** / **`UNVERIFIED`** | Current database has `0` rows and 1 PostgreSQL instance; no multi-writer backfill boundary is needed. Only relevant if unowned production data exists prior to deploying ownership columns. |
| **§3. Change-capture completeness and continuity** (+ *Proposed ordering and identity*) | Capture inserts/multi-updates/deletes/reinsertions in commit order, discard aborts, deduplicate redeliveries. | **`NOT APPLICABLE`** (now) / **`OPTIONAL / FUTURE`** / **`UNVERIFIED`** | Single PostgreSQL ACID transactions already order writes directly without an external change-capture consumer. |
| **§4. Retention and capacity measurement** (+ *Proposed expiry policy*) | Measure capture byte/sec, size 7-day (`604,800 s`) rollback spool budget + WAL separately. | **`NOT APPLICABLE`** for CDC spool (`7-day` window **`UNVERIFIED`**); **`REQUIRED BEFORE PRODUCTION`** for normal DB/audit/file retention sizing | WAL spool retention metrics do not apply without CDC consumers. Normal growth planning for `proof_audit_events`, `evidence_proofs`, and future storage buckets is required before production launch. |
| **§5. Durable spool and checkpoint ordering** (+ *Proposed durability protocol*) | External spool persistence before capture ack; receipt + atomic checkpoint ordering. | **`NOT APPLICABLE`** (now) / **`OPTIONAL / FUTURE`** / **`UNVERIFIED`** | Proof generation uses in-transaction PostgreSQL atomicity (`create_evidence_proof_atomic`) rather than an external spool consumer. (Async file-removal jobs use a PostgreSQL job table if/when storage is enabled — see §7.) |
| **§6. Deletion-marker persistence** | Persist deletion markers in spool to prevent resurrection during backfill replay. | **`NOT APPLICABLE`** (now) / **`OPTIONAL / FUTURE`** / **`UNVERIFIED`** | Without backfill replay across databases, PostgreSQL foreign keys (`ON DELETE RESTRICT`) prevent orphan proofs/evidence directly. |
| **§7. Object identity and file lifecycle** (+ *Proposed deletion gate*) | Version/identity-verified object deletion, prevent concurrent replacement race, preserve shared objects, reconcile abandoned jobs. | **`OPTIONAL / FUTURE`** for metadata-only text phase; **`REQUIRED BEFORE PRODUCTION`** once binary file uploads are enabled; **`UNVERIFIED`** | Currently `0` storage buckets exist and only `evidence_reference` text / JSON metadata are implemented. Must be verified in staging before enabling binary file deletion/replacement in Storage. |
| **§8. Synthetic backfill, cutover and rollback** (+ *Proposed rollback protocol*) | Bounded backfill batches, write barrier, reconciled IDs/counts, rollback to prior contract with post-cutover write preservation. | **`REQUIRED BEFORE PRODUCTION`** (simplified **DDL cutover & schema rollback**); CDC backfill steps **`NOT APPLICABLE`**; **`UNVERIFIED`** | Schema migrations require rehearsed transactional forward + documented rollback scripts and `create_evidence_proof_atomic` + RLS verification on staging, without needing CDC backfill batches on a `0`-row table. |
| **§9. Failure-injection matrix** (+ *7 Additional failure-injection scenarios*) | 10 core scenarios + 7 added (`1537e7a`) rehearsals covering snapshot loss, spool corruption, capacity exhaustion, abandoned removal job, concurrent replacement, interrupted cutover, incompatible post-cutover write. | **Split:** **CDC/spool scenarios `NOT APPLICABLE` / `OPTIONAL / FUTURE`**; **File-removal/replacement scenarios `REQUIRED BEFORE PRODUCTION`** once file storage is enabled; **DB atomic/RLS/lock-rollback failures `REQUIRED NOW`** (new infrastructure test gap); all **`UNVERIFIED`** | Existing §9 scenarios heavily test CDC spool recovery; we must supplement them with **Supabase RLS, `create_evidence_proof_atomic` rollback/idempotency race, and DB key revocation** failure tests immediately. |
| **§10. Evidence and verification gate** | Record exact versions, boundaries, test outputs, owner sign-offs; never mark verified without evidence. | **`REQUIRED NOW`** | Governance gate ensuring Phase 2 migrations and RLS/RPC checks are only marked `ACCEPTED` with real observed test outputs against live/staging PostgreSQL. |

### 7.3 Classification of the Three Additional Lifecycle Requirements (`docs/database-schema-review.md` §11)

Member 3's design register explicitly tracks three pending non-blocking lifecycle requirements in §11 (also reflected in `§7`/`1537e7a`):

1. **File-removal state transitions** (`pending -> processing -> completed | retry_wait -> manual_review`, abandoned job outcome reconciliation before retry): **`OPTIONAL / FUTURE`** while evidence references remain text/metadata only; **`REQUIRED BEFORE PRODUCTION`** before automated Storage object deletion is enabled; **`UNVERIFIED`**.
2. **Shared-file deletion responsibility** (1:many single ownership vs shared join table, last-retained-association coordination under concurrent attachments): **`NOT APPLICABLE`** unless cross-event file sharing is approved (Member 3 §9.4 recommends starting cleanly with 1:many single ownership + unique `(bucket, object_key)`); **`REQUIRED BEFORE PRODUCTION`** only if multi-event file sharing is adopted; **`UNVERIFIED`**.
3. **Supersession semantics** (immutable new file record preserving original ID + nullable cycle-free predecessor FK vs unlinked replacements, historical validation linkage): **`OPTIONAL / FUTURE`** (deferrable for MVP unless file replacement/version history UI is required, as long as objects are never overwritten in place silently); **`UNVERIFIED`**.

---

## 8. Prioritized Implementation Plan (for Phase 2 After Approval)

Priority follows security risk and cross-member unblocking order:

| Priority | Task | Security & Integrity Controls Enforced | Blocking Dependencies |
| --- | --- | --- | --- |
| **P0 (Immediate)** | **Harden `public` schema defaults and `public.evidence_events` ownership + RLS** | Revoke `ALL` from `anon`, `authenticated`, `PUBLIC` on `evidence_events`; restrict `pg_default_acl` in `public` so future tables/functions do not leak to `anon`/`authenticated`; add `candidate_id uuid`, `actor_id uuid` (`ON DELETE RESTRICT`), `inserted_at timestamptz`, index `(candidate_id, timestamp DESC, id DESC)`; enable RLS allowing candidates to `SELECT`/`INSERT` only `candidate_id = (select auth.uid()) AND actor_id = (select auth.uid())`, explicitly excluding `NULL`. (`disclosure` SELECT policy added with `evidence_disclosures` in P1 or as soon as disclosures exist.) | Approval to start Phase 2 |
| **P1 (Immediate)** | **Deploy crypto, proof, disclosure & audit schema + atomic RPC** | Create `crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`, partial unique index `evidence_proofs_active_digest_uidx`, and `public.create_evidence_proof_atomic(...)` (`SECURITY DEFINER`, `search_path = pg_catalog, public`, `pg_advisory_xact_lock`, rejecting `NULL` ownership and inactive keys). Add audit immutability trigger (`BEFORE UPDATE OR DELETE` raise exception) and disclosure invariant checks (`candidate_id <> grantee_id`, `status`/`revoked_at` parity, `expires_at > created_at`). Add `evidence_events_select_disclosed` RLS policy. | P0 (`candidate_id` column on `evidence_events`) |
| **P1 (Immediate)** | **Deploy reconciled `evidence_validation_results` table** | Add RLS + `REVOKE ALL` from `anon`/`authenticated`, `SELECT` policy for `actor_id = (select auth.uid())`, `UNIQUE (actor_id, idempotency_key)`, service-role-only inserts. Reconcile `event_id` (`submitted_event_id` + nullable FK vs `text`) and `issues` vs `failure_reasons`. | Cross-member agreement with Member 2 (`47390ea`) on column names & validation bounds |
| **P1 (Immediate)** | **Provision runtime Auth/Signing configuration & test principals** | Add `SUPABASE_ANON_KEY`, provision server-only Ed25519 signing key (`WORKFLOW_ATLAS_SIGNING_KEY_ID`, `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM`), insert matching active SPKI row into `crypto_signing_keys`, configure candidate/employer Auth test users with server-controlled `app_metadata.role`. | Environment/Vault access from project owner |
| **P2 (Backend Integration)** | **Harden `/api/evidence*`, enable `SupabaseAtomicProofRepository`, implement `/api/disclosures*`, reconcile Member 2 branch** | Authenticate `/api/evidence*` with Bearer JWT; enforce user-scoped Supabase client (`SUPABASE_ANON_KEY` + user token) for evidence reads/writes so DB RLS enforces candidate ownership & disclosure scope; eliminate unscoped `service_role` reads; switch `lib/proof/runtime.ts` to `SupabaseAtomicProofRepository`; add `POST`/`GET`/`DELETE /api/disclosures*`; fix `durationMinutes` / `event.id` mismatch with Member 2. | P0 + P1 (`evidence_events.candidate_id`, `create_evidence_proof_atomic`, `SUPABASE_ANON_KEY`) |
| **P3 (Verification)** | **Run live Supabase RLS, RPC concurrency & E2E acceptance suite** | Verify `anon` denied everywhere, cross-candidate isolation, active/expired/revoked disclosure enforcement via real JWTs, atomic rollback & conflict codes, key revocation overriding stale env, immutable audit triggers, zero security advisor errors. | P0, P1, P2 |
| **P4 (Deferred / Conditional)** | **Storage bucket, `evidence_files` registry & removal-job lifecycle** | Only if binary file uploads are required for MVP: create private `evidence-files` bucket (`10 MiB` limit, strict MIME allowlist), `evidence_files` table (`candidate_id`, `event_id ON DELETE RESTRICT`, `UNIQUE (bucket, object_key)` with immutable UUID object keys), Storage RLS, and `file_removal_jobs` table + §7/§11 removal verification tests. | Scope confirmation on binary uploads vs metadata-only MVP |

---

## 9. Proposed Migration Sequence (`PROPOSED` — NOT APPLIED)

All DDL migrations are designed transactional (`BEGIN ... COMMIT` via Supabase migration runner) for the current `0`-row database, avoiding live data loss while keeping clean rollback paths (gated by retention checks if run after synthetic/test data is seeded):

1. **`20261229010000_harden_public_defaults_and_evidence_ownership.sql` (`PROPOSED`):**
   - `ALTER DEFAULT PRIVILEGES IN SCHEMA public` (and `REVOKE ALL ON TABLE public.evidence_events FROM PUBLIC, anon, authenticated`).
   - `ALTER TABLE public.evidence_events ADD COLUMN candidate_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT, ADD COLUMN actor_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT, ADD COLUMN inserted_at timestamptz NOT NULL DEFAULT now()`.
   - Add `CHECK ((candidate_id IS NULL AND actor_id IS NULL) OR (candidate_id IS NOT NULL AND actor_id = candidate_id))` (preserves legacy `NULL` isolation while enforcing candidate self-submission parity for new rows; once compatible writers deploy and `0` NULL rows remain or an exception policy is approved, require `NOT NULL` on writes via trigger/RLS `WITH CHECK`).
   - Create `evidence_events_candidate_timestamp_id_idx ON public.evidence_events (candidate_id, "timestamp" DESC, id DESC)`.
   - `ALTER TABLE public.evidence_events ENABLE ROW LEVEL SECURITY;`; `GRANT SELECT, INSERT ON public.evidence_events TO authenticated;` `GRANT ALL ON public.evidence_events TO service_role;`.
   - Create policies `evidence_events_select_own` (`candidate_id = (select auth.uid())`) and `evidence_events_insert_own` (`candidate_id = (select auth.uid()) AND actor_id = (select auth.uid())`) — explicitly excludes `candidate_id IS NULL` for `anon`/`authenticated`.
2. **`20261229020000_create_crypto_proof_disclosure_audit_and_atomic_rpc.sql` (`PROPOSED` — derived from [20261229000000_atomic_proof_persistence.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql)):**
   - Create `crypto_signing_keys`, `evidence_proofs` (plus `evidence_proofs_active_digest_uidx`), `evidence_proof_items`, `evidence_disclosures` (with added `CHECK (candidate_id <> grantee_id)`, `CHECK (expires_at IS NULL OR expires_at > created_at)`, `CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))`, and `CHECK (cardinality(evidence_ids) BETWEEN 1 AND 1000)` + disclosure item uniqueness trigger/check), `proof_audit_events` (with `BEFORE UPDATE OR DELETE` immutability trigger raising `42501`), and `public.create_evidence_proof_atomic(...)`.
   - Enable RLS and explicit `REVOKE ALL ... FROM PUBLIC, anon, authenticated` + scoped `SELECT` policies on all 5 tables.
   - Add `evidence_events_select_disclosed` policy on `public.evidence_events` referencing active non-revoked non-expired `evidence_disclosures`.
   - Add candidate `INSERT`/`UPDATE` policies or server RPC/API path for `evidence_disclosures` (confirming whether disclosures write via user RLS or authenticated `service_role` API handler).
3. **`20261229030000_create_evidence_validation_results.sql` (`PROPOSED` — blocked on Member 2 reconciliation):**
   - Create `public.evidence_validation_results` with RLS enabled, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, `GRANT SELECT ... TO authenticated`, `GRANT ALL ... TO service_role`, `SELECT` policy (`actor_id = (select auth.uid())`), `UNIQUE (actor_id, idempotency_key)`, and reconciled `event_id`/`submitted_event_id` + `issues`/`failure_reasons` columns aligned with Member 2's repository.
4. **`20261229040000_create_evidence_files_and_storage_policies.sql` (`PROPOSED` — deferred/conditional on file upload scope):**
   - Create private `storage.buckets` entry (`evidence-files`, MIME allowlist `application/pdf`, `image/jpeg`, `image/png`, `text/plain`, size limit `10485760`), `public.evidence_files` (`UNIQUE (bucket_id, object_key)`, `event_id uuid REFERENCES public.evidence_events(id) ON DELETE RESTRICT`, `candidate_id uuid`), `public.file_removal_jobs`, and Storage object RLS policies enforcing `<candidate_id>/<file_uuid>/<filename>` non-reused key paths and disclosed employer read access.

---

## 10. Risks, Blockers and Acceptance Tests

### 10.1 Blockers (with Owners)

1. **Missing Supabase Anon Key & Signing Credentials (`BLOCKED` — Infrastructure / Project Owner):** `.env.local` has only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; `SUPABASE_ANON_KEY`, `WORKFLOW_ATLAS_SIGNING_KEY_ID`, and `WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM` are required for live Auth verification, user-scoped RLS DB queries, and Ed25519 signing.
2. **Member 2 Validation Schema & Persistence Divergence (`BLOCKED` — Member 2 / Integration Lead):** Unreconciled `durationMinutes` (`0` vs `>= 1`), `event.id` (`text` vs `uuid`), `issues` vs `failure_reasons`, validation-before-vs-after-ingest ordering, and whether `POST /api/proofs` requires a `validated` validation record.
3. **Unresolved API & Identity Decisions (`BLOCKED` — Team / Security Review):**
   - Cross-candidate `GET /api/evidence/[id]` response code (`403 FORBIDDEN` vs non-enumerating `404 NOT_FOUND`).
   - Employer read surface (`GET /api/evidence?disclosureId=...` vs dedicated `GET /api/disclosures/{id}/evidence`).
   - Disclosure grantee identity model (`auth.users(id)` vs organization entity) and disclosure CRUD endpoint ownership.
   - Binary file upload scope for MVP vs metadata-only (`evidence_reference` + JSON metadata).
4. **Live Database Critical Security Exposure (`BLOCKED` — Phase 2 Database Work):** `public.evidence_events` currently has RLS disabled and full privileges granted to `anon`/`authenticated`. Even though the table has `0` rows today, live Evidence API traffic must remain disabled (`NEXT_PUBLIC_EVIDENCE_API_READS=false`) until P0 + P2 land.

### 10.2 Key Infrastructure & Security Risks

- **Accidental RLS Bypass (`CRITICAL`):** Leaving `/api/evidence*` on `getSupabaseClient()` (`SUPABASE_SERVICE_ROLE_KEY`) after enabling RLS will still allow full cross-tenant leaks.
- **Future Table Exposure via `pg_default_acl` (`CRITICAL`):** Any migration omitting `REVOKE ALL` until default ACLs are fixed exposes tables immediately to PostgREST `anon`.
- **Audit Log Tampering (`HIGH`):** Without a `BEFORE UPDATE OR DELETE` trigger on `proof_audit_events`, a bug in any `service_role` path could alter audit history.
- **Unnecessary Replication Slot Exhaustion (`MEDIUM` if CDC pursued unnecessarily):** Creating logical replication slots in Supabase without active continuous WAL consumers risks filling storage due to retained WAL segments, for zero benefit on a `0`-row single database.
- **Dual-`Idempotency-Key` Collision (`MEDIUM`):** Reusing active proof by digest under a second `idempotency_key` without persisting a second key alias could misclassify a subsequent distinct payload under that second `idempotency_key` — fixable by storing an idempotency alias or requiring deterministic idempotency lookup behavior in `create_evidence_proof_atomic`.

### 10.3 Required Phase 2 Acceptance Tests (`UNVERIFIED` until executed post-migration)

1. **Advisor & Privilege Gate:** `get_advisors(type: "security")` returns `0` `rls_disabled_in_public` errors; catalog query confirms `anon` has `0` privileges across all `public` tables/RPCs and `pg_default_acl` no longer grants `anon`/unprivileged `authenticated` write defaults.
2. **Database RLS Isolation Suite (using real `anon` + multiple `authenticated` JWTs):**
   - `anon` key blocked (`401`/`403`/empty) on `evidence_events`, `crypto_signing_keys`, `evidence_proofs`, `evidence_proof_items`, `evidence_disclosures`, `proof_audit_events`, `evidence_validation_results`.
   - Candidate A cannot `SELECT` or `INSERT` under Candidate B's `candidate_id` (`RLS violation`).
   - Legacy rows with `candidate_id IS NULL` (inserted in staging test fixture via privileged role) are invisible to both Candidate and Employer sessions and rejected (`42501`) by `create_evidence_proof_atomic`.
   - Employer B only sees `evidence_events` and `evidence_proofs` fully covered (`<@ d.evidence_ids`) by an active, non-revoked, unexpired disclosure where `grantee_id = Employer B`, and loses access immediately upon `revoked_at` or expiry.
3. **Atomic Proof RPC & Concurrency Tests (live PostgreSQL):**
   - Single-transaction rollback: invalid/unowned `evidence_id` or non-`active` `key_id` raises `42501` and creates `0` rows in `evidence_proofs` and `0` rows in `evidence_proof_items`.
   - Retry & conflict: identical `(candidate_id, idempotency_key, request_digest)` returns `idempotent_replay = true`; differing `request_digest` raises `23505` (`IDEMPOTENCY_CONFLICT`).
   - Parallel contention: concurrent distinct `idempotency_key` calls for same `(candidate_id, key_id, request_digest)` result in `1` active proof row enforced by `evidence_proofs_active_digest_uidx` + `pg_advisory_xact_lock`.
4. **Audit Log & Key Registry Constraints Tests:**
   - Attempting `INSERT` with `'PRIVATE KEY'` in `crypto_signing_keys.public_key_pem` fails CHECK constraint.
   - Attempting `UPDATE` or `DELETE` on `proof_audit_events` fails trigger enforcement even as `service_role`.
5. **Existing Repo Regression & Auth Tests:** `npm run typecheck`, `npm test`, `npm run build`, and live E2E Playwright/API test across `Candidate Auth -> Validate -> Create Evidence -> Atomic Sign Proof -> Create Disclosure -> Employer Verify (confirming issuerTrust: not_assessed) -> Audit Trail`.

---

## 11. Next Recommended Task (Awaiting Phase 2 Approval)

Upon approval to begin Phase 2:
1. Author **Migration 1 (`public` default ACL revocation + `public.evidence_events` ownership columns, indexes, and RLS policies)** and **Migration 2 (reconciled atomic proof/key/disclosure/audit DDL + immutability triggers + RPC)** in `supabase/migrations/` (after confirming Member 2 reconciliation options and missing env credentials).
