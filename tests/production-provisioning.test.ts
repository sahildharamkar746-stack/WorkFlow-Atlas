import { describe, expect, it } from "vitest";
import {
  assertServerAdminConfig,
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
  options?: { corruptVerifyRole?: boolean },
): AuthAdminClientPort & { users: ProvisionedUserRecord[]; invitedCount: number } {
  const users: ProvisionedUserRecord[] = structuredClone(initial);
  let invitedCount = 0;

  return {
    users,
    get invitedCount() {
      return invitedCount;
    },
    async listUsers() {
      return { data: { users: structuredClone(users) }, error: null };
    },
    async inviteUserByEmail(email, opts) {
      if (opts?.data && "role" in opts.data) {
        return { data: { user: null }, error: { message: "must not set role in user_metadata" } };
      }
      invitedCount += 1;
      const user: ProvisionedUserRecord = {
        id: `00000000-0000-4000-8000-00000000000${invitedCount}`,
        email,
        app_metadata: {},
        user_metadata: {},
      };
      users.push(user);
      return { data: { user: structuredClone(user) }, error: null };
    },
    async updateUserById(userId, attrs) {
      const user = users.find((u) => u.id === userId);
      if (!user) return { data: { user: null }, error: { message: "not found" } };
      user.app_metadata = { ...user.app_metadata, ...attrs.app_metadata };
      return { data: { user: structuredClone(user) }, error: null };
    },
    async getUserById(userId) {
      const user = users.find((u) => u.id === userId);
      if (!user) return { data: { user: null }, error: { message: "not found" } };
      if (options?.corruptVerifyRole) {
        return { data: { user: { ...user, app_metadata: { role: "candidate" } } }, error: null };
      }
      return { data: { user: structuredClone(user) }, error: null };
    },
  };
}

describe("Production Auth Admin provisioning", () => {
  it("invites distinct accounts and assigns trusted app_metadata.role (never user_metadata)", async () => {
    const admin = createInMemoryAdmin();
    const results = await provisionProductionIdentities({
      admin,
      targets: TARGETS,
      redirectTo: "https://workflow-atlas-chi.vercel.app/login",
    });

    expect(results).toHaveLength(3);
    expect(results.every((r) => r.action === "invited")).toBe(true);
    expect(admin.users.map((u) => u.app_metadata?.role)).toEqual(["candidate", "employer", "reviewer"]);
    expect(admin.users.every((u) => u.user_metadata?.role === undefined)).toBe(true);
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
  });

  it("is idempotent when identities already exist with matching app_metadata.role", async () => {
    const admin = createInMemoryAdmin([
      {
        id: "11111111-1111-4111-8111-111111111111",
        email: "shlokthakur117+candidate@gmail.com",
        app_metadata: { role: "candidate" },
      },
    ]);

    const results = await provisionProductionIdentities({ admin, targets: TARGETS });
    expect(results[0].action).toBe("already_provisioned");
    expect(results[1].action).toBe("invited");
    expect(results[2].action).toBe("invited");
    expect(admin.invitedCount).toBe(2);
  });

  it("fails closed when SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing", () => {
    expect(() => assertServerAdminConfig({})).toThrow(/Missing required SUPABASE_URL/);
    expect(() => assertServerAdminConfig({ SUPABASE_URL: "https://example.supabase.co" })).toThrow(
      /Missing required SUPABASE_URL/,
    );
  });

  it("fails closed when post-assignment metadata verification mismatches", async () => {
    const admin = createInMemoryAdmin([], { corruptVerifyRole: true });
    await expect(
      provisionProductionIdentities({
        admin,
        targets: [{ email: "shlokthakur117+reviewer@gmail.com", role: "reviewer" }],
      }),
    ).rejects.toThrow(/Role verification mismatch/);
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
