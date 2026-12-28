import { beforeEach, describe, expect, it, vi } from "vitest";
import { evidenceRepository } from "@/lib/evidence/repository";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseClient: () => ({ from: mocks.from }),
}));

beforeEach(() => mocks.from.mockReset());

describe("Supabase evidence listing", () => {
  it("returns an empty page and exact count when the offset exceeds the range", async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: null, count: null, error: { code: "PGRST103" } }),
    };
    mocks.from.mockReturnValueOnce(query).mockReturnValueOnce({
      select: vi.fn().mockResolvedValue({ count: 3, error: null }),
    });
    expect(await evidenceRepository.list({ limit: 10, offset: 20 })).toEqual({ data: [], total: 3 });
    expect(query.range).toHaveBeenCalledWith(20, 29);
  });

  it("propagates other database failures", async () => {
    mocks.from.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: null, count: null, error: { code: "OTHER" } }),
    });
    await expect(evidenceRepository.list({ limit: 10, offset: 20 })).rejects.toThrow("Evidence listing failed");
  });
});
