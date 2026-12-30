# AVRL Cycle 003 — F01 Final Policy Design & Remediation Report

**Finding ID:** `AVRL-F01` — Row-Level Security (RLS) Disabled (`0013_rls_disabled_in_public`)  
**Phase:** Final SQL Policy Design Reconciliation *(Documentation & Policy-Design Correction Only — Implementation Unauthorized; Reconciled for Member 1 `A2 + I1 + L1` Approvals)*  
**Design Status:** **`READY FOR MEMBER 1 FINAL DESIGN SIGN-OFF`** *(all Member 1 Cycle 003 binding decisions applied in exact SQL, harmonized with `A2 + I1 + L1`)*  
**F01 Implementation Status:** **`BLOCKED`** *(awaiting Member 1 final design sign-off, external prerequisites `AVRL-F04`, `AVRL-F07`, `AVRL-F02`, Option A staging provisioning, and explicit implementation authorization)*  
**Git Branch:** `security/f01-rls-remediation` (`HEAD` = `b1bd6c0ae8006a7f9593beeb9c2e2537acbc63ea`, Parent: `security/containment`)  
**Live Project Inspected (Read-Only):** `avpyrhawufdxgzbnqfhd` (`WorkFlow-Atlas`, `eu-west-1`, PostgreSQL `17.12.0.012`)

---

## 1. Member 1 Binding Design Decisions Applied

1. **Candidate Ownership (`candidate_id` Authoritative, `actor_id` Attribution Only):**
   - `candidate_id` is the authoritative ownership predicate (`candidate_id IS NOT NULL AND candidate_id = (select auth.uid())`) across `evidence_events`, `evidence_validation_results`, `evidence_proofs`, `evidence_proof_items` (via parent `p.candidate_id`), and `proof_audit_events`.
   - `actor_id` is treated strictly as attribution, **not** an independent ownership condition on candidate-owned tables. The earlier `actor_id = (select auth.uid())` checks on `evidence_events`, `evidence_validation_results`, `evidence_proofs`, and `evidence_proof_items` have been removed.
   - Under Member 1's approved **`A2` (Actor Identity)** decision, no permanent `actor_id = candidate_id` table `CHECK` constraints exist on `evidence_events` (`F04`), `evidence_validation_results` (`F07`), or `evidence_proofs` (`F07`), so `Delegated (candidate_id = self, actor_id != self)` table rows remain structurally representable for `F01` verification and future delegation, while MVP candidate self-submission (`candidate_id = actor_id = actor.userId`) is enforced in trusted API handlers **and** `F07` `SECURITY DEFINER` RPCs (`create_evidence_validation_atomic`, `ingest_validated_evidence_atomic`, `create_evidence_proof_atomic`); direct client writes remain denied on all tables.
   - *Only documented exception for `actor_id` in `SELECT`:* On `public.proof_audit_events`, [`ProofOrchestrationService.verifyStandaloneProof`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L820-L831) records standalone verification events with `candidate_id = NULL` (`actor_id = actor.userId`, `actor_role = actor.role`). Therefore:
     - For **candidates**, `candidate_id IS NULL AND actor_id = uid AND actor_role = 'candidate'` is restricted solely to `candidate_id IS NULL` standalone rows (`candidate_id = uid` governs all candidate-owned rows).
     - For **employers**, `actor_id = uid AND actor_role = 'employer'` identifies the employer's own verification actions (and requires active disclosure when `disclosure_id IS NOT NULL`).
2. **Employer Audit Access (`proof_audit_events`):**
   - Employer access to any audit event with `disclosure_id IS NOT NULL` requires the referenced disclosure in `public.evidence_disclosures` to be `status = 'active'`, `revoked_at IS NULL`, `grantee_id = (select auth.uid())`, and `(expires_at IS NULL OR expires_at > now())`.
   - Revocation or expiry immediately terminates employer access to associated audit events.
   - When `disclosure_id IS NULL`, employer access is further constrained to standalone verification rows (`proof_id IS NULL AND candidate_id IS NULL`), ensuring an employer can never view stored-proof audit records without an active disclosure.
   - Candidates cannot access `PROOF_ACCESS_DENIED` events in MVP; reviewer direct table access remains denied.
3. **Role Revocation & Fail-Closed Role Claims:**
   - Enforces singular server-controlled `app_metadata.role` (`jsonb_typeof(...) = 'string'` and exact match) on every non-deny policy; missing, `null`, array-valued, `roles[]`-only, `user_metadata`-only, and unknown claims fail closed.
   - **Required Role-Change Control:** Short JWT TTL is only a secondary bound on exposure, **not** a complete revocation mechanism. Any administrative change or revocation of `auth.users.raw_app_meta_data.role` **must** execute immediate Supabase Auth session invalidation (revoking active sessions/refresh tokens via Auth Admin API) and require token refresh / re-authentication.
