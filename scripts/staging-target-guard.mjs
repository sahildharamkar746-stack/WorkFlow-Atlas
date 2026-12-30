import { readFileSync } from "node:fs";

export const EXPECTED_STAGING_PROJECT_REF = "zmkgbhubdbhdmbcmykwy";
export const EXPECTED_STAGING_HOSTNAME = `${EXPECTED_STAGING_PROJECT_REF}.supabase.co`;
export const EXPECTED_STAGING_ORIGIN = `https://${EXPECTED_STAGING_HOSTNAME}`;
export const FORBIDDEN_PRODUCTION_PROJECT_REF = "avpyrhawufdxgzbnqfhd";

export const REQUIRED_STAGING_ENV_FILE_VARS = [
  "STAGING_PROJECT_REF",
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "WORKFLOW_ATLAS_SIGNING_KEY_ID",
];

export const REQUIRED_STAGING_RUNTIME_VARS = [
  ...REQUIRED_STAGING_ENV_FILE_VARS,
  "STAGING_USER_ID_CANDIDATE_A",
  "STAGING_USER_ID_CANDIDATE_B",
  "STAGING_USER_ID_EMPLOYER_1",
  "STAGING_JWT_CANDIDATE_A",
  "STAGING_JWT_CANDIDATE_B",
  "STAGING_JWT_EMPLOYER_1",
  "STAGING_JWT_EMPLOYER_2",
  "STAGING_JWT_REVIEWER_1",
  "STAGING_JWT_SPOOF_UNASSIGNED",
];

export const STAGING_SYNTHETIC_ACCOUNTS = [
  {
    alias: "CANDIDATE_A",
    email: "staging-candidate-a@workflow-atlas.invalid",
    userIdEnvVar: "STAGING_USER_ID_CANDIDATE_A",
    jwtEnvVar: "STAGING_JWT_CANDIDATE_A",
    app_metadata: { role: "candidate" },
    user_metadata: {},
  },
  {
    alias: "CANDIDATE_B",
    email: "staging-candidate-b@workflow-atlas.invalid",
    userIdEnvVar: "STAGING_USER_ID_CANDIDATE_B",
    jwtEnvVar: "STAGING_JWT_CANDIDATE_B",
    app_metadata: { role: "candidate" },
    user_metadata: {},
  },
  {
    alias: "EMPLOYER_1",
    email: "staging-employer-1@workflow-atlas.invalid",
    userIdEnvVar: "STAGING_USER_ID_EMPLOYER_1",
    jwtEnvVar: "STAGING_JWT_EMPLOYER_1",
    app_metadata: { role: "employer" },
    user_metadata: {},
  },
  {
    alias: "EMPLOYER_2",
    email: "staging-employer-2@workflow-atlas.invalid",
    userIdEnvVar: "STAGING_USER_ID_EMPLOYER_2",
    jwtEnvVar: "STAGING_JWT_EMPLOYER_2",
    app_metadata: { role: "employer" },
    user_metadata: {},
  },
  {
    alias: "REVIEWER_1",
    email: "staging-reviewer-1@workflow-atlas.invalid",
    userIdEnvVar: "STAGING_USER_ID_REVIEWER_1",
    jwtEnvVar: "STAGING_JWT_REVIEWER_1",
    app_metadata: { role: "reviewer" },
    user_metadata: {},
  },
  {
    alias: "SPOOF_UNASSIGNED",
    email: "staging-spoof-unassigned@workflow-atlas.invalid",
    userIdEnvVar: "STAGING_USER_ID_SPOOF_UNASSIGNED",
    jwtEnvVar: "STAGING_JWT_SPOOF_UNASSIGNED",
    app_metadata: { roles: ["candidate"] },
    user_metadata: { role: "candidate" },
  },
];

// Strict OS/Node/Vitest parent environment allowlist: excludes NODE_OPTIONS, DOTENV_*, VITE_*,
// VITEST_*, SUPABASE_*, STAGING_*, WORKFLOW_ATLAS_*, NEXT_PUBLIC_*, VERCEL_*, DATABASE_URL, POSTGRES_*.
export const ALLOWED_PARENT_ENV_VARS = new Set([
  "PATH",
  "PATHEXT",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "COMSPEC",
  "WINDIR",
  "TEMP",
  "TMP",
  "APPDATA",
  "LOCALAPPDATA",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "HOME",
  "OS",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "COMMONPROGRAMFILES",
  "LANG",
  "LC_ALL",
  "TZ",
  "TERM",
  "COLORTERM",
  "FORCE_COLOR",
  "NO_COLOR",
  "CI",
  "NODE_EXTRA_CA_CERTS",
]);

