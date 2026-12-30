import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const EXPECTED_STAGING_REF = "zmkgbhubdbhdmbcmykwy";
const EXPECTED_STAGING_URL = `https://${EXPECTED_STAGING_REF}.supabase.co`;

function loadEnvFile(path) {
  const raw = readFileSync(path, "utf8");
  const env = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1).replace(/\\n/g, "\n");
    }
    env[key] = val;
  }
  return env;
}

const env = loadEnvFile(".env.staging.local");
const projectRef = env.STAGING_PROJECT_REF?.trim() ?? "";
const url = env.SUPABASE_URL?.trim().replace(/\/$/, "") ?? "";
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";

if (url.toLowerCase().includes("avpyrhawufdxgzbnqfhd") || projectRef.toLowerCase() === "avpyrhawufdxgzbnqfhd") {
  throw new Error("ABORTED: Refusing to run against production project avpyrhawufdxgzbnqfhd");
}
if (projectRef !== EXPECTED_STAGING_REF || url !== EXPECTED_STAGING_URL) {
  throw new Error(`ABORTED: Target must be staging project ${EXPECTED_STAGING_REF} (${EXPECTED_STAGING_URL})`);
}
if (!serviceKey) {
  throw new Error("BLOCKED: SUPABASE_SERVICE_ROLE_KEY is missing in .env.staging.local");
}

const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const ACCOUNTS = [
  { alias: "CANDIDATE_A", email: "staging-candidate-a@workflow-atlas.invalid", app_metadata: { role: "candidate" }, user_metadata: {} },
  { alias: "CANDIDATE_B", email: "staging-candidate-b@workflow-atlas.invalid", app_metadata: { role: "candidate" }, user_metadata: {} },
  { alias: "EMPLOYER_1", email: "staging-employer-1@workflow-atlas.invalid", app_metadata: { role: "employer" }, user_metadata: {} },
  { alias: "EMPLOYER_2", email: "staging-employer-2@workflow-atlas.invalid", app_metadata: { role: "employer" }, user_metadata: {} },
  { alias: "REVIEWER_1", email: "staging-reviewer-1@workflow-atlas.invalid", app_metadata: { role: "reviewer" }, user_metadata: {} },
  { alias: "SPOOF_UNASSIGNED", email: "staging-spoof-unassigned@workflow-atlas.invalid", app_metadata: { roles: ["candidate"] }, user_metadata: { role: "candidate" } },
];

const { data: listData, error: listErr } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (listErr) {
  throw new Error(`Failed to list existing staging Auth users: ${listErr.message}`);
}
const existingByEmail = new Map(
  (listData?.users ?? []).filter((u) => u.email).map((u) => [u.email.toLowerCase(), u]),
);

for (const acct of ACCOUNTS) {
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
