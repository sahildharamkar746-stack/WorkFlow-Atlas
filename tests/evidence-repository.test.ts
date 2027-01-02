import { beforeEach, describe, expect, it, vi } from "vitest";
import { evidenceRepository } from "@/lib/evidence/repository";
import type { EvidenceRow } from "@/lib/supabase/server";
import type { CreateEvidenceRequest } from "@/types/evidence-api";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseClient: () => ({ from: mocks.from }),
}));

beforeEach(() => mocks.from.mockReset());

const input: CreateEvidenceRequest = {
  persona: "padded", eventType: "workflow_built", title: "Synthetic workflow",
  description: "A sample workflow", timestamp: "2026-12-27T12:00:00+02:00",
  durationMinutes: 15, source: "synthetic", evidenceReference: "sample-workflow",
};
const row: EvidenceRow = {
  id: "550e8400-e29b-41d4-a716-446655440000", persona: input.persona,
  event_type: input.eventType, title: input.title, description: input.description,
  timestamp: input.timestamp, duration_minutes: input.durationMinutes,
  source: input.source, evidence_reference: input.evidenceReference,
  candidate_id: null, actor_id: null, inserted_at: input.timestamp,
  payload_digest: null, idempotency_key: null, request_digest: null,
  validation_id: null,
};
const event = { ...input, id: row.id, timestamp: "2026-12-27T10:00:00.000Z" };

describe("Supabase evidence persistence", () => {
  it("inserts database columns and maps the returned event", async () => {
    const query = {
      insert: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: row, error: null }),
    };
    mocks.from.mockReturnValue(query);
    expect(await evidenceRepository.create(input)).toEqual(event);
    expect(mocks.from).toHaveBeenCalledWith("evidence_events");
    const insert = {
      persona: input.persona,
      event_type: input.eventType,
      title: input.title,
      description: input.description,
      timestamp: input.timestamp,
      duration_minutes: input.durationMinutes,
      source: input.source,
      evidence_reference: input.evidenceReference,
    };
    expect(query.insert).toHaveBeenCalledWith(insert);
  });

  it("retrieves by ID and distinguishes a missing row from a database failure", async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn()
        .mockResolvedValueOnce({ data: row, error: null })
        .mockResolvedValueOnce({ data: null, error: null })
        .mockResolvedValueOnce({ data: null, error: { code: "OTHER" } }),
    };
    mocks.from.mockReturnValue(query);
    expect(await evidenceRepository.get(row.id)).toEqual(event);
    expect(query.eq).toHaveBeenCalledWith("id", row.id);
    expect(await evidenceRepository.get(row.id)).toBeNull();
    await expect(evidenceRepository.get(row.id)).rejects.toThrow("Evidence retrieval failed");
  });

  it("reports insert failures", async () => {
    mocks.from.mockReturnValue({
      insert: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: null, error: { code: "OTHER" } }),
    });
    await expect(evidenceRepository.create(input)).rejects.toThrow("Evidence creation failed");
  });
});

describe("Supabase evidence listing", () => {
  it("orders and maps a page with its exact total", async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: [row], count: 3, error: null }),
    };
    mocks.from.mockReturnValue(query);
    expect(await evidenceRepository.list({ limit: 1, offset: 1 })).toEqual({ data: [event], total: 3 });
    expect(query.select).toHaveBeenCalledWith("*", { count: "exact" });
    expect(query.order).toHaveBeenNthCalledWith(1, "timestamp", { ascending: false });
    expect(query.order).toHaveBeenNthCalledWith(2, "id", { ascending: false });
    expect(query.range).toHaveBeenCalledWith(1, 1);
  });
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
