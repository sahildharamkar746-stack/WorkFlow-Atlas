import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = join(process.cwd(), "supabase", "migrations");

function readMigration(filename: string): string {
  return readFileSync(join(MIGRATIONS_DIR, filename), "utf8");
}

describe("AVRL Cycle 003 SQL Migrations (F02 -> F04 -> F07(+F05) -> F01)", () => {
  const m1 = readMigration("20261229010000_harden_public_defaults_and_evidence_ownership.sql");
  const m2 = readMigration("20261229020000_create_validation_and_ingest_atomic.sql");
  const m3 = readMigration("20261229030000_create_crypto_proof_disclosure_audit_and_rpc.sql");
  const m4 = readMigration("20261229040000_enable_f01_rls_policies.sql");

  it("Migration 1 (F02-Pre + F04-PartA + F05-Base) enforces pre-DDL count=0, default ACL revokes, ownership columns, A2/I1, and immutability", () => {
    expect(m1).toContain("PRECONDITION_FAILED: public.evidence_events contains % rows");
    expect(m1).toContain("alter default privileges for role postgres in schema public");
    expect(m1).toContain("revoke all on table public.evidence_events from public, anon, authenticated, service_role;");
    expect(m1).toContain("grant select on table public.evidence_events to service_role;");
    expect(m1).toContain("add column if not exists candidate_id uuid");
    expect(m1).toContain("add column if not exists actor_id uuid");
    expect(m1).toContain("evidence_events_candidate_idempotency_uidx");
    // A2: no permanent actor_id = candidate_id table CHECK
    expect(m1).not.toMatch(/check\s*\(\s*actor_id\s*=\s*candidate_id\s*\)/i);
    expect(m1).toContain("alter table public.evidence_events enable row level security;");
    expect(m1).toContain("alter table public.evidence_events no force row level security;");
    expect(m1).toContain("create or replace function public.prevent_immutable_row_mutation()");
    expect(m1).toContain("create trigger evidence_events_immutable_trigger");
    expect(m1).not.toMatch(/create policy\b/i);
  });

  it("Migration 2 (F07-PartA + F04-PartB + F05) creates evidence_validation_results, deferred validation_id FK, and atomic validate/ingest RPCs", () => {
    expect(m2).toContain("create table if not exists public.evidence_validation_results");
    expect(m2).toContain("evidence_validation_candidate_validate_idempotency_uidx");
    expect(m2).toContain("where source_operation = 'validate'");
    expect(m2).toContain("revoke all on table public.evidence_validation_results from public, anon, authenticated, service_role;");
    expect(m2).toContain("create trigger evidence_validation_immutable_trigger");
    expect(m2).toContain("add column if not exists validation_id uuid");
    expect(m2).toContain("deferrable initially deferred");
    expect(m2).toContain("create constraint trigger evidence_events_verify_validation_trigger");
    expect(m2).toContain("create or replace function public.create_evidence_validation_atomic(");
    expect(m2).toContain("hashtextextended('validate:' || p_candidate_id::text, 0)");
    expect(m2).toContain("create or replace function public.ingest_validated_evidence_atomic(");
    expect(m2).toContain("hashtextextended('ingest:' || p_candidate_id::text, 0)");
    expect(m2).toContain("set search_path = pg_catalog, public");
    expect(m2).not.toMatch(/create policy\b/i);
  });

  it("Migration 3 (F07-PartB + F05) creates all 6 remaining tables, lifecycle guards, and create_evidence_proof_atomic without inline policies", () => {
    for (const table of [
      "crypto_signing_keys",
      "evidence_disclosures",
      "evidence_proofs",
      "evidence_proof_idempotency_aliases",
      "evidence_proof_items",
      "proof_audit_events",
    ]) {
      expect(m3).toContain(`create table if not exists public.${table}`);
      expect(m3).toContain(`alter table public.${table} enable row level security;`);
      expect(m3).toContain(`alter table public.${table} no force row level security;`);
      expect(m3).toContain(`revoke all on table public.${table} from public, anon, authenticated, service_role;`);
    }
    expect(m3).toContain("create or replace function public.guard_crypto_signing_key_mutation()");
    expect(m3).toContain("create or replace function public.guard_evidence_disclosure_mutation()");
    expect(m3).toContain("create or replace function public.guard_evidence_proof_mutation()");
    expect(m3).toContain("create or replace function public.create_evidence_proof_atomic(");
    expect(m3).toContain("hashtextextended('proof:' || p_candidate_id::text, 0)");
    expect(m3).toContain("on delete restrict");
    expect(m3).not.toMatch(/create policy\b/i);
  });

  it("Migration 4 (F01 + F02 client grants) enforces restrictive/permissive policies across all 8 tables with NO FORCE RLS and zero USING (true)", () => {
    expect(m4).toContain("F01_PREREQUISITE_MISSING");
    expect(m4).not.toMatch(/using\s*\(\s*true\s*\)/i);
    expect(m4).not.toMatch(/(?<!no\s)force row level security/i);
    expect(m4).toContain("create policy crypto_signing_keys_deny_all");
    expect(m4).toContain("create policy evidence_proof_aliases_deny_all");
    expect(m4).toContain("event_type <> 'PROOF_ACCESS_DENIED'");
    expect(m4).toContain("grant select on table");
    expect(m4).toContain("to authenticated;");
    // Zero authenticated grants on internal tables
    const grantBlock = m4.slice(m4.indexOf("grant select on table"));
    expect(grantBlock).not.toContain("crypto_signing_keys");
    expect(grantBlock).not.toContain("evidence_proof_idempotency_aliases");
  });
});
