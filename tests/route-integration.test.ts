import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/v1/evidence/validate/route.ts";
import { GET } from "../app/api/v1/evidence/validation/route.ts";
import { createEvidenceValidationGetHandler, createEvidenceValidationPostHandler } from "../lib/validation/http.ts";
import { SupabaseValidationRepository } from "../lib/validation/supabase.ts";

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

const withMockedEnvAndFetch = async (
  envOverrides: Record<string, string | undefined>,
  fetchImpl: typeof globalThis.fetch,
  run: () => Promise<void>,
) => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  globalThis.fetch = fetchImpl;
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in originalEnv)) delete process.env[key];
    Object.assign(process.env, originalEnv);
  }
};

test("authorization gaps vs validation: POST fails closed on missing role, non-Bearer auth, auth outage, and missing/null candidateId", async () => {
  const validIdem = "77777777-7777-4777-8777-777777777777";
  const env = {
    SUPABASE_URL: "https://project.example",
    SUPABASE_ANON_KEY: "anon-test-key",
    SUPABASE_SERVICE_ROLE_KEY: "server-only-test-service-key",
  };

  // Missing env config fails closed with 503 server_misconfigured
  await withMockedEnvAndFetch(
    { SUPABASE_URL: undefined, SUPABASE_ANON_KEY: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined },
    async () => new Response("{}"),
    async () => {
      const postRes = await POST(new Request("http://local/api/v1/evidence/validate", { method: "POST" }));
      assert.equal(postRes.status, 503);
      assert.equal((await postRes.json()).error.code, "server_misconfigured");

      const getRes = await GET(new Request("http://local/api/v1/evidence/validation?id=66666666-6666-4666-8666-666666666666"));
      assert.equal(getRes.status, 503);
      assert.equal((await getRes.json()).error.code, "server_misconfigured");
    },
  );

  // Non-Bearer auth -> 401 unauthorized; Auth outage -> 503 auth_unavailable; missing app_metadata.role -> 403 forbidden_role
  await withMockedEnvAndFetch(env, async () => new Response("down", { status: 502 }), async () => {
    const basicAuth = await POST(new Request("http://local/api/v1/evidence/validate", {
      method: "POST",
      headers: { authorization: "Basic dXNlcjpwYXNz", "idempotency-key": validIdem },
      body: JSON.stringify(submission),
    }));
    assert.equal(basicAuth.status, 401);
    assert.equal((await basicAuth.json()).error.code, "unauthorized");

    const authDown = await POST(new Request("http://local/api/v1/evidence/validate", {
      method: "POST",
      headers: { authorization: "Bearer signed-user-token", "idempotency-key": validIdem },
      body: JSON.stringify(submission),
    }));
    assert.equal(authDown.status, 503);
    assert.equal((await authDown.json()).error.code, "auth_unavailable");
  });

  // Spoofed user_metadata.role without app_metadata.role defaults to "unassigned" -> 403 forbidden_role
  await withMockedEnvAndFetch(
    env,
    async () => Response.json({ id: userId, app_metadata: {}, user_metadata: { role: "candidate" } }),
    async () => {
      const noRole = await POST(new Request("http://local/api/v1/evidence/validate", {
        method: "POST",
        headers: { authorization: "Bearer signed-user-token", "content-type": "application/json", "idempotency-key": validIdem },
        body: JSON.stringify(submission),
      }));
      assert.equal(noRole.status, 403);
      assert.equal((await noRole.json()).error.code, "forbidden_role");
    },
  );

  // Missing, null, empty, or non-string candidateId is intercepted at ownership gate (403 forbidden_candidate) before validateEvidenceSubmission
  await withMockedEnvAndFetch(
    env,
    async () => Response.json(authenticatedUser),
    async () => {
      for (const badCandidate of [undefined, null, "", 123, "33333333-3333-4333-8333-333333333333"]) {
        const body: Record<string, unknown> = { schemaVersion: 1, event: submission.event };
        if (badCandidate !== undefined) body.candidateId = badCandidate;
        const res = await POST(new Request("http://local/api/v1/evidence/validate", {
          method: "POST",
          headers: { authorization: "Bearer signed-user-token", "content-type": "application/json", "idempotency-key": validIdem },
          body: JSON.stringify(body),
        }));
        assert.equal(res.status, 403);
        assert.equal((await res.json()).error.code, "forbidden_candidate");
      }
    },
  );
});

