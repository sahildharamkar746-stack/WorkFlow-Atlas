import { describe, expect, it } from "vitest";
import { canonicalizeToUtf8Bytes } from "@/lib/crypto/canonicalize";
import { computeEvidenceDigest } from "@/lib/crypto/hash";
import { normalizeEvidenceEventV1 } from "@/lib/crypto/verify";
import { evaluateEvidenceMetadataSubmission, METADATA_VALIDATOR_VERSION } from "@/lib/validation/evidence-metadata";
import { createMetadataValidationHandlers } from "@/lib/validation/metadata-http";
import { ValidationPersistenceError, type CreateOrReplayValidationInput, type ValidationRepository } from "@/lib/validation/metadata-supabase";
import type { RequestAuthenticator } from "@/types/auth";
import type { EvidenceMetadataValidationResult } from "@/types/validation";

const CANDIDATE_A = "11111111-1111-4111-8111-111111111111";
const CANDIDATE_B = "22222222-2222-4222-8222-222222222222";
const EMPLOYER_1 = "33333333-3333-4333-8333-333333333333";
const EVENT_ID = "550e8400-e29b-41d4-a716-446655440001";
const IDEM_1 = "770e8400-e29b-41d4-a716-446655440001";
const IDEM_2 = "770e8400-e29b-41d4-a716-446655440002";

function validSubmission(candidateId = CANDIDATE_A) {
  return {
    schemaVersion: 1,
    candidateId,
    event: {
      id: EVENT_ID,
      persona: "genuine",
      eventType: "task_completed",
      title: "  Validated task  ",
      description: "Metadata validation test",
      timestamp: "2026-12-28T10:00:00.000Z",
      durationMinutes: 45,
      source: "synthetic",
      evidenceReference: "  pr-42  ",
    },
  };
}

function makeAuth(): RequestAuthenticator {
  return {
    async authenticate(request: Request) {
      const auth = request.headers.get("authorization");
      if (auth === "Bearer candA") return { ok: true, actor: { userId: CANDIDATE_A, role: "candidate" } };
      if (auth === "Bearer candB") return { ok: true, actor: { userId: CANDIDATE_B, role: "candidate" } };
      if (auth === "Bearer emp1") return { ok: true, actor: { userId: EMPLOYER_1, role: "employer" } };
      return { ok: false, status: 401, code: "UNAUTHORIZED", message: "Unauthorized" };
    },
  };
}

function makeInMemoryValidationRepo(): ValidationRepository {
  const byId = new Map<string, EvidenceMetadataValidationResult>();
  const byIdem = new Map<string, EvidenceMetadataValidationResult>();
  let seq = 1;

  return {
    async createOrReplay(input: CreateOrReplayValidationInput) {
      const key = `${input.candidateId}:${input.idempotencyKey}`;
      const existing = byIdem.get(key);
      if (existing) {
        if (existing.requestDigest !== input.requestDigest) {
          throw new ValidationPersistenceError(409, "CONFLICT", "Idempotency conflict");
        }
        return { result: existing, idempotentReplay: true };
      }

      const id = `880e8400-e29b-41d4-a716-44665544000${seq++}`;
      const created: EvidenceMetadataValidationResult = {
        id,
        candidateId: input.candidateId,
        actorId: input.actorId,
        sourceOperation: "validate",
        ...(input.submittedEventId ? { submittedEventId: input.submittedEventId } : {}),
        ...(input.resolvedEvidenceId ? { resolvedEvidenceId: input.resolvedEvidenceId } : {}),
        ...(input.evidenceReference ? { evidenceReference: input.evidenceReference } : {}),
        schemaVersion: input.schemaVersion,
        validatorVersion: input.validatorVersion,
        status: input.status,
        valid: input.status === "validated",
        issues: input.issues,
        payloadDigest: input.payloadDigest,
        requestDigest: input.requestDigest,
        idempotencyKey: input.idempotencyKey,
        createdAt: "2026-12-28T10:00:00.000Z",
      };
      byId.set(id, created);
      byIdem.set(key, created);
      return { result: created, idempotentReplay: false };
    },
    async findForUser({ id, candidateId }) {
      const found = byId.get(id);
      if (!found || found.candidateId !== candidateId) return null;
      return found;
    },
  };
}

