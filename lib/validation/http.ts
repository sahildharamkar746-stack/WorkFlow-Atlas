import type { EvidenceValidationResult, UploadedEvidenceFile } from "../../types/validation.ts";
import { EvidenceValidationService, type ValidationResultRepository } from "./evidence.ts";

export interface AuthenticatedPrincipal {
  id: string;
  role: string;
}

export interface ValidationAuthenticator {
  principalForBearerToken(token: string): Promise<AuthenticatedPrincipal | null>;
}

export interface OwnedValidationRepository extends ValidationResultRepository {
  saveForUser(userId: string, idempotencyKey: string, result: EvidenceValidationResult, submission: unknown): Promise<EvidenceValidationResult>;
  findForUser(userId: string, bearerToken: string, validationId: string): Promise<EvidenceValidationResult | null>;
}

export function createEvidenceValidationGetHandler(
  authenticator: ValidationAuthenticator,
  repository: OwnedValidationRepository,
): (request: Request, validationId: string) => Promise<Response> {
  return async (request, validationId) => {
    const authorization = request.headers.get("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    if (!match) return Response.json({ error: { code: "unauthorized", message: "A valid bearer token is required." } }, { status: 401 });
    let principal: AuthenticatedPrincipal | null;
    try {
      principal = await authenticator.principalForBearerToken(match[1]);
    } catch {
      return Response.json({ error: { code: "auth_unavailable", message: "Authentication could not be checked." } }, { status: 503 });
    }
    if (!principal) return Response.json({ error: { code: "unauthorized", message: "The bearer token is invalid or expired." } }, { status: 401 });
    if (principal.role !== "candidate") return Response.json({ error: { code: "forbidden_role", message: "Only candidates may read their evidence validations." } }, { status: 403 });
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(validationId)) {
      return Response.json({ error: { code: "invalid_validation_id", message: "Validation id must be a UUID." } }, { status: 400 });
    }
    try {
      const result = await repository.findForUser(principal.id, match[1], validationId);
      if (!result) return Response.json({ error: { code: "not_found", message: "Validation result was not found." } }, { status: 404 });
      return Response.json(result, { status: 200 });
    } catch {
      return Response.json({ error: { code: "persistence_unavailable", message: "Validation result could not be retrieved." } }, { status: 503 });
    }
  };
}

export class DuplicateValidationSubmissionError extends Error {}
export class RequestBodyTooLargeError extends Error {}

const JSON_BODY_LIMIT = 64 * 1024;
const MULTIPART_BODY_LIMIT = 11 * 1024 * 1024;

