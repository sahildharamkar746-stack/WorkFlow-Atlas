import { describe, expect, it } from "vitest";
import { SupabaseBearerAuthenticator, createEnvAuthenticator } from "@/lib/auth/authenticator";

const VALID_USER_ID = "11111111-1111-4111-8111-111111111111";

function makeRequest(authHeader?: string): Request {
  const headers = new Headers();
  if (authHeader !== undefined) {
    headers.set("authorization", authHeader);
  }
  return new Request("https://example.test/api/evidence", { headers });
}

function makeMockAuth(status: number, body: unknown): SupabaseBearerAuthenticator {
  return new SupabaseBearerAuthenticator("https://example.supabase.co", "anon-key", async () => {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  });
}

describe("SupabaseBearerAuthenticator (AD-04 fail-closed role claims)", () => {
  it("returns 401 UNAUTHORIZED when Bearer token is missing or malformed", async () => {
    const auth = makeMockAuth(200, {});
    const res1 = await auth.authenticate(makeRequest());
    expect(res1).toEqual({
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: expect.any(String),
    });

    const res2 = await auth.authenticate(makeRequest("Basic abc"));
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.status).toBe(401);
  });

  it("returns 401 UNAUTHORIZED when user.id is not a valid UUID", async () => {
    const auth = makeMockAuth(200, {
      id: "not-a-uuid",
      app_metadata: { role: "candidate" },
    });
    const res = await auth.authenticate(makeRequest("Bearer token-1"));
    expect(res).toEqual({
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: expect.any(String),
    });
  });

  it.each([
    ["missing app_metadata", {}],
    ["missing role", { app_metadata: {} }],
    ["null role", { app_metadata: { role: null } }],
    ["unknown role 'admin'", { app_metadata: { role: "admin" } }],
    ["spoofed 'service' role", { app_metadata: { role: "service" } }],
    ["retired app_metadata.roles[] array", { app_metadata: { roles: ["candidate"] } }],
    ["untrusted user_metadata.role only", { app_metadata: {}, user_metadata: { role: "candidate" } }],
  ])("returns 403 FORBIDDEN on %s", async (_label, payload) => {
    const auth = makeMockAuth(200, { id: VALID_USER_ID, ...payload });
    const res = await auth.authenticate(makeRequest("Bearer token-1"));
    expect(res).toEqual({
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: expect.any(String),
    });
  });

  it.each(["candidate", "employer", "reviewer"] as const)(
    "accepts valid server-controlled app_metadata.role '%s'",
    async (role) => {
      const auth = makeMockAuth(200, {
        id: VALID_USER_ID,
        app_metadata: { role, principal_id: "org-1" },
      });
      const res = await auth.authenticate(makeRequest("Bearer token-1"));
      expect(res).toEqual({
        ok: true,
        actor: {
          userId: VALID_USER_ID,
          role,
          principalId: "org-1",
        },
      });
    },
  );

  it("returns 503 AUTH_UNAVAILABLE when unconfigured or upstream fails", async () => {
    const unconfigured = createEnvAuthenticator({});
    const res1 = await unconfigured.authenticate(makeRequest("Bearer token-1"));
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.status).toBe(503);
      expect(res1.code).toBe("AUTH_UNAVAILABLE");
    }

    const upstream500 = makeMockAuth(500, { error: "boom" });
    const res2 = await upstream500.authenticate(makeRequest("Bearer token-1"));
    expect(res2.ok).toBe(false);
    if (!res2.ok) {
      expect(res2.status).toBe(503);
      expect(res2.code).toBe("AUTH_UNAVAILABLE");
    }
  });
});
