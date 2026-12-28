-- DRAFT ONLY. Do not apply until Member 3 approves shared schema coordination.
-- This migration is intentionally outside supabase/migrations.
begin;

create table public.evidence_validation_results (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete restrict,
  event_id text,
  evidence_reference text,
  schema_version integer not null check (schema_version > 0),
  validator_version text not null check (length(validator_version) between 1 and 100),
  status text not null check (status in ('validated', 'needs_review')),
  failure_reasons jsonb not null default '[]'::jsonb
    check (jsonb_typeof(failure_reasons) = 'array'),
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  constraint evidence_validation_actor_idempotency_unique unique (actor_id, idempotency_key)
);

create index evidence_validation_actor_created_idx
  on public.evidence_validation_results (actor_id, created_at desc);
create index evidence_validation_reference_idx
  on public.evidence_validation_results (evidence_reference)
  where evidence_reference is not null;
create index evidence_validation_status_created_idx
  on public.evidence_validation_results (status, created_at desc);

alter table public.evidence_validation_results enable row level security;
revoke all on public.evidence_validation_results from anon, authenticated;
grant select on public.evidence_validation_results to authenticated;
grant select, insert on public.evidence_validation_results to service_role;

create policy evidence_validation_select_own
  on public.evidence_validation_results
  for select to authenticated
  using (actor_id = (select auth.uid()));

comment on table public.evidence_validation_results is
  'Append-only evidence metadata validation history; raw submissions and file bytes are not stored.';

commit;
