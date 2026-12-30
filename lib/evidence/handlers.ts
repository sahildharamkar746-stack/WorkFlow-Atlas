import { randomUUID } from "node:crypto";
import type { ZodError } from "zod";
import { canonicalizeToUtf8Bytes } from "@/lib/crypto/canonicalize";
import { computeEvidenceDigest, sha256Hex } from "@/lib/crypto/hash";
import { normalizeEvidenceEventV1 } from "@/lib/crypto/verify";
import {
  evidenceIdSchema,
  evidenceListQuerySchema,
  ingestEvidenceSchema,
} from "@/lib/validation/evidence";
import type { ApiErrorCode, ApiErrorResponse } from "@/types/api-error";
import type { RequestAuthenticator } from "@/types/auth";
import { EVIDENCE_PAYLOAD_SCHEMA_VERSION, MAX_PROOF_PAYLOAD_UTF8_BYTES } from "@/types/crypto";
import type { DisclosureAuthorizationPort } from "@/types/disclosure";
import type { EvidenceListResponse, EvidenceResponse } from "@/types/evidence-api";
import { EvidenceIngestError, type SecuredEvidenceRepository } from "./repository";

export const EVIDENCE_INGEST_VALIDATOR_VERSION = "evidence-ingest-v1" as const;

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

function invalid(error: ZodError): Response {
  return errorResponse(
    400,
    "INVALID_REQUEST",
    "Invalid request",
    error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
  );
}

function internalError(): Response {
  return errorResponse(500, "INTERNAL_ERROR", "Unable to process evidence request");
}

function extractBearerToken(request: Request): string | undefined {
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  return match ? match[1] : undefined;
}

/**
 * Returns HTTP 503 for /api/evidence* endpoints during Cycle 002 security containment
 * before any Supabase client initialization, query, or write executes.
 */
export function evidenceContainmentResponse(): Response {
  return Response.json(
    {
      error: {
        code: "SERVICE_UNAVAILABLE",
        message: "Evidence API is temporarily disabled pending security containment.",
      },
    },
    { status: 503 },
  );
}

export interface SecuredEvidenceHandlersDeps {
  authenticator: RequestAuthenticator;
  repository: SecuredEvidenceRepository;
  disclosureAuthorizer: DisclosureAuthorizationPort;
  clock?: () => Date;
}

