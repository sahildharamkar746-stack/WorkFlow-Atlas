import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = join(
  process.cwd(),
  "supabase",
  "migrations",
  "20261229060000_fix_crypto_signing_keys_key_id_check.sql",
);

/**
 * Mirrors the exact PostgreSQL CHECK constraint semantics in
 * 20261229060000_fix_crypto_signing_keys_key_id_check.sql:
 *   char_length(key_id) between 1 and 256 and key_id !~ '[\s[:cntrl:]]'
 */
function matchesPgKeyIdCheck(keyId: string): boolean {
  const codePointLength = Array.from(keyId).length;
  if (codePointLength < 1 || codePointLength > 256) return false;
  return !/[\s\u0000-\u001f\u007f]/.test(keyId);
}

describe("Corrective migration 20261229060000 (crypto_signing_keys_key_id_check)", () => {
  const sql = readFileSync(MIGRATION_PATH, "utf8");

  it("replaces {1,256} POSIX regex with PostgreSQL 17-compatible char_length + !~ '[\\s[:cntrl:]]'", () => {
    const executableSql = sql.replace(/--.*$/gm, "");
    expect(executableSql).toContain("drop constraint if exists crypto_signing_keys_key_id_check");
    expect(executableSql).toContain("add constraint crypto_signing_keys_key_id_check");
    expect(executableSql).toContain("char_length(key_id) between 1 and 256 and key_id !~ '[\\s[:cntrl:]]'");
    expect(executableSql).not.toMatch(/\{1,256\}/);
  });

  it("rejects empty key IDs and 257-character key IDs", () => {
    expect(matchesPgKeyIdCheck("")).toBe(false);
    expect(matchesPgKeyIdCheck("a".repeat(257))).toBe(false);
  });

  it("accepts 1-character, 255-character, and 256-character key IDs", () => {
    expect(matchesPgKeyIdCheck("a")).toBe(true);
    expect(matchesPgKeyIdCheck("a".repeat(255))).toBe(true);
    expect(matchesPgKeyIdCheck("a".repeat(256))).toBe(true);
  });

  it("rejects whitespace and control characters", () => {
    expect(matchesPgKeyIdCheck(" ")).toBe(false);
    expect(matchesPgKeyIdCheck("key 1")).toBe(false);
    expect(matchesPgKeyIdCheck("key\t1")).toBe(false);
    expect(matchesPgKeyIdCheck("key\n1")).toBe(false);
    expect(matchesPgKeyIdCheck("key\r1")).toBe(false);
    expect(matchesPgKeyIdCheck("\x01")).toBe(false);
    expect(matchesPgKeyIdCheck("key\x07")).toBe(false);
    expect(matchesPgKeyIdCheck("key\x1b")).toBe(false);
    expect(matchesPgKeyIdCheck("key\x7f")).toBe(false);
  });

  it("accepts all valid staging key IDs", () => {
    expect(matchesPgKeyIdCheck("staging-ed25519-2026-v1")).toBe(true);
    expect(matchesPgKeyIdCheck("staging-ed25519-rotated-test")).toBe(true);
    expect(matchesPgKeyIdCheck("staging-ed25519-revoked-test")).toBe(true);
  });
});
