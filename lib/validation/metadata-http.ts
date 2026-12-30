import { z } from "zod";
import { createEnvAuthenticator } from "@/lib/auth/authenticator";
import { canonicalizeToUtf8Bytes } from "@/lib/crypto/canonicalize";
import { sha256Hex } from "@/lib/crypto/hash";
import { assertServerOnlyExecution } from "@/lib/crypto/server-guard";
import {
  evaluateEvidenceMetadataSubmission,
  METADATA_VALIDATOR_VERSION,
  type UploadedValidationFile,
} from "@/lib/validation/evidence-metadata";
import {
  supabaseValidationRepository,
  ValidationPersistenceError,
  type ValidationRepository,
} from "@/lib/validation/metadata-supabase";
import type { ApiErrorCode, ApiErrorResponse } from "@/types/api-error";
import type { RequestAuthenticator } from "@/types/auth";

const uuidSchema = z.uuid();
const MAX_JSON_BODY_BYTES = 64 * 1024;
const MAX_MULTIPART_BODY_BYTES = 11 * 1024 * 1024;
const MAX_UPLOADED_FILE_BYTES = 10 * 1024 * 1024;

function errorResponse(
  status: number,
  code: ApiErrorCode,
  message: string,
  issues?: { field: string; message: string; code?: string }[],
): Response {
  const payload: ApiErrorResponse = {
    error: {
      code,
      message,
      ...(issues !== undefined ? { issues } : {}),
    },
  };
  return Response.json(payload, { status });
}

function extractBearerToken(request: Request): string | undefined {
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  return match ? match[1] : undefined;
}

function parseMediaTypeToken(contentType: string): { mime: string; isJson: boolean; isMultipart: boolean } {
  const parts = contentType.split(";");
  const mime = (parts[0] ?? "").trim().toLowerCase();
  const isJson = mime === "application/json";
  const isMultipart = mime === "multipart/form-data" && parts.some((p) => p.trim().toLowerCase().startsWith("boundary="));
  return { mime, isJson, isMultipart };
}

