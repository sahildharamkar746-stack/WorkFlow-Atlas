import { assertServerOnlyExecution } from "@/lib/crypto/server-guard";
import type { ActorRole } from "@/types/auth";

export interface ProvisioningTarget {
  email: string;
  role: ActorRole;
}

export interface ProvisionedUserRecord {
  id: string;
  email: string;
  email_confirmed_at?: string | null;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}

export interface AuthAdminClientPort {
  listUsers(): Promise<{ data: { users: ProvisionedUserRecord[] }; error: { message: string } | null }>;
  createUser(attributes: {
    email: string;
    email_confirm: false;
    app_metadata: { role: ActorRole };
  }): Promise<{ data: { user: ProvisionedUserRecord | null }; error: { message: string } | null }>;
  getUserById(
    userId: string,
  ): Promise<{ data: { user: ProvisionedUserRecord | null }; error: { message: string } | null }>;
  generateLink(params: {
    type: "invite";
    email: string;
    options?: { redirectTo?: string };
  }): Promise<{
    data: { properties?: { action_link?: string }; user: ProvisionedUserRecord | null };
    error: { message: string } | null;
  }>;
}

export interface ProvisioningResult {
  email: string;
  role: ActorRole;
  userId: string;
  action: "provisioned_and_link_generated" | "already_provisioned";
  linkDelivered: boolean;
}

export interface ProvisioningDryRunEntry {
  email: string;
  role: ActorRole;
  userId?: string;
  status: "would_provision" | "already_provisioned" | "conflict";
  existingRole?: string;
}

export interface ProvisioningDryRunResult {
  mode: "dry_run";
  plannedActions: ProvisioningDryRunEntry[];
  hasConflicts: boolean;
  canProceed: boolean;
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
 * Race-free, idempotent, fail-closed server-side Auth Admin provisioning workflow.
 *
 * Sequence for new identities:
 *   1. createUser({ email, email_confirm: false, app_metadata: { role } })
 *      — trusted role is persisted atomically BEFORE any invite link exists.
 *   2. getUserById(userId)
 *      — independent read confirms trusted app_metadata.role before link generation.
 *   3. generateLink({ type: "invite", email, options: { redirectTo } })
 *      — generates invite link only after role verification passes.
 *   4. Optional deliverInviteLink callback sends the link out-of-band without
 *      returning or logging the action_link / token.
 *
 * Note: Never chains createUser() with inviteUserByEmail(), because Supabase GoTrue
 * rejects inviteUserByEmail() for already-registered emails. If step 3 or 4 fails,
 * the unconfirmed user remains safely scoped with its trusted app_metadata.role.
 */
export async function provisionProductionIdentities(params: {
  admin: AuthAdminClientPort;
  targets: readonly ProvisioningTarget[];
  redirectTo?: string;
  deliverInviteLink?: (delivery: { email: string; role: ActorRole; actionLink: string }) => Promise<void>;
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

  // Pre-flight conflict check across the ENTIRE batch before creating any user or link.
  for (const target of params.targets) {
    const email = target.email.trim().toLowerCase();
    const existing = byEmail.get(email);
    if (existing && existing.app_metadata?.role !== target.role) {
      throw new Error(
        `Conflicting existing role for '${email}': expected '${target.role}', found '${String(existing.app_metadata?.role ?? "none")}'.`,
      );
    }
  }

  const results: ProvisioningResult[] = [];
  for (const target of params.targets) {
    const email = target.email.trim().toLowerCase();
    const existing = byEmail.get(email);

    if (existing) {
      results.push({
        email,
        role: target.role,
        userId: existing.id,
        action: "already_provisioned",
        linkDelivered: false,
      });
      continue;
    }

    const createRes = await params.admin.createUser({
      email,
      email_confirm: false,
      app_metadata: { role: target.role },
    });
    if (createRes.error || !createRes.data.user) {
      throw new Error(`User creation failed for '${email}': ${createRes.error?.message ?? "no user returned"}`);
    }

    const userId = createRes.data.user.id;
    const verifyRes = await params.admin.getUserById(userId);
    if (verifyRes.error || !verifyRes.data.user) {
      throw new Error(`Post-creation verification failed for '${email}'.`);
    }
    const verifiedRole = verifyRes.data.user.app_metadata?.role;
    if (verifiedRole !== target.role) {
      throw new Error(
        `Role verification mismatch for '${email}': expected '${target.role}', observed '${String(verifiedRole ?? "none")}'.`,
      );
    }

    const linkRes = await params.admin.generateLink({
      type: "invite",
      email,
      ...(params.redirectTo ? { options: { redirectTo: params.redirectTo } } : {}),
    });
    const actionLink = linkRes.data.properties?.action_link;
    if (linkRes.error || !actionLink) {
      throw new Error(
        `Invite link generation failed for '${email}' (user retained unconfirmed with verified role '${target.role}'): ${linkRes.error?.message ?? "missing action link"}`,
      );
    }

    let linkDelivered = false;
    if (params.deliverInviteLink) {
      await params.deliverInviteLink({ email, role: target.role, actionLink });
      linkDelivered = true;
    }

    results.push({
      email,
      role: target.role,
      userId,
      action: "provisioned_and_link_generated",
      linkDelivered,
    });
  }

  return results;
}

/**
 * Explicit read-only dry-run preflight for production Auth provisioning.
 * Calls ONLY validateProvisioningTargets() and admin.listUsers().
 * Never calls createUser, getUserById, generateLink, or any invitation mailer.
 */
export async function dryRunProvisioningIdentities(params: {
  admin: Pick<AuthAdminClientPort, "listUsers">;
  targets: readonly ProvisioningTarget[];
}): Promise<ProvisioningDryRunResult> {
  assertServerOnlyExecution("dryRunProvisioningIdentities");
  validateProvisioningTargets(params.targets);

  const listRes = await params.admin.listUsers();
  if (listRes.error) {
    throw new Error(`Dry-run preflight failed while reading existing Auth users: ${listRes.error.message}`);
  }

  const byEmail = new Map<string, ProvisionedUserRecord>();
  for (const user of listRes.data.users) {
    if (typeof user.email === "string") {
      byEmail.set(user.email.trim().toLowerCase(), user);
    }
  }

  const plannedActions: ProvisioningDryRunEntry[] = [];
  let hasConflicts = false;

  for (const target of params.targets) {
    const email = target.email.trim().toLowerCase();
    const existing = byEmail.get(email);
    if (!existing) {
      plannedActions.push({ email, role: target.role, status: "would_provision" });
      continue;
    }

    const existingRole = existing.app_metadata?.role;
    if (existingRole === target.role) {
      plannedActions.push({
        email,
        role: target.role,
        userId: existing.id,
        status: "already_provisioned",
        existingRole: target.role,
      });
    } else {
      hasConflicts = true;
      plannedActions.push({
        email,
        role: target.role,
        userId: existing.id,
        status: "conflict",
        existingRole: typeof existingRole === "string" ? existingRole : "none",
      });
    }
  }

  return {
    mode: "dry_run",
    plannedActions,
    hasConflicts,
    canProceed: !hasConflicts,
  };
}
