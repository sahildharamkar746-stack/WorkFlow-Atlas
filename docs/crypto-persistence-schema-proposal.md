# Crypto, Proof, Disclosure, and Audit Persistence Proposal (Pending Member 3 & Security Review)

## Status

This document is an additive SQL schema proposal prepared by Member 1 for Member 3 (Database/Supabase/RLS owner) and independent security review. No migration has been added to `supabase/migrations/` or applied to the live Supabase project (`avpyrhawufdxgzbnqfhd`), in accordance with change-control rules.

A complete, self-contained proposed SQL migration—including the atomic PostgreSQL RPC `public.create_evidence_proof_atomic(...)`, partial active-digest uniqueness index `evidence_proofs_active_digest_uidx`, `REVOKE ALL` / RLS grants, and rollback SQL—is staged separately in [docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/docs/proposals/migrations/20261229000000_atomic_proof_persistence.sql).

## Critical Live Database Security Finding

Read-only inspection of the Supabase project `WorkFlow-Atlas` (`public` schema) shows:

- `public.evidence_events` exists with **0 rows**, **no `candidate_id` / `actor_id` columns**, and **Row Level Security (`RLS`) disabled**.
- Anyone holding the Supabase `anon` key can currently read or modify `public.evidence_events` directly via PostgREST unless RLS is enabled with explicit policies.

> [!CAUTION]
> Do not run `ALTER TABLE public.evidence_events ENABLE ROW LEVEL SECURITY;` alone without also deploying compatible ownership columns and explicit RLS policies (and updating server writers/readers), because enabling RLS without policies blocks `anon`/`authenticated` access and requires coordinated rollout with Member 3.

## Proposed Additive Tables (SQL Proposal for Member 3)

### 1. Public Key Registry (`public.crypto_signing_keys`)

Stores **SPKI public keys and key lifecycle metadata only**. Never store private signing keys in this or any plaintext database table.

```sql
create table public.crypto_signing_keys (
  key_id text primary key check (key_id ~ '^[^\s[:cntrl:]]{1,256}$'),
  algorithm text not null check (algorithm = 'Ed25519'),
  public_key_format text not null check (public_key_format in ('spki-pem', 'spki-der-base64')),
  public_key_pem text,
  public_key_der_base64 text,
  status text not null check (status in ('active', 'rotated', 'expired', 'revoked')),
  not_before timestamptz not null,
  not_after timestamptz,
  rotated_at timestamptz,
  grace_until timestamptz,
  revoked_at timestamptz,
  revocation_reason text check (revocation_reason in ('compromise', 'superseded', 'cessation', 'unspecified')),
  created_at timestamptz not null default now(),
  check (
    (public_key_format = 'spki-pem' and public_key_pem is not null and public_key_der_base64 is null and public_key_pem !~* 'PRIVATE\s+KEY')
    or (public_key_format = 'spki-der-base64' and public_key_der_base64 is not null and public_key_pem is null)
  ),
  check (not_after is null or not_after >= not_before),
  check (rotated_at is null or rotated_at >= not_before),
  check (grace_until is null or (rotated_at is not null and grace_until >= rotated_at)),
  check (revoked_at is null or revoked_at >= not_before),
  check (status <> 'rotated' or rotated_at is not null),
  check (status <> 'active' or (rotated_at is null and grace_until is null and revoked_at is null and revocation_reason is null)),
  check (status = 'revoked' or (revoked_at is null and revocation_reason is null))
);

alter table public.crypto_signing_keys enable row level security;
revoke all on public.crypto_signing_keys from anon, authenticated;
grant select on public.crypto_signing_keys to authenticated;
grant all on public.crypto_signing_keys to service_role;

create policy crypto_signing_keys_read_authenticated
  on public.crypto_signing_keys for select to authenticated
  using (true);
```

### 2. Proof Artifacts (`public.evidence_proofs` and `public.evidence_proof_items`)

`verified_at` is server/database-generated (`default now()`) and serves as the authoritative `db_verified_at` anchor for Layer 1 historical key-window verification.

