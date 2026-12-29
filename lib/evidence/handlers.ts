import type { ZodError } from "zod";
import type { EvidenceApiError, EvidenceListResponse, EvidenceResponse } from "@/types/evidence-api";
import type { EvidenceRepository } from "./repository";
import { createEvidenceSchema, evidenceIdSchema, evidenceListQuerySchema } from "@/lib/validation/evidence";

function errorResponse(status: number, error: EvidenceApiError["error"]): Response {
  return Response.json({ error } satisfies EvidenceApiError, { status });
}

function invalid(error: ZodError): Response {
  return errorResponse(400, {
    code: "INVALID_REQUEST",
    message: "Invalid request",
    issues: error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
  });
}

function internalError(): Response {
  return errorResponse(500, { code: "INTERNAL_ERROR", message: "Unable to process evidence request" });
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

export function createEvidenceHandlers(repository: EvidenceRepository) {
  return {
    async create(request: Request): Promise<Response> {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return errorResponse(400, { code: "INVALID_REQUEST", message: "Body must be valid JSON" });
      }
      const input = createEvidenceSchema.safeParse(body);
      if (!input.success) return invalid(input.error);
      try {
        const data = await repository.create(input.data);
        return Response.json({ data } satisfies EvidenceResponse, { status: 201 });
      } catch {
        return internalError();
      }
    },
    async list(request: Request): Promise<Response> {
      const params = new URL(request.url).searchParams;
      const query = evidenceListQuerySchema.safeParse(Object.fromEntries(params));
      if (!query.success) return invalid(query.error);
      try {
        const { data, total } = await repository.list(query.data);
        return Response.json({ data, pagination: { ...query.data, total } } satisfies EvidenceListResponse);
      } catch {
        return internalError();
      }
    },
    async get(id: string): Promise<Response> {
      const parsed = evidenceIdSchema.safeParse(id);
      if (!parsed.success) return invalid(parsed.error);
      try {
        const data = await repository.get(parsed.data);
        if (!data) return errorResponse(404, { code: "NOT_FOUND", message: "Evidence not found" });
        return Response.json({ data } satisfies EvidenceResponse);
      } catch {
        return internalError();
      }
    },
  };
}
