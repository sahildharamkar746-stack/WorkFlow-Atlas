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

  it("Migration 5 (F02 strict SELECT-only correction) direct-grant migration-source check leaves direct SELECT-only service_role grants across all 5 RPC-written tables and matches live denial coverage", () => {
    const rpcTables = [
      "evidence_events",
      "evidence_validation_results",
      "evidence_proofs",
      "evidence_proof_items",
      "evidence_proof_idempotency_aliases",
    ] as const;

    const m5 = readMigration("20261229050000_revoke_evidence_proofs_service_role_update.sql");
    const m7 = readMigration("20261229070000_create_proof_lifecycle_transition_rpc.sql");
    expect(m5).not.toMatch(/create\s+(or\s+replace\s+)?function/i);
    expect(m5).not.toMatch(/grant\s+/i);

    // Direct-grant migration-source check across Migrations 1-5 + 7:
    // This parser evaluates direct GRANT/REVOKE statements targeting `service_role` only.
    // It does not evaluate PostgreSQL's complete effective ACL model (such as ALTER DEFAULT
    // PRIVILEGES, role membership/inheritance, object ownership, or PUBLIC privileges).
    const allSql = [
      m1,
      m2,
      m3,
      m4,
      m5,
      m7,
    ].join("\n");

    const directServiceRolePrivs = new Map<string, Set<string>>(
      rpcTables.map((t) => [t, new Set<string>()]),
    );

    const stmtRegex = /(revoke|grant)\s+([^;]+?)\s+on\s+(?:table\s+)?public\.([a-z0-9_]+)\s+(from|to)\s+([^;]+);/gi;
    for (const match of allSql.matchAll(stmtRegex)) {
      const action = match[1].toLowerCase();
      const privList = match[2].toUpperCase().split(",").map((s) => s.trim());
      const table = match[3].toLowerCase();
      const targetRoles = match[5]
        .toLowerCase()
        .split(",")
        .map((r) => r.trim().replace(/^(?:role|group)\s+/, "").replace(/^"(.+)"$/, "$1"));
      if (!directServiceRolePrivs.has(table) || !targetRoles.some((role) => role === "service_role")) {
        continue;
      }
      const set = directServiceRolePrivs.get(table)!;
      if (action === "revoke" && privList.some((p) => p === "ALL" || p === "ALL PRIVILEGES")) {
        set.clear();
      } else if (action === "revoke") {
        for (const p of privList) set.delete(p);
      } else if (action === "grant") {
        for (const p of privList) set.add(p);
      }
    }

    for (const table of rpcTables) {
      expect(Array.from(directServiceRolePrivs.get(table)!)).toEqual(["SELECT"]);
    }

    // Structural verification of tests/live-staging-security.test.ts 5-table write-denial matrix & repeatability
    const liveTestSource = readFileSync(
      join(process.cwd(), "tests", "live-staging-security.test.ts"),
      "utf8",
    );
    for (const table of rpcTables) {
      for (const op of ["insert", "update", "delete"] as const) {
        const pattern = new RegExp(
          `svc\\s*\\.from\\(["']${table}["']\\)\\s*\\.${op}\\((?:(?!\\.from\\()[\\s\\S])*?\\.code\\)\\.toBe\\("42501"\\)`,
          "m",
        );
        expect(liveTestSource, `Expected svc ${op} -> 42501 assertion on ${table}`).toMatch(pattern);
      }
    }
    expect(liveTestSource).toContain("UNVERIFIED");
    expect(liveTestSource).not.toMatch(/["'][0-9a-f]["']\.repeat\(64\)/i);
  });

  it("Migration 7 (Cycle 004 F05) defines transition_evidence_proof_status_atomic with SECURITY DEFINER, L1 lock, A2 ownership, and atomic audit without table GRANTs", () => {
    const m7 = readMigration("20261229070000_create_proof_lifecycle_transition_rpc.sql");
    expect(m7).toContain("create or replace function public.transition_evidence_proof_status_atomic(");
    expect(m7).toContain("security definer");
    expect(m7).toContain("set search_path = pg_catalog, public");
    expect(m7).toContain("owner to postgres");
    expect(m7).toContain("from public, anon, authenticated, service_role;");
    expect(m7).toContain("to service_role;");
    expect(m7).not.toMatch(/grant\s+execute\s+on\s+function\b[\s\S]*?\bto\s+(?:public|anon|authenticated)\b/i);
    expect(m7).toContain("if p_actor_id <> p_candidate_id then");
    expect(m7).toContain("CANDIDATE_OWNERSHIP_REQUIRED");
    expect(m7).not.toContain("p_actor_role");
    expect(m7).not.toMatch(/'service'/i);
    expect(m7).toContain("hashtextextended('proof:' || p_candidate_id::text, 0)");
    expect(m7).toContain("PROOF_OWNERSHIP_OR_EXISTENCE_FAILED");
    expect(m7).toContain("PROOF_REVOKED_TERMINAL");
    expect(m7).toContain("INVALID_PROOF_STATUS_TRANSITION");
    expect(m7).toContain("insert into public.proof_audit_events");
    expect(m7).not.toMatch(/grant\s+(?:select|insert|update|delete|all)\s+on\s+table/i);
    expect(m7).not.toMatch(/create\s+policy\b/i);
  });
});
