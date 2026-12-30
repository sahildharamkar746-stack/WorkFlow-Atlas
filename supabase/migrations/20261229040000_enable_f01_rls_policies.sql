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

-- F02: Minimal authenticated SELECT grants strictly on the 6 client-readable tables
grant select on table
  public.evidence_events,
  public.evidence_validation_results,
  public.evidence_disclosures,
  public.evidence_proofs,
  public.evidence_proof_items,
  public.proof_audit_events
to authenticated;

commit;
