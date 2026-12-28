import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/v1/evidence/validate/route.ts";
import { GET } from "../app/api/v1/evidence/validation/route.ts";

const userId = "11111111-1111-4111-8111-111111111111";
const submission = {
  schemaVersion: 1,
  candidateId: userId,
  event: {
    id: "evt-route", persona: "genuine", eventType: "task_completed", title: "Route integration",
    description: "Route persists a metadata validation result.", timestamp: "2026-12-28T12:00:00.000Z",
    durationMinutes: 10, source: "rings", evidenceReference: "evidence-ref-route",
  },
};
const authenticatedUser = { id: userId, app_metadata: { role: "candidate" }, user_metadata: { role: "admin" } };

test("mounted POST trusts app_metadata role, ignores user_metadata role, and persists through PostgREST", async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  process.env.SUPABASE_URL = "https://project.example";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-only-test-service-key";
  let authCalls = 0;
  let inserted: Record<string, unknown> | undefined;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) {
      authCalls += 1;
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer signed-user-token");
      return Response.json(authenticatedUser);
    }
    assert.match(url, /\/rest\/v1\/evidence_validation_results/);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("apikey"), "server-only-test-service-key");
    assert.equal(headers.get("authorization"), "Bearer server-only-test-service-key");
    inserted = JSON.parse(String(init?.body));
    return Response.json([{ id: "validation-db-1", created_at: "2026-12-28T13:00:00.000Z" }]);
  };

  try {
    const form = new FormData();
    form.append("submission", JSON.stringify(submission));
    form.append("file", new File([new TextEncoder().encode("%PDF-1.7\nbody\n%%EOF")], "proof.pdf", { type: "application/pdf" }));
    const response = await POST(new Request("http://local/api/v1/evidence/validate", {
      method: "POST",
      headers: {
        authorization: "Bearer signed-user-token",
        "idempotency-key": "22222222-2222-4222-8222-222222222222",
      },
      body: form,
    }));
    assert.equal(response.status, 201);
    const body = await response.json();
    assert.equal(body.id, "validation-db-1");
    assert.equal(body.valid, true);
    assert.equal(authCalls, 1);
    assert.equal(inserted?.actor_id, userId);
    assert.equal(inserted?.evidence_reference, "evidence-ref-route");
    assert.equal(inserted?.validator_version, "evidence-metadata-v2");
    assert.equal(inserted?.idempotency_key, "22222222-2222-4222-8222-222222222222");
    assert.equal("submitted_payload" in (inserted ?? {}), false);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
    Object.assign(process.env, originalEnv);
  }
});

test("mounted route rejects an invalid bearer token", async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  process.env.SUPABASE_URL = "https://project.example";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-only-test-service-key";
  globalThis.fetch = async () => new Response("{}", { status: 401 });
  try {
    const response = await POST(new Request("http://local/api/v1/evidence/validate", {
      method: "POST",
      headers: { authorization: "Bearer invalid", "idempotency-key": "22222222-2222-4222-8222-222222222222" },
      body: JSON.stringify(submission),
    }));
    assert.equal(response.status, 401);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
    Object.assign(process.env, originalEnv);
  }
});

test("mounted route persists an invalid submission and returns 422", async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  process.env.SUPABASE_URL = "https://project.example";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-only-test-service-key";
  let insertCount = 0;
  globalThis.fetch = async (input) => {
    if (String(input).endsWith("/auth/v1/user")) return Response.json(authenticatedUser);
    insertCount += 1;
    return Response.json([{ id: "validation-invalid-1", created_at: "2026-12-28T13:00:00.000Z" }]);
  };
  try {
    const response = await POST(new Request("http://local/api/v1/evidence/validate", {
      method: "POST",
      headers: {
        authorization: "Bearer signed-user-token",
        "content-type": "application/json",
        "idempotency-key": "44444444-4444-4444-8444-444444444444",
      },
      body: JSON.stringify({ schemaVersion: 1, candidateId: userId, event: { id: "invalid-event" } }),
    }));
    assert.equal(response.status, 422);
    const body = await response.json();
    assert.equal(body.valid, false);
    assert.ok(body.issues.length > 0);
    assert.equal(insertCount, 1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
    Object.assign(process.env, originalEnv);
  }
});

test("concurrent same-key submissions produce one persisted result and one conflict", async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  process.env.SUPABASE_URL = "https://project.example";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-only-test-service-key";
  let insertCount = 0;
  globalThis.fetch = async (input) => {
    if (String(input).endsWith("/auth/v1/user")) return Response.json(authenticatedUser);
    insertCount += 1;
    const insertNumber = insertCount;
    await Promise.resolve();
    return insertNumber === 1
      ? Response.json([{ id: "validation-concurrent-1", created_at: "2026-12-28T13:00:00.000Z" }])
      : Response.json({ code: "23505" }, { status: 409 });
  };
  try {
    const makeRequest = () => new Request("http://local/api/v1/evidence/validate", {
      method: "POST",
      headers: {
        authorization: "Bearer signed-user-token",
        "content-type": "application/json",
        "idempotency-key": "55555555-5555-4555-8555-555555555555",
      },
      body: JSON.stringify(submission),
    });
    const responses = await Promise.all([POST(makeRequest()), POST(makeRequest())]);
    assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
    assert.equal(insertCount, 2);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
    Object.assign(process.env, originalEnv);
  }
});

test("owner-scoped GET retrieves a persisted validation using the candidate JWT and RLS query", async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  process.env.SUPABASE_URL = "https://project.example";
  process.env.SUPABASE_ANON_KEY = "anon-test-key";
  let postgrestUrl: URL | undefined;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/auth/v1/user")) return Response.json(authenticatedUser);
    postgrestUrl = new URL(url);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("apikey"), "anon-test-key");
    assert.equal(headers.get("authorization"), "Bearer signed-user-token");
    return Response.json([{
      id: "66666666-6666-4666-8666-666666666666",
      actor_id: userId,
      event_id: "evt-route",
      evidence_reference: "evidence-ref-route",
      schema_version: 1,
      validator_version: "evidence-metadata-v2",
      status: "validated",
      failure_reasons: [],
      created_at: "2026-12-28T13:00:00.000Z",
    }]);
  };
  try {
    const id = "66666666-6666-4666-8666-666666666666";
    const response = await GET(new Request(`http://local/api/v1/evidence/validation?id=${id}`, {
      headers: { authorization: "Bearer signed-user-token" },
    }));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.id, id);
    assert.equal(body.actorId, userId);
    assert.equal(body.valid, true);
    assert.equal(postgrestUrl?.searchParams.get("actor_id"), `eq.${userId}`);
    assert.equal(postgrestUrl?.searchParams.get("id"), `eq.${id}`);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
    Object.assign(process.env, originalEnv);
  }
});
