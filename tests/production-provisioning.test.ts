import { describe, expect, it, vi } from "vitest";
import {
  assertServerAdminConfig,
  dryRunProvisioningIdentities,
  provisionProductionIdentities,
  validateProvisioningTargets,
  type AuthAdminClientPort,
  type ProvisionedUserRecord,
} from "@/lib/auth/production-provisioning";
import type { ActorRole } from "@/types/auth";

const TARGETS = [
  { email: "shlokthakur117+candidate@gmail.com", role: "candidate" as ActorRole },
  { email: "shlokthakur117+employer@gmail.com", role: "employer" as ActorRole },
  { email: "shlokthakur117+reviewer@gmail.com", role: "reviewer" as ActorRole },
];

function createInMemoryAdmin(
  initial: ProvisionedUserRecord[] = [],
  options?: {
    corruptVerifyRole?: boolean;
    failListUsers?: boolean;
    failCreateUser?: boolean;
    failGenerateLink?: boolean;
  },
): AuthAdminClientPort & { users: ProvisionedUserRecord[]; callOrder: string[]; linkGeneratedCount: number } {
  const users: ProvisionedUserRecord[] = structuredClone(initial);
  const callOrder: string[] = [];
  let linkGeneratedCount = 0;

  return {
    users,
    callOrder,
    get linkGeneratedCount() {
      return linkGeneratedCount;
    },
    async listUsers() {
      callOrder.push("listUsers");
      if (options?.failListUsers) {
        return { data: { users: [] }, error: { message: "admin list failed" } };
      }
      return { data: { users: structuredClone(users) }, error: null };
    },
    async createUser(attrs) {
      callOrder.push(`createUser:${attrs.email}:${attrs.app_metadata.role}`);
      if (options?.failCreateUser) {
        return { data: { user: null }, error: { message: "create failed" } };
      }
      const user: ProvisionedUserRecord = {
        id: `00000000-0000-4000-8000-00000000000${users.length + 1}`,
        email: attrs.email,
        email_confirmed_at: null,
        app_metadata: { role: attrs.app_metadata.role },
        user_metadata: {},
      };
      users.push(user);
      return { data: { user: structuredClone(user) }, error: null };
    },
    async getUserById(userId) {
      callOrder.push(`getUserById:${userId}`);
      const user = users.find((u) => u.id === userId);
      if (!user) return { data: { user: null }, error: { message: "not found" } };
      if (options?.corruptVerifyRole) {
        return { data: { user: { ...user, app_metadata: { role: "candidate" } } }, error: null };
      }
      return { data: { user: structuredClone(user) }, error: null };
    },
    async generateLink(params) {
      callOrder.push(`generateLink:${params.email}`);
      if (options?.failGenerateLink) {
        return { data: { user: null }, error: { message: "link generation failed" } };
      }
      linkGeneratedCount += 1;
      const user = users.find((u) => u.email === params.email) ?? null;
      return {
        data: {
          properties: { action_link: `https://example.supabase.co/auth/v1/verify?token=SECRET_TOKEN_${linkGeneratedCount}` },
          user: user ? structuredClone(user) : null,
        },
        error: null,
      };
    },
  };
}