describe("Metadata validation core & HTTP handlers (AD-01 / AD-02 / AD-03 / AD-07)", () => {
  it("computes payload_digest byte-for-byte identical to Layer 1 computeEvidenceDigest", () => {
    const sub = validSubmission();
    const res = evaluateEvidenceMetadataSubmission({ submission: sub });
    expect(res.valid).toBe(true);
    expect(res.status).toBe("validated");
    expect(res.submittedEventId).toBe(EVENT_ID);
    expect(res.evidenceReference).toBe("pr-42");

    const normalized = normalizeEvidenceEventV1({
      ...sub.event,
      title: sub.event.title.trim(),
      evidenceReference: sub.event.evidenceReference.trim(),
      persona: "genuine",
      eventType: "task_completed",
      source: "synthetic",
    });
    const expected = computeEvidenceDigest(
      canonicalizeToUtf8Bytes({ evidenceSchemaVersion: 1, events: [normalized] }),
    );
    expect(res.payloadDigest).toBe(expected);
  });

  it("rejects boundary violations (missing candidateId, blank event.id, duration 0, unknown keys) and never emits 'unknown'", () => {
    const sub = validSubmission();
    const invalidCandidate = { schemaVersion: 1, event: sub.event };
    const candRes = evaluateEvidenceMetadataSubmission({ submission: invalidCandidate });
    expect(candRes.valid).toBe(false);
    expect(candRes.issues.some((i) => i.field === "candidateId" && i.code === "invalid_candidate_id")).toBe(true);

    const blankId = { ...sub, event: { ...sub.event, id: "   ", durationMinutes: 0, extraKey: 1 } };
    const res = evaluateEvidenceMetadataSubmission({ submission: blankId });
    expect(res.valid).toBe(false);
    expect(res.status).toBe("needs_review");
    expect(res.submittedEventId).toBeUndefined();
    expect(res.payloadDigest).toBeNull();
    expect(res.issues.some((i) => i.code === "invalid_event_id")).toBe(true);
    expect(res.issues.some((i) => i.code === "unknown_field")).toBe(true);
  });

  it("emits a single malformed_file issue for empty text/plain uploads", () => {
    const res = evaluateEvidenceMetadataSubmission({
      submission: validSubmission(),
      file: { fileName: "empty.txt", contentType: "text/plain", bytes: new Uint8Array(0) },
    });
    expect(res.valid).toBe(false);
    expect(res.issues.filter((i) => i.code === "malformed_file")).toHaveLength(1);
  });

  it("enforces strict media type, 201->200 replay, 422->200 replay, 409 conflict, and non-enumerating GET 404", async () => {
    const handlers = createMetadataValidationHandlers({
      authenticator: makeAuth(),
      repository: makeInMemoryValidationRepo(),
    });

    // Strict media type check: application/jsonfoo -> 415
    const badMime = await handlers.validate(
      new Request("http://localhost/api/v1/evidence/validate", {
        method: "POST",
        headers: {
          authorization: "Bearer candA",
          "idempotency-key": IDEM_1,
          "content-type": "application/jsonfoo",
        },
        body: JSON.stringify(validSubmission()),
      }),
    );
    expect(badMime.status).toBe(415);

    // First valid submission -> 201
    const first = await handlers.validate(
      new Request("http://localhost/api/v1/evidence/validate", {
        method: "POST",
        headers: {
          authorization: "Bearer candA",
          "idempotency-key": IDEM_1,
          "content-type": "application/json; charset=utf-8",
        },
        body: JSON.stringify(validSubmission()),
      }),
    );
    expect(first.status).toBe(201);
    const firstBody = await first.json();
    expect(firstBody.idempotentReplay).toBe(false);
    expect(firstBody.data.validatorVersion).toBe(METADATA_VALIDATOR_VERSION);

    // Replay -> 200
    const replay = await handlers.validate(
      new Request("http://localhost/api/v1/evidence/validate", {
        method: "POST",
        headers: {
          authorization: "Bearer candA",
          "idempotency-key": IDEM_1,
          "content-type": "application/json",
        },
        body: JSON.stringify(validSubmission()),
      }),
    );
    expect(replay.status).toBe(200);
    expect((await replay.json()).idempotentReplay).toBe(true);

    // Conflict -> 409
    const modified = validSubmission();
    modified.event.title = "Tampered title";
    const conflict = await handlers.validate(
      new Request("http://localhost/api/v1/evidence/validate", {
        method: "POST",
        headers: {
          authorization: "Bearer candA",
          "idempotency-key": IDEM_1,
          "content-type": "application/json",
        },
        body: JSON.stringify(modified),
      }),
    );
    expect(conflict.status).toBe(409);

    // First needs_review -> 422, replay -> 200
    const invalidSub = validSubmission();
    invalidSub.event.durationMinutes = 0;
    const needsReview = await handlers.validate(
      new Request("http://localhost/api/v1/evidence/validate", {
        method: "POST",
        headers: {
          authorization: "Bearer candA",
          "idempotency-key": IDEM_2,
          "content-type": "application/json",
        },
        body: JSON.stringify(invalidSub),
      }),
    );
    expect(needsReview.status).toBe(422);
    const needsReviewBody = await needsReview.json();
    expect(needsReviewBody.error.code).toBe("VALIDATION_FAILED");
    expect(needsReviewBody.data.status).toBe("needs_review");

    const needsReviewReplay = await handlers.validate(
      new Request("http://localhost/api/v1/evidence/validate", {
        method: "POST",
        headers: {
          authorization: "Bearer candA",
          "idempotency-key": IDEM_2,
          "content-type": "application/json",
        },
        body: JSON.stringify(invalidSub),
      }),
    );
    expect(needsReviewReplay.status).toBe(200);
    expect((await needsReviewReplay.json()).idempotentReplay).toBe(true);

    // GET parity for CandA (200), CandB (404), Employer (403)
    const getOwn = await handlers.getValidation(
      new Request(`http://localhost/api/v1/evidence/validation?id=${firstBody.data.id}`, {
        headers: { authorization: "Bearer candA" },
      }),
    );
    expect(getOwn.status).toBe(200);
    expect((await getOwn.json()).data).toEqual(firstBody.data);

    const getForeign = await handlers.getValidation(
      new Request(`http://localhost/api/v1/evidence/validation?id=${firstBody.data.id}`, {
        headers: { authorization: "Bearer candB" },
      }),
    );
    expect(getForeign.status).toBe(404);

    const getEmployer = await handlers.getValidation(
      new Request(`http://localhost/api/v1/evidence/validation?id=${firstBody.data.id}`, {
        headers: { authorization: "Bearer emp1" },
      }),
    );
    expect(getEmployer.status).toBe(403);
  });

  it("enforces file magic-byte signatures, extension/MIME checks, and deterministic multi-issue accumulation", () => {
    // 1. PNG signature mismatch + extension mismatch
    const badPng = evaluateEvidenceMetadataSubmission({
      submission: validSubmission(),
      file: {
        fileName: "evidence.txt",
        contentType: "image/png",
        bytes: new TextEncoder().encode("not-a-png"),
      },
    });
    expect(badPng.status).toBe("needs_review");
    expect(badPng.issues.map((i) => i.code)).toEqual([
      "invalid_file_signature",
      "file_extension_mismatch",
    ]);

    // 2. Unsupported MIME type
    const badMime = evaluateEvidenceMetadataSubmission({
      submission: validSubmission(),
      file: {
        fileName: "payload.exe",
        contentType: "application/x-msdownload",
        bytes: new Uint8Array([0x4d, 0x5a]),
      },
    });
    expect(badMime.status).toBe("needs_review");
    expect(badMime.issues.map((i) => i.code)).toEqual(["file_mime_mismatch"]);

    // 3. Deterministic accumulation of multiple submission issues
    const multi = evaluateEvidenceMetadataSubmission({
      submission: {
        schemaVersion: 2,
        candidateId: "not-a-uuid",
        event: {
          ...validSubmission().event,
          timestamp: "not-a-timestamp",
          durationMinutes: -5,
        },
      },
    });
    expect(multi.status).toBe("needs_review");
    expect(multi.issues.map((i) => `${i.field}:${i.code}`)).toEqual([
      "schemaVersion:invalid_schema_version",
      "candidateId:invalid_candidate_id",
      "event.timestamp:invalid_timestamp",
      "event.timestamp:invalid_timestamp",
      "event.durationMinutes:invalid_field",
    ]);
  });

  it("enforces 10 MiB file boundary, HTTP 413 payload limits, HTTP 415 media types, and malformed multipart errors", async () => {
    const repo = makeInMemoryValidationRepo();
    const handlers = createMetadataValidationHandlers({
      authenticator: makeAuth(),
      repository: repo,
    });

    // 1. JSON body > 64 KiB -> 413
    const oversizedJson = JSON.stringify({
      ...validSubmission(),
      event: {
        ...validSubmission().event,
        description: "x".repeat(70 * 1024),
      },
    });
    const res413Json = await handlers.validate(
      new Request("http://localhost/api/v1/evidence/validate", {
        method: "POST",
        headers: {
          authorization: "Bearer candA",
          "idempotency-key": IDEM_1,
          "content-type": "application/json",
        },
        body: oversizedJson,
      }),
    );
    expect(res413Json.status).toBe(413);

    // 2. Multipart without boundary -> 415
    const res415NoBoundary = await handlers.validate(
      new Request("http://localhost/api/v1/evidence/validate", {
        method: "POST",
        headers: {
          authorization: "Bearer candA",
          "idempotency-key": IDEM_1,
          "content-type": "multipart/form-data",
        },
        body: "plain",
      }),
    );
    expect(res415NoBoundary.status).toBe(415);

    // 3. Malformed multipart with boundary -> 400
    const res400Malformed = await handlers.validate(
      new Request("http://localhost/api/v1/evidence/validate", {
        method: "POST",
        headers: {
          authorization: "Bearer candA",
          "idempotency-key": IDEM_1,
          "content-type": "multipart/form-data; boundary=----badboundary",
        },
        body: "not-valid-multipart-content",
      }),
    );
    expect(res400Malformed.status).toBe(400);

    // 4. Exactly 10 MiB text/plain file -> accepted (201)
    const exact10MiB = new Uint8Array(10 * 1024 * 1024);
    exact10MiB.fill(0x61); // 'a'
    const formOk = new FormData();
    formOk.set("payload", JSON.stringify(validSubmission()));
    formOk.set("file", new File([exact10MiB], "exact-10mib.txt", { type: "text/plain" }));
    const resExact10MiB = await handlers.validate(
      new Request("http://localhost/api/v1/evidence/validate", {
        method: "POST",
        headers: {
          authorization: "Bearer candA",
          "idempotency-key": "11111111-1111-4111-8111-111111111191",
        },
        body: formOk,
      }),
    );
    expect(resExact10MiB.status).toBe(201);

    // 5. > 10 MiB file -> 413 PAYLOAD_TOO_LARGE
    const over10MiB = new Uint8Array(10 * 1024 * 1024 + 1);
    over10MiB.fill(0x61);
    const formOver = new FormData();
    formOver.set("payload", JSON.stringify(validSubmission()));
    formOver.set("file", new File([over10MiB], "over-10mib.txt", { type: "text/plain" }));
    const resOver10MiB = await handlers.validate(
      new Request("http://localhost/api/v1/evidence/validate", {
        method: "POST",
        headers: {
          authorization: "Bearer candA",
          "idempotency-key": "11111111-1111-4111-8111-111111111192",
        },
        body: formOver,
      }),
    );
    expect(resOver10MiB.status).toBe(413);
  });
});
