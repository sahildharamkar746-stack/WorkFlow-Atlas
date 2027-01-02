import { assertServerOnlyExecution } from "@/lib/crypto/server-guard";
import type { ActorRole } from "@/types/auth";

export interface ProvisioningTarget {
  email: string;
  role: ActorRole;
}

export interface ProvisionedUserRecord {
  id: string;
  email: string;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}

export interface AuthAdminClientPort {
  listUsers(): Promise<{ data: { users: ProvisionedUserRecord[] }; error: { message: string } | null }>;
  inviteUserByEmail(
    email: string,
    options: { data?: Record<string, unknown>; redirectTo?: string },
  ): Promise<{ data: { user: ProvisionedUserRecord | null }; error: { message: string } | null }>;
  updateUserById(
    userId: string,
    attributes: { app_metadata: { role: ActorRole } },
  ): Promise<{ data: { user: ProvisionedUserRecord | null }; error: { message: string } | null }>;
  getUserById(
    userId: string,
  ): Promise<{ data: { user: ProvisionedUserRecord | null }; error: { message: string } | null }>;
}

export interface ProvisioningResult {
  email: string;
  role: ActorRole;
  userId: string;
  action: "invited" | "already_provisioned";
}

const VALID_ROLES = new Set<ActorRole>(["candidate", "employer", "reviewer"]);

export function validateProvisioningTargets(targets: readonly ProvisioningTarget[]): void {
  const seenEmails = new Set<string>();
  for (const target of targets) {
    const normalized = target.email.trim().toLowerCase();
    if (!normalized || !normalized.includes("@")) {
      throw new Error(`Invalid email address for role '${target.role}'.`);
    }
    if (!VALID_ROLES.has(target.role)) {
      throw new Error(`Unsupported role '${String(target.role)}'.`);
    }
    if (seenEmails.has(normalized)) {
      throw new Error(`Duplicate email address '${normalized}' is not permitted in single-role model.`);
    }
    seenEmails.add(normalized);
  }
}

export function assertServerAdminConfig(env: Record<string, string | undefined>): {
  url: string;
  serviceRoleKey: string;
} {
  assertServerOnlyExecution("assertServerAdminConfig");
  const url = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) {
    throw new Error("Missing required SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY for Auth Admin provisioning.");
  }
  return { url, serviceRoleKey };
}

/**
 * Idempotent, fail-closed server-side Auth Admin provisioning workflow.
 * - Rejects duplicate emails and conflicting existing roles.
 * - Assigns role strictly via server-controlled app_metadata (never user_metadata).
 * - Re-reads the user record to verify trusted app_metadata.role before returning.
 * - Never logs keys, tokens, or invitation URLs.
 */
export async function provisionProductionIdentities(params: {
  admin: AuthAdminClientPort;
  targets: readonly ProvisioningTarget[];
  redirectTo?: string;
}): Promise<ProvisioningResult[]> {
  assertServerOnlyExecution("provisionProductionIdentities");
  validateProvisioningTargets(params.targets);

  const listRes = await params.admin.listUsers();
  if (listRes.error) {
    throw new Error(`Failed to inspect existing Auth users: ${listRes.error.message}`);
  }

  const byEmail = new Map<string, ProvisionedUserRecord>();
  for (const user of listRes.data.users) {
    if (typeof user.email === "string") {
      byEmail.set(user.email.trim().toLowerCase(), user);
    }
  }

  const results: ProvisioningResult[] = [];
  for (const target of params.targets) {
    const email = target.email.trim().toLowerCase();
    const existing = byEmail.get(email);

    if (existing) {
      const existingRole = existing.app_metadata?.role;
      if (existingRole !== target.role) {
        throw new Error(
          `Conflicting existing role for '${email}': expected '${target.role}', found '${String(existingRole ?? "none")}'.`,
        );
      }
      results.push({
        email,
        role: target.role,
        userId: existing.id,
        action: "already_provisioned",
      });
      continue;
    }

    const inviteRes = await params.admin.inviteUserByEmail(
      email,
      params.redirectTo ? { redirectTo: params.redirectTo } : {},
    );
    if (inviteRes.error || !inviteRes.data.user) {
      throw new Error(`Invitation failed for '${email}': ${inviteRes.error?.message ?? "no user returned"}`);
    }

    const userId = inviteRes.data.user.id;
    const updateRes = await params.admin.updateUserById(userId, {
      app_metadata: { role: target.role },
    });
    if (updateRes.error || !updateRes.data.user) {
      throw new Error(`Role assignment failed for '${email}': ${updateRes.error?.message ?? "no user returned"}`);
    }

    const verifyRes = await params.admin.getUserById(userId);
    if (verifyRes.error || !verifyRes.data.user) {
      throw new Error(`Post-assignment verification failed for '${email}'.`);
    }
    const verifiedRole = verifyRes.data.user.app_metadata?.role;
    if (verifiedRole !== target.role) {
      throw new Error(
        `Role verification mismatch for '${email}': expected '${target.role}', observed '${String(verifiedRole ?? "none")}'.`,
      );
    }

    results.push({
      email,
      role: target.role,
      userId,
      action: "invited",
    });
  }

  return results;
}