```sql
create table public.evidence_proofs (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references auth.users(id) on delete restrict,
  actor_id uuid not null references auth.users(id) on delete restrict,
  crypto_schema_version integer not null check (crypto_schema_version = 1),
  signature_algorithm text not null check (signature_algorithm = 'Ed25519'),
  canonicalization text not null check (canonicalization = 'jcs-rfc8785-v1'),
  digest_algorithm text not null check (digest_algorithm = 'sha-256'),
  key_id text not null references public.crypto_signing_keys(key_id) on delete restrict,
  evidence_schema_version integer not null check (evidence_schema_version = 1),
  evidence_ids uuid[] not null check (cardinality(evidence_ids) between 1 and 1000),
  evidence_digest text not null check (evidence_digest ~ '^[0-9a-f]{64}$'),
  signed_message_digest text not null check (signed_message_digest ~ '^[0-9a-f]{64}$'),
  proof_artifact_digest text not null check (proof_artifact_digest ~ '^[0-9a-f]{64}$'),
  signature text not null check (signature ~ '^[A-Za-z0-9_-]{86}$'),
  verified_at timestamptz not null default now(),
  idempotency_key uuid not null,
  request_digest text not null check (request_digest ~ '^[0-9a-f]{64}$'),
  status text not null check (status in ('active', 'superseded', 'revoked')) default 'active',
  created_at timestamptz not null default now(),
  unique (candidate_id, idempotency_key)
);

create index evidence_proofs_candidate_created_idx
  on public.evidence_proofs (candidate_id, created_at desc, id desc);
create index evidence_proofs_evidence_ids_gin_idx
  on public.evidence_proofs using gin (evidence_ids);

create table public.evidence_proof_items (
  proof_id uuid not null references public.evidence_proofs(id) on delete cascade,
  evidence_id uuid not null references public.evidence_events(id) on delete restrict,
  position integer not null check (position >= 0),
  primary key (proof_id, position),
  unique (proof_id, evidence_id)
);

alter table public.evidence_proofs enable row level security;
alter table public.evidence_proof_items enable row level security;
revoke all on public.evidence_proofs from anon, authenticated;
revoke all on public.evidence_proof_items from anon, authenticated;
grant select on public.evidence_proofs to authenticated;
grant select on public.evidence_proof_items to authenticated;
grant all on public.evidence_proofs to service_role;
grant all on public.evidence_proof_items to service_role;

create policy evidence_proofs_select_own
  on public.evidence_proofs for select to authenticated
  using (candidate_id = (select auth.uid()));
```

### 3. Explicit Evidence Disclosures (`public.evidence_disclosures`)

```sql
create table public.evidence_disclosures (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references auth.users(id) on delete restrict,
  grantee_id uuid not null references auth.users(id) on delete restrict,
  evidence_ids uuid[] not null check (cardinality(evidence_ids) between 1 and 1000),
  include_candidate_name boolean not null default false,
  include_organization boolean not null default false,
  status text not null check (status in ('active', 'revoked')) default 'active',
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz
);

create index evidence_disclosures_grantee_idx
  on public.evidence_disclosures (grantee_id, candidate_id, created_at desc);

alter table public.evidence_disclosures enable row level security;
revoke all on public.evidence_disclosures from anon, authenticated;
grant select on public.evidence_disclosures to authenticated;
grant all on public.evidence_disclosures to service_role;

create policy evidence_disclosures_select_party
  on public.evidence_disclosures for select to authenticated
  using (candidate_id = (select auth.uid()) or grantee_id = (select auth.uid()));
```

And a companion policy on `evidence_proofs` for employers should require an `active`, non-revoked, non-expired disclosure covering **all** `evidence_proofs.evidence_ids`:

```sql
create policy evidence_proofs_select_disclosed
  on public.evidence_proofs for select to authenticated
  using (
    exists (
      select 1
      from public.evidence_disclosures d
      where d.candidate_id = evidence_proofs.candidate_id
        and d.grantee_id = (select auth.uid())
        and d.status = 'active'
        and d.revoked_at is null
        and (d.expires_at is null or d.expires_at > now())
        and evidence_proofs.evidence_ids <@ d.evidence_ids
    )
  );
```

### 4. Append-Only Proof & Verification Audit Log (`public.proof_audit_events`)

```sql
create table public.proof_audit_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  actor_id uuid not null references auth.users(id) on delete restrict,
  actor_role text not null check (actor_role in ('candidate', 'employer', 'reviewer', 'service')),
  proof_id uuid references public.evidence_proofs(id) on delete restrict,
  candidate_id uuid references auth.users(id) on delete restrict,
  disclosure_id uuid references public.evidence_disclosures(id) on delete restrict,
  key_id text,
  verification_context text check (verification_context in ('ingestion', 'historical_audit')),
  verification_status text check (verification_status in ('verified', 'invalid', 'unknown_or_untrusted', 'not_assessed', 'verification_error')),
  error_code text,
  evidence_ids uuid[] not null default '{}',
  evidence_digest text,
  signed_message_digest text,
  proof_artifact_digest text,
  trusted_anchor_recorded_at timestamptz,
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object')
);

create index proof_audit_events_proof_occurred_idx
  on public.proof_audit_events (proof_id, occurred_at desc);
create index proof_audit_events_actor_occurred_idx
  on public.proof_audit_events (actor_id, occurred_at desc);

alter table public.proof_audit_events enable row level security;
revoke all on public.proof_audit_events from anon, authenticated;
grant select on public.proof_audit_events to authenticated;
grant all on public.proof_audit_events to service_role;

create policy proof_audit_events_select_actor_or_owner
  on public.proof_audit_events for select to authenticated
  using (actor_id = (select auth.uid()) or candidate_id = (select auth.uid()));
```