export function createEvidenceHandlers(deps: SecuredEvidenceHandlersDeps) {
  const clock = deps.clock ?? (() => new Date());

  return {
    async create(request: Request): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);
      if (auth.actor.role !== "candidate") {
        return errorResponse(403, "FORBIDDEN", "Only candidates may submit evidence");
      }

      const idempotencyKey = request.headers.get("idempotency-key")?.trim() ?? "";
      const parsedIdem = evidenceIdSchema.safeParse(idempotencyKey);
      if (!parsedIdem.success) {
        return errorResponse(400, "INVALID_REQUEST", "A valid UUID Idempotency-Key header is required", [
          { field: "headers.idempotency-key", message: "Must be a valid UUID" },
        ]);
      }

      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return errorResponse(400, "INVALID_REQUEST", "Body must be valid JSON");
      }

      const parsed = ingestEvidenceSchema.safeParse(body);
      if (!parsed.success) return invalid(parsed.error);

      const { id: suppliedId, validationId, ...payload } = parsed.data;
      const eventId = suppliedId ?? randomUUID();

      let payloadDigest: string;
      try {
        const normalized = normalizeEvidenceEventV1({ ...payload, id: eventId });
        const payloadBytes = canonicalizeToUtf8Bytes(
          {
            evidenceSchemaVersion: EVIDENCE_PAYLOAD_SCHEMA_VERSION,
            events: [normalized],
          },
          { maxBytes: MAX_PROOF_PAYLOAD_UTF8_BYTES },
        );
        payloadDigest = computeEvidenceDigest(payloadBytes);
      } catch {
        return errorResponse(422, "VALIDATION_FAILED", "Evidence payload failed canonicalization");
      }

      const requestDigest = sha256Hex(
        canonicalizeToUtf8Bytes({
          route: "POST /api/evidence",
          schemaVersion: 1,
          candidateId: auth.actor.userId,
          payload,
          suppliedEventId: suppliedId ?? null,
          preflightValidationId: validationId ?? null,
        }),
      );

      try {
        const result = await deps.repository.ingestValidated({
          candidateId: auth.actor.userId,
          actorId: auth.actor.userId,
          eventId,
          preflightValidationId: validationId,
          input: payload,
          validatorVersion: EVIDENCE_INGEST_VALIDATOR_VERSION,
          payloadDigest,
          idempotencyKey: parsedIdem.data,
          requestDigest,
        });
        return Response.json(
          { data: result.event, idempotentReplay: result.idempotentReplay } satisfies EvidenceResponse,
          { status: result.idempotentReplay ? 200 : 201 },
        );
      } catch (err) {
        if (err instanceof EvidenceIngestError) {
          return errorResponse(err.status, err.code, err.message);
        }
        return internalError();
      }
    },

    async list(request: Request): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

      if (auth.actor.role !== "candidate" && auth.actor.role !== "employer") {
        return errorResponse(403, "FORBIDDEN", "Actor role is not authorized to list evidence");
      }

      const params = new URL(request.url).searchParams;
      const query = evidenceListQuerySchema.safeParse(Object.fromEntries(params));
      if (!query.success) return invalid(query.error);

      const accessToken = extractBearerToken(request);

      try {
        if (auth.actor.role === "candidate") {
          if (query.data.disclosureId !== undefined) {
            return errorResponse(403, "FORBIDDEN", "Candidate listing does not accept disclosureId");
          }
          const { data, total } = await deps.repository.listForCandidate({
            candidateId: auth.actor.userId,
            accessToken,
            limit: query.data.limit,
            offset: query.data.offset,
          });
          return Response.json({
            data,
            pagination: { limit: query.data.limit, offset: query.data.offset, total },
          } satisfies EvidenceListResponse);
        }

        if (!query.data.disclosureId) {
          return errorResponse(403, "FORBIDDEN", "Employer evidence listing requires an authorized disclosureId");
        }

        const decision = await deps.disclosureAuthorizer.authorizeDisclosureRead({
          disclosureId: query.data.disclosureId,
          employerUserId: auth.actor.userId,
          now: clock(),
        });
        if (!decision.authorized || !decision.disclosure) {
          return errorResponse(404, "NOT_FOUND", "Disclosure not found");
        }

        const { data, total } = await deps.repository.listForDisclosedIds({
          candidateId: decision.disclosure.candidateId,
          evidenceIds: decision.disclosure.evidenceIds,
          accessToken,
          limit: query.data.limit,
          offset: query.data.offset,
        });
        return Response.json({
          data,
          pagination: { limit: query.data.limit, offset: query.data.offset, total },
        } satisfies EvidenceListResponse);
      } catch {
        return internalError();
      }
    },

    async get(request: Request, id: string): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

      if (auth.actor.role !== "candidate" && auth.actor.role !== "employer") {
        return errorResponse(403, "FORBIDDEN", "Actor role is not authorized to read evidence");
      }

      const parsed = evidenceIdSchema.safeParse(id);
      if (!parsed.success) return invalid(parsed.error);

      const disclosureIdParam = new URL(request.url).searchParams.get("disclosureId") ?? undefined;
      if (disclosureIdParam !== undefined && !evidenceIdSchema.safeParse(disclosureIdParam).success) {
        return errorResponse(400, "INVALID_REQUEST", "Invalid disclosureId", [
          { field: "disclosureId", message: "Must be a valid UUID" },
        ]);
      }

      const accessToken = extractBearerToken(request);

      try {
        if (auth.actor.role === "candidate") {
          if (disclosureIdParam !== undefined) {
            return errorResponse(403, "FORBIDDEN", "Candidate access does not accept disclosureId");
          }
          const data = await deps.repository.getForCandidate({
            id: parsed.data,
            candidateId: auth.actor.userId,
            accessToken,
          });
          if (!data) return errorResponse(404, "NOT_FOUND", "Evidence not found");
          return Response.json({ data } satisfies EvidenceResponse);
        }

        if (!disclosureIdParam) {
          return errorResponse(403, "FORBIDDEN", "Employer evidence access requires an authorized disclosureId");
        }

        const decision = await deps.disclosureAuthorizer.authorizeDisclosureRead({
          disclosureId: disclosureIdParam,
          employerUserId: auth.actor.userId,
          now: clock(),
        });
        if (!decision.authorized || !decision.disclosure) {
          return errorResponse(404, "NOT_FOUND", "Evidence not found");
        }
        if (!decision.disclosure.evidenceIds.includes(parsed.data)) {
          return errorResponse(404, "NOT_FOUND", "Evidence not found");
        }

        const data = await deps.repository.getForEmployer({
          id: parsed.data,
          candidateId: decision.disclosure.candidateId,
          accessToken,
        });
        if (!data) return errorResponse(404, "NOT_FOUND", "Evidence not found");
        return Response.json({ data } satisfies EvidenceResponse);
      } catch {
        return internalError();
      }
    },
  };
}
