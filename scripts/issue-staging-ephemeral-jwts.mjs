import { createClient } from "@supabase/supabase-js";
import {
  STAGING_SYNTHETIC_ACCOUNTS,
  createValidatedStagingClient,
  validateStagingTarget,
} from "./staging-target-guard.mjs";

function hasExpectedAccountClaims(user, spec) {
  const appMeta = user.app_metadata ?? {};
  const userMeta = user.user_metadata ?? {};

  if (!user.email_confirmed_at) {
    return false;
  }

  if ("role" in spec.app_metadata) {
    return (
      appMeta.role === spec.app_metadata.role &&
      !("roles" in appMeta) &&
      !("role" in userMeta)
    );
  }

  return (
    !("role" in appMeta) &&
    Array.isArray(appMeta.roles) &&
    appMeta.roles.length === 1 &&
    appMeta.roles[0] === spec.app_metadata.roles[0] &&
    userMeta.role === spec.user_metadata.role
  );
}

function parseUnverifiedJwtClaims(token) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * Authenticates the six pre-existing synthetic staging Auth accounts non-destructively
 * and returns STAGING_USER_ID_* / STAGING_JWT_* in process memory only.
 *
 * Security & lifecycle invariants:
 * - Strictly targets zmkgbhubdbhdmbcmykwy via createValidatedStagingClient.
 * - Verifies all six existing accounts via read-only listUsers BEFORE generating any token;
 *   fails closed if any account is missing, unconfirmed, or has drifted metadata.
 * - Never invokes createUser, updateUserById, deleteUser, password-reset, or metadata writes.
 * - Obtains short-lived session access JWTs via generateLink(magiclink) + verifyOtp(magiclink)
 *   without options.data, keeping passwords and role claims untouched (GoTrue updates only
 *   internal OTP/session state; PostgREST validates JWT exp statelessly until token expiry).
 * - Never logs or writes tokens or passwords to stdout or disk.
 */
export async function resolveStagingAuthSessions(stagingEnv, options = {}) {
  const target = validateStagingTarget(stagingEnv);
  const createClientFn = options.createClientFn ?? createClient;

  const adminClient = createValidatedStagingClient(
    stagingEnv,
    { key: stagingEnv.SUPABASE_SERVICE_ROLE_KEY, roleLabel: "auth_admin" },
    createClientFn,
  );
  const anonClient = createValidatedStagingClient(
    stagingEnv,
    { key: stagingEnv.SUPABASE_ANON_KEY, roleLabel: "auth_verify_otp" },
    createClientFn,
  );

  const { data: listData, error: listErr } = await adminClient.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (listErr) {
    throw new Error(`BLOCKED: Failed to list existing staging Auth users: ${listErr.message}`);
  }

  const usersByEmail = new Map();
  for (const user of listData?.users ?? []) {
    if (typeof user.email === "string" && user.email.trim()) {
      usersByEmail.set(user.email.toLowerCase(), user);
    }
  }

  // Phase 1: Validate all six pre-existing accounts before issuing any OTP/session token.
  const verifiedAccounts = [];
  for (const account of STAGING_SYNTHETIC_ACCOUNTS) {
    const existing = usersByEmail.get(account.email.toLowerCase());
    if (!existing || typeof existing.id !== "string" || !existing.id) {
      throw new Error(`BLOCKED: Missing pre-existing staging Auth account for ${account.alias}.`);
    }
    if (!hasExpectedAccountClaims(existing, account)) {
      throw new Error(
        `BLOCKED: Existing staging Auth account ${account.alias} (${existing.id}) does not match expected claims or confirmation state.`,
      );
    }
    verifiedAccounts.push({ account, existing });
  }

  // Phase 2: Authenticate verified existing accounts in memory without altering account records.
  const envVars = {};
  let minExpiresAt = Number.POSITIVE_INFINITY;

  for (const { account, existing } of verifiedAccounts) {
    const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
      type: "magiclink",
      email: account.email,
    });
    if (linkErr || !linkData?.properties?.hashed_token) {
      throw new Error(
        `BLOCKED: Unable to generate ephemeral verification token for ${account.alias}: ${linkErr?.message ?? "missing hashed_token"}`,
      );
    }
    if (linkData.user?.id && linkData.user.id !== existing.id) {
      throw new Error(`BLOCKED: Account ID mismatch during authentication for ${account.alias}.`);
    }

    const { data: otpData, error: otpErr } = await anonClient.auth.verifyOtp({
      token_hash: linkData.properties.hashed_token,
      type: "magiclink",
    });
    const accessToken = otpData?.session?.access_token;
    if (otpErr || typeof accessToken !== "string" || !accessToken) {
      throw new Error(
        `BLOCKED: Failed to authenticate ephemeral session for ${account.alias}: ${otpErr?.message ?? "missing access_token"}`,
      );
    }
    if (otpData.user?.id !== existing.id) {
      throw new Error(`BLOCKED: Authenticated user mismatch for ${account.alias}.`);
    }

    const claims = parseUnverifiedJwtClaims(accessToken);
    const nowUnix = Math.floor(Date.now() / 1000);
    if (!claims || claims.sub !== existing.id || typeof claims.exp !== "number" || claims.exp <= nowUnix) {
      throw new Error(`BLOCKED: Issued access JWT failed structural subject/expiry check for ${account.alias}.`);
    }

    minExpiresAt = Math.min(minExpiresAt, claims.exp);
    envVars[account.userIdEnvVar] = existing.id;
    envVars[account.jwtEnvVar] = accessToken;
  }

  return {
    envVars,
    summary: {
      projectRef: target.projectRef,
      accountCount: STAGING_SYNTHETIC_ACCOUNTS.length,
      earliestExpiresAtUnix: Number.isFinite(minExpiresAt) ? minExpiresAt : null,
    },
  };
}