async function readBoundedBody(request: Request, maximumBytes: number): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        throw new RequestBodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function parseSubmission(request: Request): Promise<{ submission: unknown; uploadedFile?: UploadedEvidenceFile }> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.toLowerCase().startsWith("application/json")) {
    const body = await readBoundedBody(request, JSON_BODY_LIMIT);
    try {
      return { submission: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)) };
    } catch {
      throw new Error("invalid_json");
    }
  }
  if (!contentType.toLowerCase().startsWith("multipart/form-data;")) throw new Error("unsupported_content_type");

  const bytes = await readBoundedBody(request, MULTIPART_BODY_LIMIT);
  let form: FormData;
  try {
    form = await new Request(request.url, { method: "POST", headers: { "content-type": contentType }, body: bytes }).formData();
  } catch {
    throw new Error("invalid_multipart");
  }
  const submissionValues = form.getAll("submission");
  const fileValues = form.getAll("file");
  const allowedKeys = new Set(["submission", "file"]);
  if (submissionValues.length !== 1 || typeof submissionValues[0] !== "string" || fileValues.length > 1 || [...form.keys()].some((key) => !allowedKeys.has(key))) {
    throw new Error("invalid_multipart");
  }

  let submission: unknown;
  try {
    submission = JSON.parse(submissionValues[0]);
  } catch {
    throw new Error("invalid_json");
  }
  let uploadedFile: UploadedEvidenceFile | undefined;
  if (fileValues.length === 1) {
    const entry = fileValues[0] as unknown;
    if (!entry || typeof entry !== "object" || typeof (entry as { arrayBuffer?: unknown }).arrayBuffer !== "function") throw new Error("invalid_multipart");
    const file = entry as File;
    uploadedFile = { fileName: file.name, contentType: file.type, bytes: new Uint8Array(await file.arrayBuffer()) };
  }
  return { submission, uploadedFile };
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

    let principal: AuthenticatedPrincipal | null;
    try {
      principal = await authenticator.principalForBearerToken(match[1]);
    } catch {
      return Response.json({ error: { code: "auth_unavailable", message: "Authentication could not be checked." } }, { status: 503 });
    }
    if (!principal) return Response.json({ error: { code: "unauthorized", message: "The bearer token is invalid or expired." } }, { status: 401 });
    if (principal.role !== "candidate") return Response.json({ error: { code: "forbidden_role", message: "Only candidates may submit evidence." } }, { status: 403 });

    const idempotencyKey = request.headers.get("idempotency-key") ?? "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      return Response.json({ error: { code: "invalid_idempotency_key", message: "A UUID Idempotency-Key header is required." } }, { status: 400 });
    }

    const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
    if (!contentType.startsWith("application/json") && !contentType.startsWith("multipart/form-data;")) {
      return Response.json({ error: { code: "unsupported_content_type", message: "Use application/json or multipart/form-data." } }, { status: 415 });
    }
    const maximumBytes = contentType.startsWith("multipart/form-data;") ? MULTIPART_BODY_LIMIT : JSON_BODY_LIMIT;
    const declaredLength = Number(request.headers.get("content-length") ?? 0);
    if (declaredLength > maximumBytes) return Response.json({ error: { code: "request_too_large", message: "Request body exceeds the allowed limit." } }, { status: 413 });

    let parsed: { submission: unknown; uploadedFile?: UploadedEvidenceFile };
    try {
      parsed = await parseSubmission(request);
    } catch (error) {
      if (error instanceof RequestBodyTooLargeError) return Response.json({ error: { code: "request_too_large", message: "Request body exceeds the allowed limit." } }, { status: 413 });
      const code = error instanceof Error ? error.message : "invalid_body";
      const messages: Record<string, string> = {
        invalid_json: "Request submission must contain valid UTF-8 JSON.",
        invalid_multipart: "Multipart body must contain one JSON submission and at most one file.",
        unsupported_content_type: "Use application/json or multipart/form-data.",
      };
      return Response.json({ error: { code, message: messages[code] ?? "Request body is invalid." } }, { status: code === "unsupported_content_type" ? 415 : 400 });
    }

    if (!parsed.submission || typeof parsed.submission !== "object" || Array.isArray(parsed.submission)) {
      return Response.json({ error: { code: "invalid_body", message: "Submission must be a JSON object." } }, { status: 400 });
    }
    const candidateId = (parsed.submission as Record<string, unknown>).candidateId;
    if (candidateId !== principal.id) {
      return Response.json({ error: { code: "forbidden_candidate", message: "You may submit evidence only for your authenticated candidate account." } }, { status: 403 });
    }

    try {
      const service = new EvidenceValidationService({
        save: (result, submission) => repository.saveForUser(principal.id, idempotencyKey, result, submission),
      });
      const result = await service.validateAndPersist(parsed.submission, parsed.uploadedFile);
      return Response.json(result, { status: result.valid ? 201 : 422 });
    } catch (error) {
      if (error instanceof DuplicateValidationSubmissionError) {
        return Response.json({ error: { code: "duplicate_submission", message: "This Idempotency-Key has already been used." } }, { status: 409 });
      }
      return Response.json({ error: { code: "persistence_failed", message: "Validation could not be saved." } }, { status: 503 });
    }
  };
}
