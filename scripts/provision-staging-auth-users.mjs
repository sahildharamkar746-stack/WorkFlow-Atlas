import { randomBytes } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import {
  STAGING_SYNTHETIC_ACCOUNTS,
  createValidatedStagingClient,
  loadStagingEnvFromFile,
  validateStagingTarget,
} from "./staging-target-guard.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const env = loadStagingEnvFromFile(join(repoRoot, ".env.staging.local"));
validateStagingTarget(env);

const admin = createValidatedStagingClient(
  env,
  { key: env.SUPABASE_SERVICE_ROLE_KEY, roleLabel: "provision_auth_admin" },
  createClient,
);

const { data: listData, error: listErr } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (listErr) {
  throw new Error(`Failed to list existing staging Auth users: ${listErr.message}`);
}
const existingByEmail = new Map(
  (listData?.users ?? []).filter((u) => u.email).map((u) => [u.email.toLowerCase(), u]),
);

for (const acct of STAGING_SYNTHETIC_ACCOUNTS) {
  const existing = existingByEmail.get(acct.email.toLowerCase());
  if (existing) {
    const { data, error } = await admin.auth.admin.updateUserById(existing.id, {
      email_confirm: true,
      app_metadata: acct.app_metadata,
      user_metadata: acct.user_metadata,
    });
    if (error || !data?.user) {
      console.error(`FAILED_RECONCILE ${acct.alias}: ${error?.message ?? "unknown error"}`);
      process.exitCode = 1;
      continue;
    }
    console.log(`RECONCILED ${acct.alias}: id=${data.user.id} app_metadata=${JSON.stringify(data.user.app_metadata)}`);
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email: acct.email,
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
      app_metadata: acct.app_metadata,
      user_metadata: acct.user_metadata,
    });
    if (error || !data?.user) {
      console.error(`FAILED_CREATE ${acct.alias}: ${error?.message ?? "unknown error"}`);
      process.exitCode = 1;
      continue;
    }
    console.log(`PROVISIONED ${acct.alias}: id=${data.user.id} app_metadata=${JSON.stringify(data.user.app_metadata)}`);
  }
}