describe("Race-free production Auth Admin provisioning", () => {
  it("persists trusted app_metadata.role BEFORE generating or delivering any invite link", async () => {
    const admin = createInMemoryAdmin();
    const deliver = vi.fn(async () => {});
    const results = await provisionProductionIdentities({
      admin,
      targets: TARGETS,
      redirectTo: "https://workflow-atlas-chi.vercel.app/auth/callback",
      deliverInviteLink: deliver,
    });

    expect(results).toHaveLength(3);
    expect(results.every((r) => r.action === "provisioned_and_link_generated" && r.linkDelivered)).toBe(true);
    expect(admin.users.map((u) => u.app_metadata?.role)).toEqual(["candidate", "employer", "reviewer"]);
    expect(admin.users.every((u) => u.email_confirmed_at === null)).toBe(true);
    expect(admin.users.every((u) => u.user_metadata?.role === undefined)).toBe(true);
    expect(deliver).toHaveBeenCalledTimes(3);

    // Strictly verify order for first identity: createUser -> getUserById -> generateLink
    expect(admin.callOrder.slice(0, 4)).toEqual([
      "listUsers",
      "createUser:shlokthakur117+candidate@gmail.com:candidate",
      "getUserById:00000000-0000-4000-8000-000000000001",
      "generateLink:shlokthakur117+candidate@gmail.com",
    ]);

    // Never leaks action_link or SECRET_TOKEN into return value
    expect(JSON.stringify(results)).not.toContain("SECRET_TOKEN");
  });

  it("halts before generating any invite link when role verification fails", async () => {
    const admin = createInMemoryAdmin([], { corruptVerifyRole: true });
    const deliver = vi.fn(async () => {});

    await expect(
      provisionProductionIdentities({
        admin,
        targets: [{ email: "shlokthakur117+reviewer@gmail.com", role: "reviewer" }],
        deliverInviteLink: deliver,
      }),
    ).rejects.toThrow(/Role verification mismatch/);

    expect(admin.linkGeneratedCount).toBe(0);
    expect(deliver).not.toHaveBeenCalled();
  });

  it("rejects duplicate emails in single-role model", () => {
    expect(() =>
      validateProvisioningTargets([
        { email: "shlokthakur117@gmail.com", role: "candidate" },
        { email: "shlokthakur117@gmail.com", role: "employer" },
      ]),
    ).toThrow(/Duplicate email address/);
  });

  it("rejects conflicting existing role and never overwrites it", async () => {
    const admin = createInMemoryAdmin([
      {
        id: "11111111-1111-4111-8111-111111111111",
        email: "shlokthakur117+employer@gmail.com",
        app_metadata: { role: "candidate" },
        user_metadata: { role: "employer" },
      },
    ]);

    await expect(provisionProductionIdentities({ admin, targets: TARGETS })).rejects.toThrow(
      /Conflicting existing role/,
    );
    expect(admin.users[0].app_metadata?.role).toBe("candidate");
    expect(admin.linkGeneratedCount).toBe(0);
  });

  it("is idempotent for existing identities with matching app_metadata.role (no duplicate invites)", async () => {
    const admin = createInMemoryAdmin([
      {
        id: "11111111-1111-4111-8111-111111111111",
        email: "shlokthakur117+candidate@gmail.com",
        app_metadata: { role: "candidate" },
      },
    ]);

    const results = await provisionProductionIdentities({ admin, targets: TARGETS });
    expect(results[0].action).toBe("already_provisioned");
    expect(results[0].linkDelivered).toBe(false);
    expect(results[1].action).toBe("provisioned_and_link_generated");
    expect(results[2].action).toBe("provisioned_and_link_generated");
    expect(admin.linkGeneratedCount).toBe(2);
  });

  it("fails closed when generateLink fails while preserving the unconfirmed user's verified role", async () => {
    const admin = createInMemoryAdmin([], { failGenerateLink: true });
    await expect(
      provisionProductionIdentities({
        admin,
        targets: [{ email: "shlokthakur117+candidate@gmail.com", role: "candidate" }],
      }),
    ).rejects.toThrow(/retained unconfirmed with verified role 'candidate'/);
    expect(admin.users[0].app_metadata?.role).toBe("candidate");
  });

  it("fails closed on Admin API listUsers / createUser errors", async () => {
    await expect(
      provisionProductionIdentities({ admin: createInMemoryAdmin([], { failListUsers: true }), targets: TARGETS }),
    ).rejects.toThrow(/Failed to inspect existing Auth users/);

    await expect(
      provisionProductionIdentities({ admin: createInMemoryAdmin([], { failCreateUser: true }), targets: TARGETS }),
    ).rejects.toThrow(/User creation failed/);
  });

  it("fails closed when SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing", () => {
    expect(() => assertServerAdminConfig({})).toThrow(/Missing required SUPABASE_URL/);
    expect(() => assertServerAdminConfig({ SUPABASE_URL: "https://example.supabase.co" })).toThrow(
      /Missing required SUPABASE_URL/,
    );
  });

  it("ignores client-side user_metadata.role when checking existing role", async () => {
    const admin = createInMemoryAdmin([
      {
        id: "11111111-1111-4111-8111-111111111111",
        email: "shlokthakur117+reviewer@gmail.com",
        app_metadata: {},
        user_metadata: { role: "reviewer" },
      },
    ]);

    await expect(
      provisionProductionIdentities({
        admin,
        targets: [{ email: "shlokthakur117+reviewer@gmail.com", role: "reviewer" }],
      }),
    ).rejects.toThrow(/Conflicting existing role/);
  });
});

describe("dryRunProvisioningIdentities (read-only preflight)", () => {
  it("reports would_provision, already_provisioned, and conflict without performing any writes", async () => {
    const admin = createInMemoryAdmin([
      {
        id: "11111111-1111-4111-8111-111111111111",
        email: "shlokthakur117+candidate@gmail.com",
        app_metadata: { role: "candidate" },
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        email: "shlokthakur117+employer@gmail.com",
        app_metadata: { role: "candidate" },
        user_metadata: { role: "employer" },
      },
    ]);

    const result = await dryRunProvisioningIdentities({ admin, targets: TARGETS });
    expect(result.mode).toBe("dry_run");
    expect(result.hasConflicts).toBe(true);
    expect(result.canProceed).toBe(false);
    expect(result.plannedActions).toEqual([
      {
        email: "shlokthakur117+candidate@gmail.com",
        role: "candidate",
        userId: "11111111-1111-4111-8111-111111111111",
        status: "already_provisioned",
        existingRole: "candidate",
      },
      {
        email: "shlokthakur117+employer@gmail.com",
        role: "employer",
        userId: "22222222-2222-4222-8222-222222222222",
        status: "conflict",
        existingRole: "candidate",
      },
      {
        email: "shlokthakur117+reviewer@gmail.com",
        role: "reviewer",
        status: "would_provision",
      },
    ]);

    // Strictly read-only: only listUsers was called.
    expect(admin.callOrder).toEqual(["listUsers"]);
    expect(admin.linkGeneratedCount).toBe(0);
    expect(admin.users).toHaveLength(2);
  });

  it("reports canProceed=true for clean distinct targets and rejects invalid input", async () => {
    const admin = createInMemoryAdmin();
    const ok = await dryRunProvisioningIdentities({ admin, targets: TARGETS });
    expect(ok.mode).toBe("dry_run");
    expect(ok.hasConflicts).toBe(false);
    expect(ok.canProceed).toBe(true);
    expect(admin.callOrder).toEqual(["listUsers"]);

    await expect(
      dryRunProvisioningIdentities({
        admin,
        targets: [
          { email: "dup@example.com", role: "candidate" },
          { email: "dup@example.com", role: "employer" },
        ],
      }),
    ).rejects.toThrow(/Duplicate email address/);
  });

  it("fails closed when read-only listUsers preflight errors", async () => {
    const admin = createInMemoryAdmin([], { failListUsers: true });
    await expect(dryRunProvisioningIdentities({ admin, targets: TARGETS })).rejects.toThrow(
      /Dry-run preflight failed/,
    );
  });
});