test("submission formats: enforces method, idempotency key, content-type, JSON/multipart envelopes, and streaming byte limits", async () => {
  const validIdem = "88888888-8888-4888-8888-888888888888";
  const handler = createEvidenceValidationPostHandler(
    { async principalForBearerToken() { return { id: userId, role: "candidate" }; } },
    {
      async save() { throw new Error("use saveForUser"); },
      async saveForUser(_u, _k, result) { return { ...result, id: "val-format-1" }; },
    },
  );

  const methodNotAllowed = await handler(new Request("http://local", { method: "GET" }));
  assert.equal(methodNotAllowed.status, 405);
  assert.equal((await methodNotAllowed.json()).error.code, "method_not_allowed");

  for (const badIdem of ["", "not-a-uuid", "00000000-0000-0000-0000-000000000000"]) {
    const badKeyRes = await handler(new Request("http://local", {
      method: "POST",
      headers: { authorization: "Bearer ok", "idempotency-key": badIdem, "content-type": "application/json" },
      body: JSON.stringify(submission),
    }));
    assert.equal(badKeyRes.status, 400);
    assert.equal((await badKeyRes.json()).error.code, "invalid_idempotency_key");
  }

  for (const badType of [undefined, "text/plain", "multipart/form-data"]) {
    const headers: Record<string, string> = { authorization: "Bearer ok", "idempotency-key": validIdem };
    if (badType !== undefined) headers["content-type"] = badType;
    const res = await handler(new Request("http://local", { method: "POST", headers, body: "{}" }));
    assert.equal(res.status, 415);
    assert.equal((await res.json()).error.code, "unsupported_content_type");
  }

  const malformedJson = await handler(new Request("http://local", {
    method: "POST",
    headers: { authorization: "Bearer ok", "idempotency-key": validIdem, "content-type": "application/json; charset=utf-8" },
    body: "{bad json",
  }));
  assert.equal(malformedJson.status, 400);
  assert.equal((await malformedJson.json()).error.code, "invalid_json");

  const invalidUtf8Json = await handler(new Request("http://local", {
    method: "POST",
    headers: { authorization: "Bearer ok", "idempotency-key": validIdem, "content-type": "application/json" },
    body: new Uint8Array([0x7b, 0xff, 0x7d]),
  }));
  assert.equal(invalidUtf8Json.status, 400);
  assert.equal((await invalidUtf8Json.json()).error.code, "invalid_json");

  for (const nonObject of ["[]", "null", "123", "\"str\""]) {
    const res = await handler(new Request("http://local", {
      method: "POST",
      headers: { authorization: "Bearer ok", "idempotency-key": validIdem, "content-type": "application/json" },
      body: nonObject,
    }));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, "invalid_body");
  }

  // Streamed chunk exceeding 64 KiB JSON limit without Content-Length header
  const oversizedStream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(40 * 1024).fill(0x20));
      controller.enqueue(new Uint8Array(30 * 1024).fill(0x20));
      controller.close();
    },
  });
  const streamedTooLarge = await handler(new Request("http://local", {
    method: "POST",
    headers: { authorization: "Bearer ok", "idempotency-key": validIdem, "content-type": "application/json" },
    body: oversizedStream,
    duplex: "half",
  } as RequestInit));
  assert.equal(streamedTooLarge.status, 413);
  assert.equal((await streamedTooLarge.json()).error.code, "request_too_large");

  // Declared Content-Length exceeding 11 MiB multipart limit
  const multipartTooLarge = await handler(new Request("http://local", {
    method: "POST",
    headers: {
      authorization: "Bearer ok",
      "idempotency-key": validIdem,
      "content-type": "multipart/form-data; boundary=----test",
      "content-length": String(11 * 1024 * 1024 + 1),
    },
    body: "--bad",
  }));
  assert.equal(multipartTooLarge.status, 413);
  assert.equal((await multipartTooLarge.json()).error.code, "request_too_large");

  // Multipart validation failures: missing submission, extra fields, duplicate file, submission as File, bad JSON inside submission
  const missingSubmission = new FormData();
  missingSubmission.append("file", new File(["hello"], "notes.txt", { type: "text/plain" }));
  assert.equal((await handler(new Request("http://local", { method: "POST", headers: { authorization: "Bearer ok", "idempotency-key": validIdem }, body: missingSubmission }))).status, 400);

  const extraField = new FormData();
  extraField.append("submission", JSON.stringify(submission));
  extraField.append("unexpected", "value");
  const extraRes = await handler(new Request("http://local", { method: "POST", headers: { authorization: "Bearer ok", "idempotency-key": validIdem }, body: extraField }));
  assert.equal(extraRes.status, 400);
  assert.equal((await extraRes.json()).error.code, "invalid_multipart");

  const twoFiles = new FormData();
  twoFiles.append("submission", JSON.stringify(submission));
  twoFiles.append("file", new File(["a"], "a.txt", { type: "text/plain" }));
  twoFiles.append("file", new File(["b"], "b.txt", { type: "text/plain" }));
  assert.equal((await handler(new Request("http://local", { method: "POST", headers: { authorization: "Bearer ok", "idempotency-key": validIdem }, body: twoFiles }))).status, 400);

  const submissionAsFile = new FormData();
  submissionAsFile.append("submission", new File([JSON.stringify(submission)], "submission.json", { type: "application/json" }));
  assert.equal((await handler(new Request("http://local", { method: "POST", headers: { authorization: "Bearer ok", "idempotency-key": validIdem }, body: submissionAsFile }))).status, 400);

  const multipartBadJson = new FormData();
  multipartBadJson.append("submission", "{not-json");
  const multipartBadJsonRes = await handler(new Request("http://local", { method: "POST", headers: { authorization: "Bearer ok", "idempotency-key": validIdem }, body: multipartBadJson }));
  assert.equal(multipartBadJsonRes.status, 400);
  assert.equal((await multipartBadJsonRes.json()).error.code, "invalid_json");

  // Valid multipart submission without file -> 201
  const validMultipartNoFile = new FormData();
  validMultipartNoFile.append("submission", JSON.stringify(submission));
  const okNoFile = await handler(new Request("http://local", { method: "POST", headers: { authorization: "Bearer ok", "idempotency-key": validIdem }, body: validMultipartNoFile }));
  assert.equal(okNoFile.status, 201);

  // Valid multipart with matching file metadata -> 201
  const pdfBytes = new TextEncoder().encode("%PDF-1.7\nbody\n%%EOF");
  const validMultipartWithMeta = new FormData();
  validMultipartWithMeta.append("submission", JSON.stringify({
    ...submission,
    file: { fileName: "proof.pdf", contentType: "application/pdf", sizeBytes: pdfBytes.byteLength },
  }));
  validMultipartWithMeta.append("file", new File([pdfBytes], "proof.pdf", { type: "application/pdf" }));
  const okWithMeta = await handler(new Request("http://local", { method: "POST", headers: { authorization: "Bearer ok", "idempotency-key": validIdem }, body: validMultipartWithMeta }));
  assert.equal(okWithMeta.status, 201);

  // Multiple validation errors in multipart persist without discarding issues (422)
  const badMultipartWithMeta = new FormData();
  badMultipartWithMeta.append("submission", JSON.stringify({
    schemaVersion: 2,
    candidateId: userId,
    event: { id: "   ", durationMinutes: -2 },
    file: { fileName: "wrong.pdf", contentType: "image/png", sizeBytes: 1 },
  }));
  badMultipartWithMeta.append("file", new File(["bad"], "proof.pdf", { type: "application/pdf" }));
  const res422 = await handler(new Request("http://local", { method: "POST", headers: { authorization: "Bearer ok", "idempotency-key": validIdem }, body: badMultipartWithMeta }));
  assert.equal(res422.status, 422);
  const body422 = await res422.json();
  assert.equal(body422.valid, false);
  assert.ok(body422.issues.some((i: { code: string }) => i.code === "unsupported_schema_version"));
  assert.ok(body422.issues.some((i: { field: string }) => i.field === "event.durationMinutes"));
  assert.ok(body422.issues.some((i: { code: string }) => i.code === "invalid_file_signature"));
  assert.ok(body422.issues.some((i: { code: string }) => i.code === "file_mime_mismatch"));
});

