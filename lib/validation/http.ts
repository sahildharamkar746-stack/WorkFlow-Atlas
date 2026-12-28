import type { EvidenceValidationResult } from "../../types/validation.ts";
import { EvidenceValidationService, type ValidationResultRepository } from "./evidence.ts";

export interface ValidationAuthenticator {
  userIdForBearerToken(token: string): Promise<string | null>;
}

export interface OwnedValidationRepository extends ValidationResultRepository {
  saveForUser(userId: string, idempotencyKey: string, result: EvidenceValidationResult, submission: unknown): Promise<EvidenceValidationResult>;
}

export function createEvidenceValidationPostHandler(
  authenticator: ValidationAuthenticator,
  repository: OwnedValidationRepository,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return Response.json({ error: { code: "method_not_allowed", message: "Use POST." } }, { status: 405 });
    const authorization = request.headers.get("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    if (!match) return Response.json({ error: { code: "unauthorized", message: "A valid bearer token is required." } }, { status: 401 });

    let userId: string | null;
    try {
      userId = await authenticator.userIdForBearerToken(match[1]);
    } catch {
      return Response.json({ error: { code: "auth_unavailable", message: "Authentication could not be checked." } }, { status: 503 });
    }
    if (!userId) return Response.json({ error: { code: "unauthorized", message: "The bearer token is invalid or expired." } }, { status: 401 });

    const idempotencyKey = request.headers.get("idempotency-key") ?? "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      return Response.json({ error: { code: "invalid_idempotency_key", message: "A UUID Idempotency-Key header is required." } }, { status: 400 });
    }
    const declaredLength = Number(request.headers.get("content-length") ?? 0);
    if (declaredLength > 64 * 1024) {
      return Response.json({ error: { code: "request_too_large", message: "Request body must not exceed 64 KiB." } }, { status: 413 });
    }

    let submission: unknown;
    try {
      const rawBody = await request.text();
      if (new TextEncoder().encode(rawBody).byteLength > 64 * 1024) {
        return Response.json({ error: { code: "request_too_large", message: "Request body must not exceed 64 KiB." } }, { status: 413 });
      }
      submission = JSON.parse(rawBody);
    } catch {
      return Response.json({ error: { code: "invalid_json", message: "Request body must be valid JSON." } }, { status: 400 });
    }

    if (!submission || typeof submission !== "object" || Array.isArray(submission)) {
      return Response.json({ error: { code: "invalid_body", message: "Request body must be a JSON object." } }, { status: 400 });
    }
    const candidateId = (submission as Record<string, unknown>).candidateId;
    if (candidateId !== userId) {
      return Response.json({ error: { code: "forbidden", message: "You may submit evidence only for your authenticated candidate account." } }, { status: 403 });
    }

    try {
      const service = new EvidenceValidationService({
        save: (result, body) => repository.saveForUser(userId, idempotencyKey, result, body),
      });
      const result = await service.validateAndPersist(submission);
      return Response.json(result, { status: result.valid ? 201 : 422 });
    } catch (error) {
      if (error instanceof DuplicateValidationSubmissionError) {
        return Response.json({ error: { code: "duplicate_submission", message: "This Idempotency-Key has already been used." } }, { status: 409 });
      }
      return Response.json({ error: { code: "persistence_failed", message: "Validation could not be saved." } }, { status: 503 });
    }
  };
}

export class DuplicateValidationSubmissionError extends Error {}