const RUNTIME_AUTH_VARS = new Set([
  "STAGING_USER_ID_CANDIDATE_A",
  "STAGING_USER_ID_CANDIDATE_B",
  "STAGING_USER_ID_EMPLOYER_1",
  "STAGING_USER_ID_EMPLOYER_2",
  "STAGING_USER_ID_REVIEWER_1",
  "STAGING_USER_ID_SPOOF_UNASSIGNED",
  "STAGING_JWT_CANDIDATE_A",
  "STAGING_JWT_CANDIDATE_B",
  "STAGING_JWT_EMPLOYER_1",
  "STAGING_JWT_EMPLOYER_2",
  "STAGING_JWT_REVIEWER_1",
  "STAGING_JWT_SPOOF_UNASSIGNED",
]);

const DISALLOWED_FILE_KEYS = /^(NODE_OPTIONS|DOTENV_)/i;
const SENSITIVE_PARENT_CHECK_KEYS = /^(SUPABASE_|NEXT_PUBLIC_|WORKFLOW_ATLAS_|STAGING_|DATABASE_URL|POSTGRES_|VITE_|VERCEL_|NODE_OPTIONS|DOTENV_)/i;

/** Parse dotenv file contents without executing shell interpolation or exposing values. */
export function parseEnvFileContent(rawContent) {
  const parsed = {};
  for (const line of rawContent.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1).replace(/\\n/g, "\n");
    }
    if (key) {
      parsed[key] = val;
    }
  }
  return parsed;
}

/** Explicitly load staging env vars from .env.staging.local without touching .env.local. */
export function loadStagingEnvFromFile(filePath = ".env.staging.local") {
  let raw;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`BLOCKED: Unable to read staging environment file "${filePath}": ${detail}`);
  }
  return parseEnvFileContent(raw);
}

/**
 * Positive allowlist validator for the isolated staging Supabase project.
 * Fails closed without echoing raw input values (preventing mispasted secret disclosure).
 */
export function validateStagingTarget(env = process.env) {
  const rawProjectRef = typeof env.STAGING_PROJECT_REF === "string" ? env.STAGING_PROJECT_REF.trim() : "";
  const rawUrl = typeof env.SUPABASE_URL === "string" ? env.SUPABASE_URL.trim() : "";

  if (rawProjectRef.toLowerCase().includes(FORBIDDEN_PRODUCTION_PROJECT_REF)) {
    throw new Error(
      `ABORTED: Refusing to execute against production project ${FORBIDDEN_PRODUCTION_PROJECT_REF} (STAGING_PROJECT_REF).`,
    );
  }
  if (rawUrl.toLowerCase().includes(FORBIDDEN_PRODUCTION_PROJECT_REF)) {
    throw new Error(
      `ABORTED: Refusing to execute against production project ${FORBIDDEN_PRODUCTION_PROJECT_REF} (SUPABASE_URL).`,
    );
  }

  if (!rawProjectRef) {
    throw new Error(
      `BLOCKED: Missing required STAGING_PROJECT_REF (expected ${EXPECTED_STAGING_PROJECT_REF}).`,
    );
  }
  if (rawProjectRef !== EXPECTED_STAGING_PROJECT_REF) {
    throw new Error(
      `ABORTED: Unexpected STAGING_PROJECT_REF (expected ${EXPECTED_STAGING_PROJECT_REF}).`,
    );
  }

  if (!rawUrl) {
    throw new Error(
      `BLOCKED: Missing required SUPABASE_URL (expected ${EXPECTED_STAGING_ORIGIN}).`,
    );
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error(`ABORTED: Malformed SUPABASE_URL (expected ${EXPECTED_STAGING_ORIGIN}).`);
  }

  const normalizedHost = parsedUrl.hostname.toLowerCase();
  if (normalizedHost.includes(FORBIDDEN_PRODUCTION_PROJECT_REF)) {
    throw new Error(
      `ABORTED: Refusing to execute against production host ${FORBIDDEN_PRODUCTION_PROJECT_REF}.`,
    );
  }

  const isExactStagingOrigin =
    parsedUrl.protocol === "https:" &&
    !parsedUrl.username &&
    !parsedUrl.password &&
    !parsedUrl.port &&
    (parsedUrl.pathname === "" || parsedUrl.pathname === "/") &&
    !parsedUrl.search &&
    !parsedUrl.hash &&
    normalizedHost === EXPECTED_STAGING_HOSTNAME;

  if (!isExactStagingOrigin) {
    throw new Error(
      `ABORTED: Unexpected SUPABASE_URL target (must be exact canonical origin ${EXPECTED_STAGING_ORIGIN} with no credentials, port, path, query, or fragment).`,
    );
  }

  return {
    projectRef: EXPECTED_STAGING_PROJECT_REF,
    url: EXPECTED_STAGING_ORIGIN,
  };
}

