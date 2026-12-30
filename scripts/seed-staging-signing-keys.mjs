import { createHash, timingSafeEqual } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import {
  createValidatedStagingClient,
  loadStagingEnvFromFile,
  validateRequiredStagingVars,
  validateStagingTarget,
} from "./staging-target-guard.mjs";

function sha256Hex(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function equalHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== 64 || b.length !== 64) {
    return false;
  }
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

function isoOrNull(val) {
  return val == null ? null : new Date(val).toISOString();
}

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const env = loadStagingEnvFromFile(join(repoRoot, ".env.staging.local"));
validateStagingTarget(env);
validateRequiredStagingVars(env, ["SUPABASE_SERVICE_ROLE_KEY", "WORKFLOW_ATLAS_PUBLIC_KEYS_JSON"]);

const expectedRecords = JSON.parse(env.WORKFLOW_ATLAS_PUBLIC_KEYS_JSON);
if (!Array.isArray(expectedRecords) || expectedRecords.length !== 3) {
  throw new Error("ABORTED: Expected exactly 3 public key records in WORKFLOW_ATLAS_PUBLIC_KEYS_JSON");
}

const rowsToInsert = expectedRecords.map((rec) => {
  if (rec.publicKey?.format !== "spki-pem" || typeof rec.publicKey?.key !== "string") {
    throw new Error(`ABORTED: Invalid publicKey format for ${rec.keyId}`);
  }
  if (/PRIVATE\s+KEY/i.test(rec.publicKey.key)) {
    throw new Error(`ABORTED: Private key material detected in public key record ${rec.keyId}`);
  }
  return {
    key_id: rec.keyId,
    algorithm: rec.algorithm,
    public_key_format: rec.publicKey.format,
    public_key_pem: rec.publicKey.key,
    public_key_der_base64: null,
    status: rec.status,
    not_before: rec.notBefore,
    not_after: rec.notAfter ?? null,
    rotated_at: rec.rotatedAt ?? null,
    grace_until: rec.graceUntil ?? null,
    revoked_at: rec.revokedAt ?? null,
    revocation_reason: rec.revocationReason ?? null,
  };
});

const client = createValidatedStagingClient(
  env,
  { key: env.SUPABASE_SERVICE_ROLE_KEY, roleLabel: "seed_signing_keys" },
  createClient,
);

// 1. Idempotent insert: INSERT ... ON CONFLICT (key_id) DO NOTHING (never updates existing records)
const { error: insertError } = await client
  .from("crypto_signing_keys")
  .upsert(rowsToInsert, { onConflict: "key_id", ignoreDuplicates: true });

if (insertError) {
  throw new Error(`FAILED_SEED: ${insertError.code ?? ""} ${insertError.message}`);
}

// 2. Post-insert verification: fail closed on missing, extra, or conflicting records
const { data: actualRows, error: selectError } = await client
  .from("crypto_signing_keys")
  .select("key_id, algorithm, public_key_format, public_key_pem, public_key_der_base64, status, not_before, not_after, rotated_at, grace_until, revoked_at, revocation_reason")
  .order("key_id", { ascending: true });

if (selectError || !Array.isArray(actualRows)) {
  throw new Error(`FAILED_VERIFY_READ: ${selectError?.message ?? "No rows returned"}`);
}

if (actualRows.length !== 3) {
  throw new Error(`CONFLICT_OR_COUNT_MISMATCH: Expected exactly 3 rows in crypto_signing_keys, found ${actualRows.length}`);
}

const actualById = new Map(actualRows.map((row) => [row.key_id, row]));

for (const expected of rowsToInsert) {
  const actual = actualById.get(expected.key_id);
  if (!actual) {
    throw new Error(`MISSING_KEY_RECORD: ${expected.key_id}`);
  }

  const expectedFp = sha256Hex(expected.public_key_pem);
  const actualFp = typeof actual.public_key_pem === "string" ? sha256Hex(actual.public_key_pem) : "";
  if (!equalHex(expectedFp, actualFp)) {
    throw new Error(`CONFLICTING_PUBLIC_KEY_FINGERPRINT: ${expected.key_id}`);
  }

  const checks = [
    ["algorithm", actual.algorithm === expected.algorithm],
    ["public_key_format", actual.public_key_format === expected.public_key_format],
    ["public_key_der_base64", actual.public_key_der_base64 === null],
    ["status", actual.status === expected.status],
    ["not_before", isoOrNull(actual.not_before) === isoOrNull(expected.not_before)],
    ["not_after", isoOrNull(actual.not_after) === isoOrNull(expected.not_after)],
    ["rotated_at", isoOrNull(actual.rotated_at) === isoOrNull(expected.rotated_at)],
    ["grace_until", isoOrNull(actual.grace_until) === isoOrNull(expected.grace_until)],
    ["revoked_at", isoOrNull(actual.revoked_at) === isoOrNull(expected.revoked_at)],
    ["revocation_reason", (actual.revocation_reason ?? null) === (expected.revocation_reason ?? null)],
  ];

  const failed = checks.filter(([, ok]) => !ok).map(([field]) => field);
  if (failed.length > 0) {
    throw new Error(`CONFLICTING_KEY_METADATA(${expected.key_id}): mismatch in [${failed.join(", ")}]`);
  }

  console.log(`VERIFIED_KEY key_id=${expected.key_id} status=${actual.status} algorithm=${actual.algorithm} fingerprint_match=true`);
}

console.log("STAGING_SIGNING_KEYS_VERIFIED count=3");
