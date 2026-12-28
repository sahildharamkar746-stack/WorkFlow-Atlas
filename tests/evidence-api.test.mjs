import assert from "node:assert/strict";
import test from "node:test";
import { getEvidence, listEvidence, EvidenceApiClientError } from "../components/api/evidence-client.ts";
import { parseEvidenceApiError, parseEvidenceListResponse, parseEvidenceResponse } from "../components/api/evidence-contracts.ts";
import { fallbackEvidenceFeed, loadingEvidenceFeed, resolvedEvidenceFeed } from "../components/api/evidence-feed-state.ts";

const event = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  persona: "genuine",
  eventType: "task_completed",
  title: "Completed task",
  description: "Finished the weekly report.",
  timestamp: "2026-12-27T10:00:00.000Z",
  durationMinutes: 30,
  source: "synthetic",
  evidenceReference: "report-1",
};

test("parses Member 1's paginated evidence list envelope", () => {
  const parsed = parseEvidenceListResponse({ data: [event], pagination: { limit: 50, offset: 0, total: 1 } });
  assert.equal(parsed?.data[0].id, event.id);
  assert.equal(parsed?.pagination.total, 1);
});

test("rejects a malformed evidence list instead of rendering it", () => {
  assert.equal(parseEvidenceListResponse({ data: [{ ...event, durationMinutes: "30" }], pagination: { limit: 50, offset: 0, total: 1 } }), null);
  assert.equal(parseEvidenceListResponse({ data: [], pagination: { limit: "50", offset: 0, total: 0 } }), null);
});

test("parses a wrapped evidence detail response", () => {
  assert.equal(parseEvidenceResponse({ data: event })?.data.evidenceReference, "report-1");
});

test("reads a backend error envelope", () => {
  assert.deepEqual(parseEvidenceApiError({ error: { code: "NOT_FOUND", message: "Evidence not found" } }), {
    code: "NOT_FOUND",
    message: "Evidence not found",
  });
  assert.equal(parseEvidenceApiError({ error: { code: "NOPE", message: "bad" } }), null);
});

test("requests the documented list path and unwraps its data", async () => {
  const requests = [];
  const fetcher = async (input) => {
    requests.push(String(input));
    return Response.json({ data: [event], pagination: { limit: 10, offset: 20, total: 1 } });
  };

  const result = await listEvidence({ limit: 10, offset: 20 }, fetcher);
  assert.equal(requests[0], "/api/evidence?limit=10&offset=20");
  assert.equal(result.records[0].id, event.id);
  assert.equal(result.pagination.offset, 20);
});

test("requests a single evidence record and surfaces API errors", async () => {
  const fetcher = async (input) => {
    assert.equal(String(input), `/api/evidence/${event.id}`);
    return Response.json({ data: event });
  };
  assert.equal((await getEvidence(event.id, {}, fetcher)).title, event.title);

  const notFound = async () => Response.json({ error: { code: "NOT_FOUND", message: "Evidence not found" } }, { status: 404 });
  await assert.rejects(getEvidence(event.id, {}, notFound), (error) => error instanceof EvidenceApiClientError && error.status === 404 && error.code === "NOT_FOUND");
});

test("models loading, success, and empty feed states", () => {
  assert.deepEqual(loadingEvidenceFeed(), { phase: "loading", records: [], total: 0 });
  assert.deepEqual(resolvedEvidenceFeed([event], 3), { phase: "live", records: [event], total: 3 });
  assert.deepEqual(resolvedEvidenceFeed([], 0), { phase: "empty", records: [], total: 0 });
});

test("models API errors with clearly labeled synthetic fallback records", () => {
  assert.deepEqual(fallbackEvidenceFeed([event], "error", "Could not reach the evidence API."), {
    phase: "error",
    records: [event],
    total: 1,
    message: "Could not reach the evidence API.",
  });
});