/** Verify all required staging variable names are non-empty without exposing any values. */
export function validateRequiredStagingVars(
  env = process.env,
  requiredVars = REQUIRED_STAGING_RUNTIME_VARS,
) {
  const missing = [];
  for (const name of requiredVars) {
    const val = typeof env[name] === "string" ? env[name].trim() : "";
    if (!val) missing.push(name);
  }
  if (missing.length > 0) {
    throw new Error(`BLOCKED: Missing required staging env var(s): ${missing.join(", ")}`);
  }
}

/**
 * Construct a Supabase client only after positive staging target validation succeeds.
 * Ensures zero client instances can ever be created against production or unvalidated targets.
 */
export function createValidatedStagingClient(env, clientOptions, createClientFn) {
  const target = validateStagingTarget(env);
  if (typeof createClientFn !== "function") {
    throw new Error("BLOCKED: createClientFn must be a function.");
  }

  const key = typeof clientOptions?.key === "string" ? clientOptions.key.trim() : "";
  if (!key) {
    throw new Error(
      `BLOCKED: Missing Supabase credential for ${clientOptions?.roleLabel ?? "staging"} client.`,
    );
  }

  const jwt = typeof clientOptions?.jwt === "string" ? clientOptions.jwt.trim() : "";
  if (clientOptions?.jwt !== undefined && !jwt) {
    throw new Error(
      `BLOCKED: Empty bearer JWT for ${clientOptions?.roleLabel ?? "authenticated"} client.`,
    );
  }

  return createClientFn(target.url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(jwt ? { global: { headers: { authorization: `Bearer ${jwt}` } } } : {}),
  });
}

function assertCleanParentEnv(parentEnv) {
  for (const [key, value] of Object.entries(parentEnv)) {
    if (typeof value !== "string") continue;
    if (
      SENSITIVE_PARENT_CHECK_KEYS.test(key) &&
      value.toLowerCase().includes(FORBIDDEN_PRODUCTION_PROJECT_REF)
    ) {
      throw new Error(
        `ABORTED: Parent shell environment references production project ${FORBIDDEN_PRODUCTION_PROJECT_REF} (${key}).`,
      );
    }
  }
}

/**
 * Build base isolated environment containing ONLY strict OS allowlist vars and .env.staging.local
 * values (excluding NODE_OPTIONS / DOTENV_*), then validate the staging target and base credentials.
 */
export function buildIsolatedBaseStagingEnv(stagingFileEnv, parentEnv = process.env) {
  assertCleanParentEnv(parentEnv);

  const isolated = {};
  for (const [key, value] of Object.entries(parentEnv)) {
    if (typeof value !== "string") continue;
    if (!ALLOWED_PARENT_ENV_VARS.has(key.toUpperCase())) continue;
    isolated[key] = value;
  }

  for (const [key, value] of Object.entries(stagingFileEnv)) {
    if (DISALLOWED_FILE_KEYS.test(key)) continue;
    if (typeof value === "string" && value.trim()) {
      isolated[key] = value;
    }
  }

  // Validate positive target allowlist before inspecting credential completeness.
  validateStagingTarget(isolated);
  validateRequiredStagingVars(isolated, REQUIRED_STAGING_ENV_FILE_VARS);

  return isolated;
}

/**
 * Build final child-process environment for Vitest live staging acceptance.
 * Only allows OS allowlisted vars, authoritative .env.staging.local config, and
 * allowed runtime-generated STAGING_USER_ID_* / STAGING_JWT_* variables.
 */
export function buildIsolatedStagingEnv(
  stagingFileEnv,
  parentEnv = process.env,
  runtimeAuthEnv = undefined,
) {
  const isolated = buildIsolatedBaseStagingEnv(stagingFileEnv, parentEnv);

  const authSource = runtimeAuthEnv ?? parentEnv;
  for (const varName of RUNTIME_AUTH_VARS) {
    const existing = typeof isolated[varName] === "string" ? isolated[varName].trim() : "";
    if (existing) continue;
    const candidate = typeof authSource[varName] === "string" ? authSource[varName].trim() : "";
    if (candidate) {
      isolated[varName] = candidate;
    }
  }

  isolated.STAGING_LIVE_ACCEPTANCE = "1";

  validateStagingTarget(isolated);
  validateRequiredStagingVars(isolated, REQUIRED_STAGING_RUNTIME_VARS);

  return isolated;
}