test("GET handler and SupabaseValidationRepository enforce auth, UUID check, ownership scoping, and fail-closed errors", async () => {
  const getHandler = createEvidenceValidationGetHandler(
    {
      async principalForBearerToken(token) {
        if (token === "boom") throw new Error("auth error");
        if (token === "employer") return { id: userId, role: "employer" };
        if (token === "ok") return { id: userId, role: "candidate" };
        return null;
      },
    },
    {
      async save() { throw new Error("unused"); },
      async saveForUser() { throw new Error("unused"); },
      async findForUser(_userId, _token, validationId) {
        if (validationId === "99999999-9999-4999-8999-999999999999") throw new Error("db error");
        return null;
      },
    },
  );

  assert.equal((await getHandler(new Request("http://local"), "66666666-6666-4666-8666-666666666666")).status, 401);
  assert.equal((await getHandler(new Request("http://local", { headers: { authorization: "Bearer bad" } }), "66666666-6666-4666-8666-666666666666")).status, 401);
  assert.equal((await getHandler(new Request("http://local", { headers: { authorization: "Bearer boom" } }), "66666666-6666-4666-8666-666666666666")).status, 503);
  assert.equal((await getHandler(new Request("http://local", { headers: { authorization: "Bearer employer" } }), "66666666-6666-4666-8666-666666666666")).status, 403);
  assert.equal((await getHandler(new Request("http://local", { headers: { authorization: "Bearer ok" } }), "not-a-uuid")).status, 400);
  assert.equal((await getHandler(new Request("http://local", { headers: { authorization: "Bearer ok" } }), "66666666-6666-4666-8666-666666666666")).status, 404);
  assert.equal((await getHandler(new Request("http://local", { headers: { authorization: "Bearer ok" } }), "99999999-9999-4999-8999-999999999999")).status, 503);

  const repo = new SupabaseValidationRepository("https://project.example", "anon-key", "service-key", async () => Response.json([{
    id: "66666666-6666-4666-8666-666666666666",
    actor_id: "other-user",
    event_id: "evt-1",
    evidence_reference: null,
    schema_version: 1,
    validator_version: "evidence-metadata-v2",
    status: "validated",
    failure_reasons: [],
    created_at: "2026-12-28T13:00:00.000Z",
  }]));
  await assert.rejects(() => repo.save({
    eventId: "evt-1", schemaVersion: 1, validatorVersion: "evidence-metadata-v2",
    status: "validated", valid: true, issues: [], createdAt: "2026-12-28T13:00:00.000Z",
  }, submission));
  assert.equal(await repo.findForUser(userId, "token", "66666666-6666-4666-8666-666666666666"), null);

  // Unconfigured service-role key rejects saveForUser; invalid status in DB row throws on findForUser
  const readOnlyRepo = new SupabaseValidationRepository("https://project.example", "anon-key");
  await assert.rejects(() => readOnlyRepo.saveForUser(userId, "22222222-2222-4222-8222-222222222222", {
    eventId: "evt-1", schemaVersion: 1, validatorVersion: "evidence-metadata-v2",
    status: "validated", valid: true, issues: [], createdAt: "2026-12-28T13:00:00.000Z",
  }, submission));

  const badStatusRepo = new SupabaseValidationRepository("https://project.example", "anon-key", "service-key", async () => Response.json([{
    id: "66666666-6666-4666-8666-666666666666",
    actor_id: userId,
    event_id: "evt-1",
    evidence_reference: null,
    schema_version: 1,
    validator_version: "evidence-metadata-v2",
    status: "suspicious",
    failure_reasons: [],
    created_at: "2026-12-28T13:00:00.000Z",
  }]));
  await assert.rejects(() => badStatusRepo.findForUser(userId, "token", "66666666-6666-4666-8666-666666666666"));
});

