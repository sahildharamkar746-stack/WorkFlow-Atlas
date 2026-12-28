import { describe, expect, it, vi } from "vitest";
import { createEvidenceHandlers } from "@/lib/evidence/handlers";
import { toEvidenceEvent, type EvidenceRepository } from "@/lib/evidence/repository";
import type { EvidenceEvent } from "@/types/evidence";
import type { CreateEvidenceRequest } from "@/types/evidence-api";

const input: CreateEvidenceRequest = {
  persona: "genuine",
  eventType: "task_completed",
  title: "Completed task",
  description: "Finished the weekly report",
  timestamp: "2026-12-27T10:00:00.000Z",
  durationMinutes: 30,
  source: "synthetic",
  evidenceReference: "report-1",
};
const event: EvidenceEvent = { id: "550e8400-e29b-41d4-a716-446655440000", ...input };

function repository(): EvidenceRepository {
  return {
    create: vi.fn(async (value) => ({ id: event.id, ...value })),
    list: vi.fn(async () => ({ data: [event], total: 1 })),
    get: vi.fn(async (id) => id === event.id ? event : null),
  };
}

function post(body: unknown) {
  return new Request("http://localhost/api/evidence", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
}

describe("evidence API", () => {
  it("creates a validated event and trims text", async () => {
    const repo = repository();
    const response = await createEvidenceHandlers(repo).create(post({ ...input, title: "  Completed task  " }));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ data: event });
    expect(repo.create).toHaveBeenCalledWith(input);
  });

  it.each([
    { persona: "unknown" }, { durationMinutes: 0 }, { durationMinutes: 1.5 },
    { timestamp: "yesterday" }, { title: " " }, { id: event.id },
  ])("rejects invalid input %j", async (change) => {
    const repo = repository();
    const response = await createEvidenceHandlers(repo).create(post({ ...input, ...change }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("INVALID_REQUEST");
    expect(repo.create).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON", async () => {
    const response = await createEvidenceHandlers(repository()).create(
      new Request("http://localhost/api/evidence", { method: "POST", body: "{" }),
    );
    expect(response.status).toBe(400);
  });

  it("lists with default and explicit pagination", async () => {
    const repo = repository();
    const handlers = createEvidenceHandlers(repo);
    const response = await handlers.list(new Request("http://localhost/api/evidence?limit=10&offset=2"));
    expect(await response.json()).toEqual({ data: [event], pagination: { limit: 10, offset: 2, total: 1 } });
    expect(repo.list).toHaveBeenCalledWith({ limit: 10, offset: 2 });
    await handlers.list(new Request("http://localhost/api/evidence"));
    expect(repo.list).toHaveBeenCalledWith({ limit: 50, offset: 0 });
  });

  it.each(["limit=0", "limit=101", "offset=-1", "offset=1.5", "limit="])("rejects pagination %s", async (query) => {
    const repo = repository();
    const response = await createEvidenceHandlers(repo).list(new Request(`http://localhost/api/evidence?${query}`));
    expect(response.status).toBe(400);
    expect(repo.list).not.toHaveBeenCalled();
  });

  it("retrieves an event, returns 404 for missing IDs and 400 for invalid IDs", async () => {
    const handlers = createEvidenceHandlers(repository());
    expect(await (await handlers.get(event.id)).json()).toEqual({ data: event });
    expect((await handlers.get("550e8400-e29b-41d4-a716-446655440001")).status).toBe(404);
    expect((await handlers.get("invalid")).status).toBe(400);
  });

  it("returns a generic error when persistence fails", async () => {
    const repo = repository();
    vi.mocked(repo.create).mockRejectedValue(new Error("database details"));
    const response = await createEvidenceHandlers(repo).create(post(input));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: {
      code: "INTERNAL_ERROR", message: "Unable to process evidence request",
    } });
  });
});

it("maps database columns to the existing evidence contract", () => {
  expect(toEvidenceEvent({
    id: event.id, persona: input.persona, event_type: input.eventType,
    title: input.title, description: input.description, timestamp: "2026-12-27T12:00:00+02:00",
    duration_minutes: input.durationMinutes, source: input.source, evidence_reference: input.evidenceReference,
  })).toEqual(event);
});