4. **Proof-Item Parent Status & Disclosure Integrity (`evidence_proof_items`):**
   - Enforces parent proof ownership (`candidate_id = uid`) **or** authorized employer disclosure, parent proof `status = 'active'` (for employer access; candidates retain visibility of their own proof history), active/unrevoked/unexpired disclosure, complete proof coverage (`cardinality(p.evidence_ids) >= 1`, `cardinality(d.evidence_ids) >= 1`, `p.evidence_ids <@ d.evidence_ids`), parent proof membership (`evidence_proof_items.evidence_id = ANY(p.evidence_ids)`), and item-level disclosure membership (`evidence_proof_items.evidence_id = ANY(d.evidence_ids)`).
   - A `revoked` or `superseded` parent proof cannot become visible to employers through its `evidence_proof_items` child rows.
5. **Server-Side `crypto_signing_keys` Isolation:**
   - Zero direct `anon` or `authenticated` PostgREST access (`AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false)`), preserving the verified server-side `service_role` path (`SupabaseKeyResolver` in [`lib/proof/runtime.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/runtime.ts#L104-L108)).

---

## 2. Final Exact Proposed Policy SQL (All 8 Tables)

### 2.1 Existing Live Catalog State (`avpyrhawufdxgzbnqfhd`)
- `pg_policies` across all schemas: `[]` (`0` live policies; `0` unintentional live permissive policies).
- `public.evidence_events` (`owner = postgres`, `rolbypassrls = true`): `relrowsecurity = false`, `relforcerowsecurity = false` (`0013_rls_disabled_in_public`).
- Unapplied draft policies from `staging-migration-design.md`, `20261229000000_atomic_proof_persistence.sql`, and `emergency-containment-evidence-events.sql` are explicitly dropped below.

### 2.2 Reconciled F01-Only SQL Specification (Design Only — Not Executed / Not in `supabase/migrations/`)

```sql
begin;

-- Precondition Guard: fail closed if AVRL-F04 or AVRL-F07 schema prerequisites are absent
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'evidence_events' and column_name = 'candidate_id'
  ) then
    raise exception 'F01_PREREQUISITE_MISSING: AVRL-F04 column candidate_id missing on public.evidence_events';
  end if;

  if (
    select count(*)
    from information_schema.tables
    where table_schema = 'public'
      and table_name in (
        'evidence_validation_results',
        'crypto_signing_keys',
        'evidence_disclosures',
        'evidence_proofs',
        'evidence_proof_items',
        'evidence_proof_idempotency_aliases',
        'proof_audit_events'
      )
  ) <> 7 then
    raise exception 'F01_PREREQUISITE_MISSING: One or more AVRL-F07 tables are absent from public schema';
  end if;
end $$;

-- ============================================================================
-- TABLE 1: public.evidence_events
-- ============================================================================
alter table public.evidence_events enable row level security;
alter table public.evidence_events no force row level security;

drop policy if exists evidence_events_containment_deny_all on public.evidence_events;
drop policy if exists evidence_events_restrict_select_role on public.evidence_events;
drop policy if exists evidence_events_restrict_no_insert on public.evidence_events;
drop policy if exists evidence_events_restrict_no_update on public.evidence_events;
drop policy if exists evidence_events_restrict_no_delete on public.evidence_events;
drop policy if exists evidence_events_select_own on public.evidence_events;
drop policy if exists evidence_events_select_disclosed on public.evidence_events;

create policy evidence_events_restrict_select_role
  on public.evidence_events
  as restrictive
  for select
  to public
  using (
    (select auth.uid()) is not null
    and (select jsonb_typeof((select auth.jwt()) -> 'app_metadata' -> 'role')) = 'string'
    and ((select (auth.jwt() -> 'app_metadata' ->> 'role')) in ('candidate', 'employer'))
  );

create policy evidence_events_restrict_no_insert
  on public.evidence_events
  as restrictive
  for insert
  to public
  with check (false);

create policy evidence_events_restrict_no_update
  on public.evidence_events
  as restrictive
  for update
  to public
  using (false)
  with check (false);

create policy evidence_events_restrict_no_delete
  on public.evidence_events
  as restrictive
  for delete
  to public
  using (false);

create policy evidence_events_select_own
  on public.evidence_events
  as permissive
  for select
  to authenticated
  using (
    ((select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'candidate')
    and candidate_id is not null
    and candidate_id = (select auth.uid())
  );

create policy evidence_events_select_disclosed
  on public.evidence_events
  as permissive
  for select
  to authenticated
  using (
    ((select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'employer')
    and candidate_id is not null
    and exists (
      select 1
      from public.evidence_disclosures d
      where d.candidate_id = evidence_events.candidate_id
        and d.grantee_id = (select auth.uid())
        and d.status = 'active'
        and d.revoked_at is null
        and (d.expires_at is null or d.expires_at > now())
        and evidence_events.id = any(d.evidence_ids)
    )
  );

-- ============================================================================
-- TABLE 2: public.evidence_validation_results
-- ============================================================================
alter table public.evidence_validation_results enable row level security;
alter table public.evidence_validation_results no force row level security;

drop policy if exists evidence_validation_restrict_select_role on public.evidence_validation_results;
drop policy if exists evidence_validation_restrict_no_insert on public.evidence_validation_results;
drop policy if exists evidence_validation_restrict_no_update on public.evidence_validation_results;
drop policy if exists evidence_validation_restrict_no_delete on public.evidence_validation_results;
drop policy if exists evidence_validation_select_own on public.evidence_validation_results;

create policy evidence_validation_restrict_select_role
  on public.evidence_validation_results
  as restrictive
  for select
  to public
  using (
    (select auth.uid()) is not null
    and (select jsonb_typeof((select auth.jwt()) -> 'app_metadata' -> 'role')) = 'string'
    and ((select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'candidate')
  );

create policy evidence_validation_restrict_no_insert
  on public.evidence_validation_results
  as restrictive
  for insert
  to public
  with check (false);

create policy evidence_validation_restrict_no_update
  on public.evidence_validation_results
  as restrictive
  for update
  to public
  using (false)
  with check (false);

create policy evidence_validation_restrict_no_delete
  on public.evidence_validation_results
  as restrictive
  for delete
  to public
  using (false);

create policy evidence_validation_select_own
  on public.evidence_validation_results
  as permissive
  for select
  to authenticated
  using (
    ((select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'candidate')
    and candidate_id is not null
    and candidate_id = (select auth.uid())
  );

-- ============================================================================
-- TABLE 3: public.crypto_signing_keys
-- ============================================================================
alter table public.crypto_signing_keys enable row level security;
alter table public.crypto_signing_keys no force row level security;

drop policy if exists crypto_signing_keys_read_authenticated on public.crypto_signing_keys;
drop policy if exists crypto_signing_keys_deny_all on public.crypto_signing_keys;

create policy crypto_signing_keys_deny_all
  on public.crypto_signing_keys
  as restrictive
  for all
  to public
  using (false)
  with check (false);

-- ============================================================================
-- TABLE 4: public.evidence_disclosures
-- ============================================================================
alter table public.evidence_disclosures enable row level security;
alter table public.evidence_disclosures no force row level security;

drop policy if exists evidence_disclosures_restrict_select_role on public.evidence_disclosures;
drop policy if exists evidence_disclosures_restrict_no_insert on public.evidence_disclosures;
drop policy if exists evidence_disclosures_restrict_no_update on public.evidence_disclosures;
drop policy if exists evidence_disclosures_restrict_no_delete on public.evidence_disclosures;
drop policy if exists evidence_disclosures_select_party on public.evidence_disclosures;
drop policy if exists evidence_disclosures_select_candidate on public.evidence_disclosures;
drop policy if exists evidence_disclosures_select_employer on public.evidence_disclosures;

create policy evidence_disclosures_restrict_select_role
  on public.evidence_disclosures
  as restrictive
  for select
  to public
  using (
    (select auth.uid()) is not null
    and (select jsonb_typeof((select auth.jwt()) -> 'app_metadata' -> 'role')) = 'string'
    and ((select (auth.jwt() -> 'app_metadata' ->> 'role')) in ('candidate', 'employer'))
  );

create policy evidence_disclosures_restrict_no_insert
  on public.evidence_disclosures
  as restrictive
  for insert
  to public
  with check (false);

create policy evidence_disclosures_restrict_no_update
  on public.evidence_disclosures
  as restrictive
  for update
  to public
  using (false)
  with check (false);

create policy evidence_disclosures_restrict_no_delete
  on public.evidence_disclosures
  as restrictive
  for delete
  to public
  using (false);

create policy evidence_disclosures_select_candidate
  on public.evidence_disclosures
  as permissive
  for select
  to authenticated
  using (
    ((select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'candidate')
    and candidate_id is not null
    and candidate_id = (select auth.uid())
  );

create policy evidence_disclosures_select_employer
  on public.evidence_disclosures
  as permissive
  for select
  to authenticated
  using (
    ((select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'employer')
    and grantee_id is not null
    and grantee_id = (select auth.uid())
    and status = 'active'
    and revoked_at is null
    and (expires_at is null or expires_at > now())
  );

-- ============================================================================
-- TABLE 5: public.evidence_proofs
-- ============================================================================
alter table public.evidence_proofs enable row level security;
alter table public.evidence_proofs no force row level security;

drop policy if exists evidence_proofs_restrict_select_role on public.evidence_proofs;
drop policy if exists evidence_proofs_restrict_no_insert on public.evidence_proofs;
drop policy if exists evidence_proofs_restrict_no_update on public.evidence_proofs;
drop policy if exists evidence_proofs_restrict_no_delete on public.evidence_proofs;
drop policy if exists evidence_proofs_select_own on public.evidence_proofs;
drop policy if exists evidence_proofs_select_disclosed on public.evidence_proofs;

create policy evidence_proofs_restrict_select_role
  on public.evidence_proofs
  as restrictive
  for select
  to public
  using (
    (select auth.uid()) is not null
    and (select jsonb_typeof((select auth.jwt()) -> 'app_metadata' -> 'role')) = 'string'
    and ((select (auth.jwt() -> 'app_metadata' ->> 'role')) in ('candidate', 'employer'))
  );

create policy evidence_proofs_restrict_no_insert
  on public.evidence_proofs
  as restrictive
  for insert
  to public
  with check (false);

create policy evidence_proofs_restrict_no_update
  on public.evidence_proofs
  as restrictive
  for update
  to public
  using (false)
  with check (false);

create policy evidence_proofs_restrict_no_delete
  on public.evidence_proofs
  as restrictive
  for delete
  to public
  using (false);

create policy evidence_proofs_select_own
  on public.evidence_proofs
  as permissive
  for select
  to authenticated
  using (
    ((select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'candidate')
    and candidate_id is not null
    and candidate_id = (select auth.uid())
  );

create policy evidence_proofs_select_disclosed
  on public.evidence_proofs
  as permissive
  for select
  to authenticated
  using (
    ((select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'employer')
    and candidate_id is not null
    and status = 'active'
    and cardinality(evidence_ids) >= 1
    and exists (
      select 1
      from public.evidence_disclosures d
      where d.candidate_id = evidence_proofs.candidate_id
        and d.grantee_id = (select auth.uid())
        and d.status = 'active'
        and d.revoked_at is null
        and (d.expires_at is null or d.expires_at > now())
        and cardinality(d.evidence_ids) >= 1
        and evidence_proofs.evidence_ids <@ d.evidence_ids
    )
  );

-- ============================================================================
-- TABLE 6: public.evidence_proof_items
-- ============================================================================
alter table public.evidence_proof_items enable row level security;
alter table public.evidence_proof_items no force row level security;

drop policy if exists evidence_proof_items_restrict_select_role on public.evidence_proof_items;
drop policy if exists evidence_proof_items_restrict_no_insert on public.evidence_proof_items;
drop policy if exists evidence_proof_items_restrict_no_update on public.evidence_proof_items;
drop policy if exists evidence_proof_items_restrict_no_delete on public.evidence_proof_items;
drop policy if exists evidence_proof_items_select_via_proof on public.evidence_proof_items;

create policy evidence_proof_items_restrict_select_role
  on public.evidence_proof_items
  as restrictive
  for select
  to public
  using (
    (select auth.uid()) is not null
    and (select jsonb_typeof((select auth.jwt()) -> 'app_metadata' -> 'role')) = 'string'
    and ((select (auth.jwt() -> 'app_metadata' ->> 'role')) in ('candidate', 'employer'))
  );

create policy evidence_proof_items_restrict_no_insert
  on public.evidence_proof_items
  as restrictive
  for insert
  to public
  with check (false);

create policy evidence_proof_items_restrict_no_update
  on public.evidence_proof_items
  as restrictive
  for update
  to public
  using (false)
  with check (false);

create policy evidence_proof_items_restrict_no_delete
  on public.evidence_proof_items
  as restrictive
  for delete
  to public
  using (false);

create policy evidence_proof_items_select_via_proof
  on public.evidence_proof_items
  as permissive
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.evidence_proofs p
      where p.id = evidence_proof_items.proof_id
        and p.candidate_id is not null
        and evidence_proof_items.evidence_id = any(p.evidence_ids)
        and (
          (
            ((select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'candidate')
            and p.candidate_id = (select auth.uid())
          )
          or (
            ((select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'employer')
            and p.status = 'active'
            and cardinality(p.evidence_ids) >= 1
            and exists (
              select 1
              from public.evidence_disclosures d
              where d.candidate_id = p.candidate_id
                and d.grantee_id = (select auth.uid())
                and d.status = 'active'
                and d.revoked_at is null
                and (d.expires_at is null or d.expires_at > now())
                and cardinality(d.evidence_ids) >= 1
                and p.evidence_ids <@ d.evidence_ids
                and evidence_proof_items.evidence_id = any(d.evidence_ids)
            )
          )
        )
    )
  );

-- ============================================================================
-- TABLE 7: public.evidence_proof_idempotency_aliases
-- ============================================================================
alter table public.evidence_proof_idempotency_aliases enable row level security;
alter table public.evidence_proof_idempotency_aliases no force row level security;

drop policy if exists evidence_proof_aliases_deny_all on public.evidence_proof_idempotency_aliases;

create policy evidence_proof_aliases_deny_all
  on public.evidence_proof_idempotency_aliases
  as restrictive
  for all
  to public
  using (false)
  with check (false);

-- ============================================================================
-- TABLE 8: public.proof_audit_events
-- ============================================================================
alter table public.proof_audit_events enable row level security;
alter table public.proof_audit_events no force row level security;

drop policy if exists proof_audit_events_restrict_select_role on public.proof_audit_events;
drop policy if exists proof_audit_events_restrict_no_insert on public.proof_audit_events;
drop policy if exists proof_audit_events_restrict_no_update on public.proof_audit_events;
drop policy if exists proof_audit_events_restrict_no_delete on public.proof_audit_events;
drop policy if exists proof_audit_events_select_actor_or_owner on public.proof_audit_events;
drop policy if exists proof_audit_events_select_candidate on public.proof_audit_events;
drop policy if exists proof_audit_events_select_employer on public.proof_audit_events;

create policy proof_audit_events_restrict_select_role
  on public.proof_audit_events
  as restrictive
  for select
  to public
  using (
    (select auth.uid()) is not null
    and (select jsonb_typeof((select auth.jwt()) -> 'app_metadata' -> 'role')) = 'string'
    and ((select (auth.jwt() -> 'app_metadata' ->> 'role')) in ('candidate', 'employer'))
    and event_type <> 'PROOF_ACCESS_DENIED'
  );

create policy proof_audit_events_restrict_no_insert
  on public.proof_audit_events
  as restrictive
  for insert
  to public
  with check (false);

create policy proof_audit_events_restrict_no_update
  on public.proof_audit_events
  as restrictive
  for update
  to public
  using (false)
  with check (false);

create policy proof_audit_events_restrict_no_delete
  on public.proof_audit_events
  as restrictive
  for delete
  to public
  using (false);

create policy proof_audit_events_select_candidate
  on public.proof_audit_events
  as permissive
  for select
  to authenticated
  using (
    ((select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'candidate')
    and event_type <> 'PROOF_ACCESS_DENIED'
    and (
      (candidate_id is not null and candidate_id = (select auth.uid()))
      or (
        candidate_id is null
        and actor_id = (select auth.uid())
        and actor_role = 'candidate'
      )
    )
  );

create policy proof_audit_events_select_employer
  on public.proof_audit_events
  as permissive
  for select
  to authenticated
  using (
    ((select (auth.jwt() -> 'app_metadata' ->> 'role')) = 'employer')
    and event_type <> 'PROOF_ACCESS_DENIED'
    and actor_id = (select auth.uid())
    and actor_role = 'employer'
    and (
      (
        disclosure_id is null
        and proof_id is null
        and candidate_id is null
      )
      or (
        disclosure_id is not null
        and exists (
          select 1
          from public.evidence_disclosures d
          where d.id = proof_audit_events.disclosure_id
            and d.grantee_id = (select auth.uid())
            and d.status = 'active'
            and d.revoked_at is null
            and (d.expires_at is null or d.expires_at > now())
        )
      )
    )
  );

commit;
```

---

## 3. Effective Policy Combination & Truth Table Verification

PostgreSQL 17 evaluation: `Allowed(role, cmd) = (OR of applicable PERMISSIVE) AND (AND of applicable RESTRICTIVE)` (empty permissive set = `FALSE`).

### 3.1 Effective Policy Expressions
- **`evidence_events`:** `SELECT (authenticated)` = `(select_own ∨ select_disclosed) ∧ restrict_select_role`; `SELECT (anon)` = `∅ ∧ restrict_select_role = FALSE`; `INSERT/UPDATE/DELETE (public)` = `∅ ∧ false = FALSE`.
- **`evidence_validation_results`:** `SELECT (authenticated)` = `select_own ∧ restrict_select_role`; `SELECT (anon)` = `FALSE`; `INSERT/UPDATE/DELETE` = `FALSE`.
- **`crypto_signing_keys`:** `ALL (public)` = `∅ ∧ false = FALSE`.
- **`evidence_disclosures`:** `SELECT (authenticated)` = `(select_candidate ∨ select_employer) ∧ restrict_select_role`; `SELECT (anon)` = `FALSE`; `INSERT/UPDATE/DELETE` = `FALSE`.
- **`evidence_proofs`:** `SELECT (authenticated)` = `(select_own ∨ select_disclosed) ∧ restrict_select_role`; `SELECT (anon)` = `FALSE`; `INSERT/UPDATE/DELETE` = `FALSE`.
- **`evidence_proof_items`:** `SELECT (authenticated)` = `select_via_proof ∧ restrict_select_role`; `SELECT (anon)` = `FALSE`; `INSERT/UPDATE/DELETE` = `FALSE`.
- **`evidence_proof_idempotency_aliases`:** `ALL (public)` = `∅ ∧ false = FALSE`.
- **`proof_audit_events`:** `SELECT (authenticated)` = `(select_candidate ∨ select_employer) ∧ restrict_select_role`; `SELECT (anon)` = `FALSE`; `INSERT/UPDATE/DELETE` = `FALSE`.

### 3.2 Complete Role & Command Truth Table (Non-`BYPASSRLS` Roles)

*(All tables return **DENY (`42501`)** on `INSERT` and **DENY (`0 rows`)** on `UPDATE`/`DELETE` — preventing `UPDATE` row-existence probing.)*

| Table (`SELECT` unless noted) | `candidate` (Own `candidate_id`) | `candidate` (Delegated `candidate_id = self, actor_id != self`) | `candidate` (Foreign / `NULL`) | `employer` (Active Disclosure + Active Proof) | `employer` (Partial / Revoked / Expired Disclosure or Revoked / Superseded Proof) | `reviewer` | `anon` | Missing / `null` / Array / `roles[]` / `user_metadata` / Unknown Role |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `evidence_events` | **ALLOW** | **ALLOW** | **DENY (`0`)** | **ALLOW** (disclosed IDs) | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** |
| `evidence_validation_results` | **ALLOW** | **ALLOW** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** |
| `crypto_signing_keys` | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** |
| `evidence_disclosures` | **ALLOW** (all own) | **ALLOW** (all own) | **DENY (`0`)** | **ALLOW** (active unrevoked unexpired) | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** |
| `evidence_proofs` | **ALLOW** (all own statuses) | **ALLOW** (all own statuses) | **DENY (`0`)** | **ALLOW** (`status='active'` + full coverage) | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** |
| `evidence_proof_items` | **ALLOW** (own proof items) | **ALLOW** (own proof items) | **DENY (`0`)** | **ALLOW** (`active` parent + full coverage + item ∈ disclosure) | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** |
| `evidence_proof_idempotency_aliases` | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** |
| `proof_audit_events` (non-denied) | **ALLOW** (own `candidate_id` or `NULL`-cand standalone) | **ALLOW** (own `candidate_id`) | **DENY (`0`)** | **ALLOW** (active `disclosure_id` or standalone `disclosure_id IS NULL`) | **DENY (`0`)** (revoked/expired disclosure terminates access) | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** |
| `proof_audit_events` (`PROOF_ACCESS_DENIED`) | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** | **DENY (`0`)** |

---

## 4. Per-Table `FORCE ROW LEVEL SECURITY` Analysis

Verified live catalog facts (`avpyrhawufdxgzbnqfhd`): `public.evidence_events` owner = `postgres`, migration execution role = `postgres` (`rolsuper = false`, `rolbypassrls = true`), `supabase_admin` (`rolsuper = true, rolbypassrls = true`), `service_role` (`rolsuper = false, rolbypassrls = true`), `anon`/`authenticated`/`authenticator`/`dashboard_user`/`pg_database_owner` (`rolsuper = false, rolbypassrls = false`).

| Table | Table Owner (`rolsuper` / `rolbypassrls`) | Migration Role | `SECURITY DEFINER` Function Owner | App Execution Roles | RLS Evaluated Today (`FORCE=FALSE`)? | Impact if `FORCE=TRUE` (Current `postgres`) | Impact if `FORCE=TRUE` (Hypothetical Non-`BYPASSRLS` Owner) | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `evidence_events` *(live)* | `postgres` (`f`/`t`) | `postgres` (`f`/`t`) | `postgres` (`f`/`t`: 3 atomic RPCs) | `anon` (`f`/`f`), `authenticated` (`f`/`f`), `service_role` (`f`/`t`) | `anon`/`auth`: **YES**; `service_role`/`postgres`: **NO** | **None** | **Breaks** `ingest_validated_evidence_atomic`, `create_evidence_proof_atomic`, `guard_evidence_disclosure_mutation`, migrations | **`FALSE`** |
| `evidence_validation_results` *(planned)* | `postgres` (`f`/`t`) | `postgres` (`f`/`t`) | `postgres` (`f`/`t`: 3 atomic RPCs) | `anon`/`auth`/`service_role` | `anon`/`auth`: **YES**; `service_role`/`postgres`: **NO** | **None** | **Breaks** all 3 RPCs & `verify_evidence_ingest_validation` (`auth.uid() IS NULL`) | **`FALSE`** |
| `crypto_signing_keys` *(planned)* | `postgres` (`f`/`t`) | `postgres` (`f`/`t`) | `postgres` (`f`/`t`: `create_evidence_proof_atomic`) | `anon`/`auth`/`service_role` | `anon`/`auth`: **YES** (`false`); `service_role`/`postgres`: **NO** | **None** | **Breaks** `create_evidence_proof_atomic` key check & key seeding (`USING (false)`) | **`FALSE`** |
| `evidence_disclosures` *(planned)* | `postgres` (`f`/`t`) | `postgres` (`f`/`t`) | None (`guard_evidence_disclosure_mutation` `INVOKER`) | `anon`/`auth`/`service_role` | `anon`/`auth`: **YES**; `service_role`/`postgres`: **NO** | **None** | **Breaks** non-`BYPASSRLS` owner/admin grant mutations & lookup | **`FALSE`** |
| `evidence_proofs` *(planned)* | `postgres` (`f`/`t`) | `postgres` (`f`/`t`) | `postgres` (`f`/`t`: `create_evidence_proof_atomic`) | `anon`/`auth`/`service_role` | `anon`/`auth`: **YES**; `service_role`/`postgres`: **NO** | **None** | **Breaks** `create_evidence_proof_atomic` deduplication & inserts | **`FALSE`** |
| `evidence_proof_items` *(planned)* | `postgres` (`f`/`t`) | `postgres` (`f`/`t`) | `postgres` (`f`/`t`: `create_evidence_proof_atomic`) | `anon`/`auth`/`service_role` | `anon`/`auth`: **YES**; `service_role`/`postgres`: **NO** | **None** | **Breaks** `create_evidence_proof_atomic` item inserts (no `INSERT` policy) | **`FALSE`** |
| `evidence_proof_idempotency_aliases` *(planned)* | `postgres` (`f`/`t`) | `postgres` (`f`/`t`) | `postgres` (`f`/`t`: `create_evidence_proof_atomic`) | `anon`/`auth`/`service_role` | `anon`/`auth`: **YES** (`false`); `service_role`/`postgres`: **NO** | **None** | **Breaks** `create_evidence_proof_atomic` alias reads/writes (`USING (false)`) | **`FALSE`** |
| `proof_audit_events` *(planned)* | `postgres` (`f`/`t`) | `postgres` (`f`/`t`) | None (`SupabaseAuditRepository` via `service_role`) | `anon`/`auth`/`service_role` | `anon`/`auth`: **YES**; `service_role`/`postgres`: **NO** | **None** | **Breaks** non-`BYPASSRLS` owner export/read of denied/reviewer events | **`FALSE`** |

---

## 5. Updated Edge-Case & Predicate Validation Results

1. **Null ownership fields:** `candidate_id IS NOT NULL` on `evidence_events`, `evidence_validation_results`, `evidence_disclosures` (candidate), `evidence_proofs`, and parent `p.candidate_id IS NOT NULL` on `evidence_proof_items` fail closed on `NULL`-owned rows. On `proof_audit_events`, `candidate_id IS NULL` is permitted **only** when `actor_id = uid AND actor_role = 'candidate'` (candidate standalone verification) or `actor_id = uid AND actor_role = 'employer' AND disclosure_id IS NULL AND proof_id IS NULL` (employer standalone verification without disclosure).
2. **Candidate ownership with different `actor_id` (`actor_id <> candidate_id`):** Candidates CAN read rows where `candidate_id = uid` regardless of `actor_id` (`actor_id` is attribution, not an ownership gate). Direct client writes remain denied (`candidate_id` protected by trusted server logic).
3. **Standalone candidate verification events (`verifyStandaloneProof`):** Allowed for candidate (`candidate_id IS NULL AND actor_id = uid AND actor_role = 'candidate' AND event_type <> 'PROOF_ACCESS_DENIED'`) and employer (`disclosure_id IS NULL AND proof_id IS NULL AND candidate_id IS NULL AND actor_id = uid AND actor_role = 'employer'`).
4. **Empty and partially overlapping disclosure arrays:** `cardinality(evidence_ids) >= 1` and `cardinality(d.evidence_ids) >= 1` defeat PostgreSQL's `{}` `<@` `x = TRUE` tautology; partial disclosure `[A]` vs proof `[A, B]` allows reading `A` in `evidence_events`, denies proof `[A, B]` in `evidence_proofs`, and denies all child rows in `evidence_proof_items` (plus `evidence_proof_items.evidence_id = ANY(p.evidence_ids)` and `= ANY(d.evidence_ids)`).
5. **Expired and revoked disclosures:** Terminated immediately across `evidence_disclosures`, `evidence_events`, `evidence_proofs`, `evidence_proof_items`, **and** `proof_audit_events` (non-null `disclosure_id` requires active, unrevoked, unexpired disclosure).
6. **Revoked and superseded proofs:** Blocked from employer `SELECT` on both `evidence_proofs` and `evidence_proof_items` (`p.status = 'active'`); candidates retain access to their own proof history.
7. **Malformed / missing / `user_metadata` role claims & role revocation:** Blocked by `jsonb_typeof(...) = 'string'` and exact role match; mid-session role changes require immediate Auth session invalidation + token refresh (short JWT TTL is secondary only).
8. **`PROOF_ACCESS_DENIED` audit events & overlapping permissive policies:** Denied globally via `AS RESTRICTIVE` + repeated inside permissive policies; no permissive policy overlaps without full restrictive enforcement.

---

## 6. Separate Findings Preserved Outside F01 (Do Not Implement Under F01)

| External Finding | Description | Relationship / Dependency to F01 |
| --- | --- | --- |
| **`AVRL-F03` / `AVRL-F11` (Server-side `proof.status` gap)** | [`getProof`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L595-L614), [`verifyStoredProof`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/proof/orchestrator.ts#L668-L757), and [`listForSharedEvidence`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/crypto-adapters.ts#L381-L433) run via `service_role` (`rolbypassrls = true`) and do **not** filter `evidence_proofs.status === 'active'` for employers, allowing revoked/superseded proofs to reach employer API responses despite F01 RLS (`GET /api/proofs*` also still returns `403` vs `AD-05` `404`). | Must be fixed separately in backend orchestration/adapters (or transitioned to user-scoped JWT clients); `/api/evidence*` remains held at `503`. |
| **`AVRL-F02` / `AVRL-F25`** | `anon`/`authenticated` hold `TRUNCATE`, `REFERENCES`, `TRIGGER`, `SELECT`, `INSERT`, `UPDATE`, `DELETE` on `public.evidence_events`; `pg_default_acl` grants `ALL`/`EXECUTE`/`rwU` to `anon`/`authenticated`. | PostgreSQL `TRUNCATE` bypasses RLS and row triggers; `pg_default_acl` auto-grants `EXECUTE` on new `SECURITY DEFINER` RPCs. Must be remediated separately before overall DB security acceptance. |
| **`AVRL-F04`** | `public.evidence_events` lacks `candidate_id`, `actor_id`, `validation_id`, `payload_digest`, `idempotency_key`, `request_digest`, `inserted_at`. | **Hard F01 prerequisite (`A2 + I1` reconciled):** `evidence_events` RLS cannot compile or enforce candidate ownership until `F04` lands (pairing `candidate_id`/`actor_id` without permanent `actor_id = candidate_id` `CHECK`, owning `'ingest'` idempotency exclusively on `(candidate_id, idempotency_key)`). |
| **`AVRL-F07` / `AVRL-F08` / `AVRL-F14`** | 7 companion tables + 3 `SECURITY DEFINER` RPCs + `F05` immutability triggers absent live and from `supabase/migrations/`. | **Hard F01 prerequisite (`A2 + I1 + L1` reconciled):** Policies for the 7 tables cannot apply until `F07` creates them (`A2` MVP self-submission in API + RPCs, `I1` candidate-scoped `'validate'`-only uniqueness on `evidence_validation_results`, `L1` `'validate:'`/`'ingest:'`/`'proof:'` locks). |
| **`AVRL-F09`** | `resolveServerRole` in [`lib/auth/authenticator.ts`](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts#L13-L19) defaults missing/unknown roles to `"candidate"`. | Must be fixed separately under `F09`/`AD-04`; `service_role` APIs cannot rely on F01 RLS. |
| **Option A Staging Provisioning (`Decision 2`)** | Org `vccwdeoskrehqkiwmlde` (`tier_free`) has no active staging DB (`1` active production `avpyrhawufdxgzbnqfhd`, `4` `INACTIVE`, `list_branches = []`, no local CLI/Docker, `0` Auth users, missing `SUPABASE_ANON_KEY`). | Required before any F01 staging execution or testing; **not provisioned** (no project created, zero cost incurred). |

---

## 7. Why F01 Acceptance Cannot Imply Overall Database Security Acceptance

Even if F01 (`ENABLE ROW LEVEL SECURITY` + the exact §2 policies) passes isolated policy verification after prerequisites land, **overall database security remains UNACCEPTED** unless all companion controls are independently verified:
1. **RLS does not block `TRUNCATE` or `REFERENCES` (`AVRL-F02`):** Table-level privileges still held by `anon`/`authenticated` allow `TRUNCATE` bypassing both RLS and `FOR EACH ROW` triggers.
2. **RLS does not constrain `service_role` (`AVRL-F03` / `AVRL-F09` / §6):** Any backend route using `SUPABASE_SERVICE_ROLE_KEY` bypasses RLS unconditionally via `rolbypassrls = true` (including `/api/proofs*` `revoked`/`superseded` proof retrieval and unpatched `/api/evidence*`).
3. **`pg_default_acl` threatens future `SECURITY DEFINER` RPCs (`AVRL-F02` / `AVRL-F08`):** Any `SECURITY DEFINER` function deployed without explicit `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated` inherits `EXECUTE` for `anon`/`authenticated`, creating an instant RLS-bypassing RPC path.
4. **Immutability triggers (`AVRL-F05`) & backup/PITR/write-barrier gates (`AVRL-F16` / `AVRL-F22`):** RLS does not enforce append-only immutability against `service_role`/`postgres` nor provide recovery guarantees.

---

## 8. Final Status & Git Verification

- **Design Status:** Reconciled to all Member 1 binding decisions; awaiting Member 1 final design sign-off.
- **Implementation Status:** **`BLOCKED`** *(external prerequisites `AVRL-F04`, `AVRL-F07`, `AVRL-F02`, Option A staging provisioning, and separate authorization required)*.
- **Git Verification:** Branch `security/f01-rls-remediation` (`HEAD` = `b1bd6c0ae8006a7f9593beeb9c2e2537acbc63ea`, Parent: `security/containment` unmodified); untracked `docs/avrl/f01-rls-remediation-report.md` only; `0` diff across the 6 frozen Layer 1 files (`85c19c4`).