export function createMetadataValidationHandlers(deps: {
  authenticator: RequestAuthenticator;
  repository: ValidationRepository;
}) {
  return {
    async validate(request: Request): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);
      if (auth.actor.role !== "candidate") {
        return errorResponse(403, "FORBIDDEN", "Only candidates may validate evidence submissions");
      }

      const idempotencyKey = request.headers.get("idempotency-key")?.trim() ?? "";
      const parsedIdem = uuidSchema.safeParse(idempotencyKey);
      if (!parsedIdem.success) {
        return errorResponse(400, "INVALID_REQUEST", "A valid UUID Idempotency-Key header is required", [
          { field: "headers.idempotency-key", message: "Must be a valid UUID" },
        ]);
      }

      const contentType = request.headers.get("content-type") ?? "";
      const media = parseMediaTypeToken(contentType);
      if (!media.isJson && !media.isMultipart) {
        return errorResponse(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json or multipart/form-data");
      }

      const maxBodyBytes = media.isJson ? MAX_JSON_BODY_BYTES : MAX_MULTIPART_BODY_BYTES;
      const declaredLen = Number(request.headers.get("content-length") ?? 0);
      if (Number.isFinite(declaredLen) && declaredLen > maxBodyBytes) {
        return errorResponse(413, "PAYLOAD_TOO_LARGE", `Request body must not exceed ${maxBodyBytes} bytes`);
      }

      let submission: unknown;
      let uploadedFile: UploadedValidationFile | undefined;

      if (media.isJson) {
        const rawText = await request.text().catch(() => null);
        if (rawText === null) {
          return errorResponse(400, "INVALID_REQUEST", "Unable to read request body");
        }
        if (Buffer.byteLength(rawText, "utf8") > MAX_JSON_BODY_BYTES) {
          return errorResponse(413, "PAYLOAD_TOO_LARGE", `JSON body must not exceed ${MAX_JSON_BODY_BYTES} bytes`);
        }
        try {
          submission = JSON.parse(rawText);
        } catch {
          return errorResponse(400, "INVALID_REQUEST", "Request body must be valid JSON");
        }
      } else {
        let form: FormData;
        try {
          form = await request.formData();
        } catch {
          return errorResponse(400, "INVALID_REQUEST", "Malformed multipart/form-data payload");
        }
        const payloadField = form.get("payload");
        if (typeof payloadField !== "string") {
          return errorResponse(400, "INVALID_REQUEST", "Multipart submission requires a JSON 'payload' field");
        }
        if (Buffer.byteLength(payloadField, "utf8") > MAX_JSON_BODY_BYTES) {
          return errorResponse(413, "PAYLOAD_TOO_LARGE", `Multipart payload field must not exceed ${MAX_JSON_BODY_BYTES} bytes`);
        }
        try {
          submission = JSON.parse(payloadField);
        } catch {
          return errorResponse(400, "INVALID_REQUEST", "Multipart 'payload' field must be valid JSON");
        }
        const fileField = form.get("file");
        if (fileField instanceof File) {
          if (fileField.size > MAX_UPLOADED_FILE_BYTES) {
            return errorResponse(413, "PAYLOAD_TOO_LARGE", `Uploaded file must not exceed ${MAX_UPLOADED_FILE_BYTES} bytes`);
          }
          const bytes = new Uint8Array(await fileField.arrayBuffer());
          if (bytes.byteLength > MAX_UPLOADED_FILE_BYTES) {
            return errorResponse(413, "PAYLOAD_TOO_LARGE", `Uploaded file must not exceed ${MAX_UPLOADED_FILE_BYTES} bytes`);
          }
          uploadedFile = {
            fileName: fileField.name,
            contentType: fileField.type || "application/octet-stream",
            bytes,
          };
        }
      }

      if (submission && typeof submission === "object" && !Array.isArray(submission)) {
        const candId = (submission as Record<string, unknown>).candidateId;
        if (typeof candId === "string" && uuidSchema.safeParse(candId).success && candId !== auth.actor.userId) {
          return errorResponse(403, "FORBIDDEN", "candidateId must match the authenticated candidate");
        }
      }

      const evaluation = evaluateEvidenceMetadataSubmission({
        submission,
        file: uploadedFile,
      });

      const requestDigest = sha256Hex(
        canonicalizeToUtf8Bytes({
          route: "POST /api/v1/evidence/validate",
          validatorVersion: METADATA_VALIDATOR_VERSION,
          schemaVersion:
            submission && typeof submission === "object" && !Array.isArray(submission)
              ? ((submission as Record<string, unknown>).schemaVersion ?? null)
              : null,
          candidateId: auth.actor.userId,
          submission,
          file: uploadedFile
            ? {
                fileName: uploadedFile.fileName,
                contentType: uploadedFile.contentType.split(";")[0]?.trim().toLowerCase() ?? "",
                sizeBytes: uploadedFile.bytes.byteLength,
                sha256: sha256Hex(uploadedFile.bytes),
              }
            : null,
        }),
      );

      try {
        const { result, idempotentReplay } = await deps.repository.createOrReplay({
          candidateId: auth.actor.userId,
          actorId: auth.actor.userId,
          submittedEventId: evaluation.submittedEventId,
          evidenceReference: evaluation.evidenceReference,
          schemaVersion: 1,
          validatorVersion: METADATA_VALIDATOR_VERSION,
          status: evaluation.status,
          issues: evaluation.issues,
          payloadDigest: evaluation.payloadDigest,
          idempotencyKey: parsedIdem.data,
          requestDigest,
        });

        if (idempotentReplay) {
          return Response.json({ data: result, idempotentReplay: true }, { status: 200 });
        }

        if (result.status === "needs_review") {
          return Response.json(
            {
              error: {
                code: "VALIDATION_FAILED",
                message: "Evidence submission requires review due to validation issues",
                issues: result.issues.map((i) => ({ field: i.field, code: i.code, message: i.message })),
              },
              data: result,
            },
            { status: 422 },
          );
        }

        return Response.json({ data: result, idempotentReplay: false }, { status: 201 });
      } catch (err) {
        if (err instanceof ValidationPersistenceError) {
          return errorResponse(err.status, err.code, err.message);
        }
        return errorResponse(500, "INTERNAL_ERROR", "Unable to process validation request");
      }
    },

    async getValidation(request: Request): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);
      if (auth.actor.role !== "candidate") {
        return errorResponse(403, "FORBIDDEN", "Only candidates may retrieve validation results");
      }

      const idParam = new URL(request.url).searchParams.get("id")?.trim() ?? "";
      const parsedId = uuidSchema.safeParse(idParam);
      if (!parsedId.success) {
        return errorResponse(400, "INVALID_REQUEST", "A valid UUID 'id' query parameter is required", [
          { field: "query.id", message: "Must be a valid UUID" },
        ]);
      }

      try {
        const result = await deps.repository.findForUser({
          id: parsedId.data,
          candidateId: auth.actor.userId,
          accessToken: extractBearerToken(request),
        });
        if (!result) {
          return errorResponse(404, "NOT_FOUND", "Validation result not found");
        }
        return Response.json({ data: result });
      } catch (err) {
        if (err instanceof ValidationPersistenceError) {
          return errorResponse(err.status, err.code, err.message);
        }
        return errorResponse(500, "INTERNAL_ERROR", "Unable to retrieve validation result");
      }
    },
  };
}

export function createRuntimeMetadataValidationHandlers(
  env: Record<string, string | undefined> = process.env,
) {
  assertServerOnlyExecution("createRuntimeMetadataValidationHandlers");

  const url = env.SUPABASE_URL?.trim();
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) {
    const unavailable = async () =>
      errorResponse(503, "SERVICE_UNAVAILABLE", "Server database configuration is missing");
    return { validate: unavailable, getValidation: unavailable };
  }

  return createMetadataValidationHandlers({
    authenticator: createEnvAuthenticator(env),
    repository: supabaseValidationRepository,
  });
}
