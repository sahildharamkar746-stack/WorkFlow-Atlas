import type { EvidenceValidationResult } from "../../types/validation.ts";
import { EvidenceValidationService, type ValidationResultRepository } from "./evidence.ts";

export interface ValidationAuthenticator {
  userIdForBearerToken(token: string): Promise<string | null>;
}

export interface OwnedValidationRepository extends ValidationResultRepository {
  saveForUser(userId: string, result: EvidenceValidationResult, submission: unknown): Promise<EvidenceValidationResult>;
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

    let submission: unknown;
    try {
      submission = await request.json();
    } catch {
      return Response.json({ error: { code: "invalid_json", message: "Request body must be valid JSON." } }, { status: 400 });
    }

    try {
      const service = new EvidenceValidationService({
        save: (result, body) => repository.saveForUser(userId, result, body),
      });
      const result = await service.validateAndPersist(submission);
      return Response.json(result, { status: result.valid ? 201 : 422 });
    } catch {
      return Response.json({ error: { code: "persistence_failed", message: "Validation could not be saved." } }, { status: 503 });
    }
  };
}
