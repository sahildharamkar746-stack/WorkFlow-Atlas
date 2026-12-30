import { z, type ZodError } from "zod";
import { createEnvAuthenticator } from "@/lib/auth/authenticator";
import { assertServerOnlyExecution } from "@/lib/crypto/server-guard";
import {
  createDisclosureServiceClient,
  DisclosurePersistenceError,
  SupabaseDisclosureCrudRepository,
  type DisclosureCrudRepository,
} from "@/lib/disclosure/repository";
import type { ApiErrorCode, ApiErrorResponse } from "@/types/api-error";
import type { RequestAuthenticator } from "@/types/auth";

const uuidSchema = z.uuid();

const createDisclosureSchema = z
  .object({
    granteeId: uuidSchema,
    evidenceIds: z.array(uuidSchema).min(1).max(1000).refine(
      (ids) => new Set(ids).size === ids.length,
      "evidenceIds must not contain duplicates",
    ),
    includeCandidateName: z.boolean().optional().default(false),
    includeOrganization: z.boolean().optional().default(false),
    expiresAt: z.iso.datetime({ offset: true }).optional(),
  })
  .strict();

const integerParam = (max: number, fallback: string, min: number) =>
  z.string().regex(/^\d+$/).default(fallback).transform(Number)
    .pipe(z.number().int().min(min).max(max));

const listQuerySchema = z.object({
  limit: integerParam(100, "50", 1),
  offset: integerParam(Number.MAX_SAFE_INTEGER - 100, "0", 0),
});

function errorResponse(
  status: number,
  code: ApiErrorCode,
  message: string,
  issues?: { field: string; message: string }[],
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

function invalidFromZod(error: ZodError): Response {
  return errorResponse(
    400,
    "INVALID_REQUEST",
    "Invalid request",
    error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
  );
}

export function createDisclosureHandlers(deps: {
  authenticator: RequestAuthenticator;
  repository: DisclosureCrudRepository;
  clock?: () => Date;
}) {
  const clock = deps.clock ?? (() => new Date());

  return {
    async create(request: Request): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);
      if (auth.actor.role !== "candidate") {
        return errorResponse(403, "FORBIDDEN", "Only candidates may create disclosures");
      }

      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return errorResponse(400, "INVALID_REQUEST", "Request body must be valid JSON");
      }

      const parsed = createDisclosureSchema.safeParse(body);
      if (!parsed.success) return invalidFromZod(parsed.error);

      if (parsed.data.granteeId === auth.actor.userId) {
        return errorResponse(400, "INVALID_REQUEST", "Candidate cannot create a disclosure for themselves");
      }

      if (parsed.data.expiresAt !== undefined && Date.parse(parsed.data.expiresAt) <= clock().getTime()) {
        return errorResponse(400, "INVALID_REQUEST", "Disclosure expiresAt must be in the future");
      }

      try {
        const created = await deps.repository.create({
          candidateId: auth.actor.userId,
          granteeId: parsed.data.granteeId,
          evidenceIds: parsed.data.evidenceIds,
          includeCandidateName: parsed.data.includeCandidateName,
          includeOrganization: parsed.data.includeOrganization,
          expiresAt: parsed.data.expiresAt,
        });
        return Response.json({ data: created }, { status: 201 });
      } catch (err) {
        if (err instanceof DisclosurePersistenceError) {
          return errorResponse(err.status, err.code, err.message);
        }
        return errorResponse(500, "INTERNAL_ERROR", "Unable to create disclosure");
      }
    },

    async list(request: Request): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

      if (auth.actor.role !== "candidate" && auth.actor.role !== "employer") {
        return errorResponse(403, "FORBIDDEN", "Actor role is not authorized to list disclosures");
      }

      const params = new URL(request.url).searchParams;
      const query = listQuerySchema.safeParse(Object.fromEntries(params));
      if (!query.success) return invalidFromZod(query.error);

      try {
        const result = auth.actor.role === "candidate"
          ? await deps.repository.listForCandidate({
              candidateId: auth.actor.userId,
              limit: query.data.limit,
              offset: query.data.offset,
            })
          : await deps.repository.listForEmployer({
              granteeId: auth.actor.userId,
              now: clock(),
              limit: query.data.limit,
              offset: query.data.offset,
            });
        return Response.json({
          data: result.data,
          pagination: { ...query.data, total: result.total },
        });
      } catch (err) {
        if (err instanceof DisclosurePersistenceError) {
          return errorResponse(err.status, err.code, err.message);
        }
        return errorResponse(500, "INTERNAL_ERROR", "Unable to list disclosures");
      }
    },

    async get(request: Request, id: string): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

      if (auth.actor.role !== "candidate" && auth.actor.role !== "employer") {
        return errorResponse(403, "FORBIDDEN", "Actor role is not authorized to read disclosures");
      }

      const parsedId = uuidSchema.safeParse(id);
      if (!parsedId.success) return invalidFromZod(parsedId.error);

      try {
        const grant = await deps.repository.getById(parsedId.data);
        if (!grant) return errorResponse(404, "NOT_FOUND", "Disclosure not found");

        if (auth.actor.role === "candidate") {
          if (grant.candidateId !== auth.actor.userId) {
            return errorResponse(404, "NOT_FOUND", "Disclosure not found");
          }
          return Response.json({ data: grant });
        }

        // Employer: must be active, unrevoked, unexpired grantee
        const expired = grant.expiresAt !== undefined && Date.parse(grant.expiresAt) <= clock().getTime();
        if (
          grant.granteeId !== auth.actor.userId ||
          grant.status !== "active" ||
          grant.revokedAt !== undefined ||
          expired
        ) {
          return errorResponse(404, "NOT_FOUND", "Disclosure not found");
        }
        return Response.json({ data: grant });
      } catch (err) {
        if (err instanceof DisclosurePersistenceError) {
          return errorResponse(err.status, err.code, err.message);
        }
        return errorResponse(500, "INTERNAL_ERROR", "Unable to retrieve disclosure");
      }
    },

    async revoke(request: Request, id: string): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) return errorResponse(auth.status, auth.code, auth.message);

      if (auth.actor.role !== "candidate") {
        return errorResponse(403, "FORBIDDEN", "Only candidates may revoke disclosures");
      }

      const parsedId = uuidSchema.safeParse(id);
      if (!parsedId.success) return invalidFromZod(parsedId.error);

      try {
        const revoked = await deps.repository.revokeForCandidate({
          id: parsedId.data,
          candidateId: auth.actor.userId,
          now: clock(),
        });
        if (!revoked) {
          return errorResponse(404, "NOT_FOUND", "Disclosure not found");
        }
        return Response.json({ data: revoked });
      } catch (err) {
        if (err instanceof DisclosurePersistenceError) {
          return errorResponse(err.status, err.code, err.message);
        }
        return errorResponse(500, "INTERNAL_ERROR", "Unable to revoke disclosure");
      }
    },
  };
}

export function createRuntimeDisclosureHandlers(
  env: Record<string, string | undefined> = process.env,
) {
  assertServerOnlyExecution("createRuntimeDisclosureHandlers");

  const url = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) {
    const unavailable = async () =>
      errorResponse(503, "SERVICE_UNAVAILABLE", "Server database configuration is missing");
    return {
      create: unavailable,
      list: unavailable,
      get: unavailable,
      revoke: unavailable,
    };
  }

  return createDisclosureHandlers({
    authenticator: createEnvAuthenticator(env),
    repository: new SupabaseDisclosureCrudRepository(createDisclosureServiceClient(url, serviceRoleKey)),
  });
}
