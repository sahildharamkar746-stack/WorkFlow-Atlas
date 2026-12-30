import { createHash, timingSafeEqual } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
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

/**
 * Parses public-key seed records from STAGING_SEED_PUBLIC_KEYS_JSON (preferred) or
 * WORKFLOW_ATLAS_PUBLIC_KEYS_JSON. Supports the canonical runtime schema ({ format, publicKey })
 * as well as legacy nested seed entries ({ publicKey: { format, key } }) without altering
 * runtime fail-closed validation in lib/crypto/key-registry.ts.
 */
export function buildSeedKeyRows(env) {
  const rawSeedJson =
    typeof env.STAGING_SEED_PUBLIC_KEYS_JSON === "string" && env.STAGING_SEED_PUBLIC_KEYS_JSON.trim().length > 0
      ? env.STAGING_SEED_PUBLIC_KEYS_JSON
      : env.WORKFLOW_ATLAS_PUBLIC_KEYS_JSON;

  if (typeof rawSeedJson !== "string" || rawSeedJson.trim().length === 0) {
    throw new Error("ABORTED: Missing STAGING_SEED_PUBLIC_KEYS_JSON (or WORKFLOW_ATLAS_PUBLIC_KEYS_JSON) for key seeding");
  }

  let expectedRecords;
  try {
    expectedRecords = JSON.parse(rawSeedJson);
  } catch {
    throw new Error("ABORTED: Seed public key JSON is malformed");
  }

  if (!Array.isArray(expectedRecords) || expectedRecords.length !== 3) {
    throw new Error("ABORTED: Expected exactly 3 public key records in seed JSON");
  }

  return expectedRecords.map((rec) => {
    const format = typeof rec?.format === "string" ? rec.format : rec?.publicKey?.format;
    const keyMaterial =
      typeof rec?.publicKey === "string"
        ? rec.publicKey
        : typeof rec?.publicKey?.key === "string"
          ? rec.publicKey.key
          : null;

    if ((format !== "spki-pem" && format !== "spki-der-base64") || typeof keyMaterial !== "string" || keyMaterial.trim().length === 0) {
      throw new Error(`ABORTED: Invalid publicKey format for ${rec?.keyId ?? "<unknown>"}`);
    }
    if (/PRIVATE\s+KEY/i.test(keyMaterial)) {
      throw new Error(`ABORTED: Private key material detected in public key record ${rec?.keyId ?? "<unknown>"}`);
    }

    return {
      key_id: rec.keyId,
      algorithm: rec.algorithm,
      public_key_format: format,
      public_key_pem: format === "spki-pem" ? keyMaterial : null,
      public_key_der_base64: format === "spki-der-base64" ? keyMaterial : null,
      status: rec.status,
      not_before: rec.notBefore,
      not_after: rec.notAfter ?? null,
      rotated_at: rec.rotatedAt ?? null,
      grace_until: rec.graceUntil ?? null,
      revoked_at: rec.revokedAt ?? null,
      revocation_reason: rec.revocationReason ?? null,
    };
  });
}

export async function runSeedStagingSigningKeys() {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const env = loadStagingEnvFromFile(join(repoRoot, ".env.staging.local"));
  validateStagingTarget(env);
  validateRequiredStagingVars(env, ["SUPABASE_SERVICE_ROLE_KEY"]);

  const rowsToInsert = buildSeedKeyRows(env);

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

    const expectedMat = expected.public_key_pem ?? expected.public_key_der_base64 ?? "";
    const actualMat = actual.public_key_pem ?? actual.public_key_der_base64 ?? "";
    if (!equalHex(sha256Hex(expectedMat), sha256Hex(actualMat))) {
      throw new Error(`CONFLICTING_PUBLIC_KEY_FINGERPRINT: ${expected.key_id}`);
    }

    const checks = [
      ["algorithm", actual.algorithm === expected.algorithm],
      ["public_key_format", actual.public_key_format === expected.public_key_format],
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
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  await runSeedStagingSigningKeys();
}
