begin;

-- F02 Strict Least-Privilege Correction (Option 1):
-- Enforce SELECT-only service_role access across all 5 RPC-written tables.
-- Existing RLS policies and evidence_proofs_mutation_guard remain preserved.
revoke update on table public.evidence_proofs from service_role;

commit;