test("POST persists full structured failure_reasons array on 422 and accepts app_metadata.roles array", async () => {
  const validIdem = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  let persistedBody: Record<string, unknown> | undefined;
  await withMockedEnvAndFetch(
    {
      SUPABASE_URL: "https://project.example",
      SUPABASE_ANON_KEY: "anon-test-key",
      SUPABASE_SERVICE_ROLE_KEY: "server-only-test-service-key",
    },
    async (input, init) => {
      if (String(input).endsWith("/auth/v1/user")) {
        return Response.json({ id: userId, app_metadata: { roles: ["candidate"] } });
      }
      persistedBody = JSON.parse(String(init?.body));
      return Response.json([{ id: "val-422-1", created_at: "2026-12-28T13:00:00.000Z" }]);
    },
    async () => {
      const response = await POST(new Request("http://local/api/v1/evidence/validate", {
        method: "POST",
        headers: {
          authorization: "Bearer signed-user-token",
          "content-type": "application/json",
          "idempotency-key": validIdem,
        },
        body: JSON.stringify({
          schemaVersion: 99,
          candidateId: userId,
          event: { id: "evt-multi", persona: "bad", eventType: "bad", source: "bad", durationMinutes: -1, timestamp: "bad" },
        }),
      }));
      assert.equal(response.status, 422);
      const body = await response.json();
      assert.equal(body.status, "needs_review");
      assert.equal(persistedBody?.status, "needs_review");
      assert.deepEqual(persistedBody?.failure_reasons, body.issues);
      assert.ok((body.issues as unknown[]).length >= 8);
    },
  );
});
