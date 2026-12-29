import { describe, expect, it, vi } from "vitest";

const serverMocks = vi.hoisted(() => ({
  getSupabaseClient: vi.fn(() => {
    throw new Error("Supabase client must not be invoked while evidence routes are in 503 containment");
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseClient: serverMocks.getSupabaseClient,
}));

import { GET as getEvidenceList, POST as postEvidence } from "@/app/api/evidence/route";
import { GET as getEvidenceById } from "@/app/api/evidence/[id]/route";

describe("evidence API security containment (503 fail-closed)", () => {
  it("returns 503 SERVICE_UNAVAILABLE for GET /api/evidence before any Supabase call", async () => {
    const response = await getEvidenceList(new Request("http://localhost/api/evidence"));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: {
        code: "SERVICE_UNAVAILABLE",
        message: "Evidence API is temporarily disabled pending security containment.",
      },
    });
    expect(serverMocks.getSupabaseClient).not.toHaveBeenCalled();
  });

  it("returns 503 SERVICE_UNAVAILABLE for POST /api/evidence before any Supabase call", async () => {
    const response = await postEvidence(
      new Request("http://localhost/api/evidence", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("SERVICE_UNAVAILABLE");
    expect(serverMocks.getSupabaseClient).not.toHaveBeenCalled();
  });

  it("returns 503 SERVICE_UNAVAILABLE for GET /api/evidence/[id] before any Supabase call", async () => {
    const response = await getEvidenceById(
      new Request("http://localhost/api/evidence/550e8400-e29b-41d4-a716-446655440000"),
      { params: Promise.resolve({ id: "550e8400-e29b-41d4-a716-446655440000" }) },
    );
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("SERVICE_UNAVAILABLE");
    expect(serverMocks.getSupabaseClient).not.toHaveBeenCalled();
  });
});
