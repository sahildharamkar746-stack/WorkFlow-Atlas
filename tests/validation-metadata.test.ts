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
});
