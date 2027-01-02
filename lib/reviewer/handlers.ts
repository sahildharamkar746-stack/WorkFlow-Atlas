import { z } from "zod";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { RequestAuthenticator } from "@/types/auth";
import { createEnvAuthenticator } from "@/lib/auth/authenticator";
import type { AuditRepository } from "@/lib/audit/repository";
import type { CreateProofAuditEventInput } from "@/types/audit";
import { SupabaseAuditRepository } from "@/lib/supabase/crypto-adapters";
import { SupabaseKeyResolver } from "@/lib/supabase/crypto-adapters";
import type {
  ReviewerAuthorizationPort,
  ReviewerQueueEntry,
  ReviewerEvidenceInspection,
  ReviewerProofInspection,
  ReviewerProofVerificationResult,
} from "@/types/reviewer";
import { createReviewerAuthorizationService } from "@/lib/reviewer/authorization";
import type { ReviewerRepository } from "@/lib/reviewer/repository";
import { SupabaseReviewerRepository } from "@/lib/reviewer/repository";
import {
  verifyEvidenceProof,
} from "@/lib/crypto/verify";
import type { CryptoVerificationInput, KeyLifecycleState } from "@/types/crypto";
import type { KeyResolver } from "@/lib/crypto/key-resolver";

const uuidSchema = z.uuid();

const integerParam = (max: number, fallback: string, min: number) =>
  z.string().regex(/^\d+$/).default(fallback).transform(Number)
    .pipe(z.number().int().min(min).max(max));

const queueQuerySchema = z.object({
  limit: integerParam(100, "50", 1),
  offset: integerParam(Number.MAX_SAFE_INTEGER - 100, "0", 0),
});

function errorResponse(
  status: number,
  code: string,
  message: string,
  issues?: { field: string; message: string }[],
): Response {
  const payload: { error: { code: string; message: string; issues?: { field: string; message: string }[] } } = {
    error: {
      code,
      message,
    },
  };
  if (issues !== undefined) {
    payload.error.issues = issues;
  }
  return Response.json(payload, { status });
}

function invalidFromZod(error: z.ZodError): Response {
  return errorResponse(
    400,
    "INVALID_REQUEST",
    "Invalid request",
    error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })),
  );
}

async function readBoundedJsonBody(
  request: Request,
  maxBytes: number,
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return {
      ok: false,
      response: errorResponse(413, "PAYLOAD_TOO_LARGE", `Request body must not exceed ${maxBytes} bytes`),
    };
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return {
      ok: false,
      response: errorResponse(400, "INVALID_REQUEST", "Unable to read request body"),
    };
  }

  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    return {
      ok: false,
      response: errorResponse(413, "PAYLOAD_TOO_LARGE", `Request body must not exceed ${maxBytes} bytes`),
    };
  }

  try {
    return { ok: true, value: JSON.parse(rawText) };
  } catch {
    return {
      ok: false,
      response: errorResponse(400, "INVALID_REQUEST", "Request body must be valid JSON"),
    };
  }
}

function sanitizeReviewerMetadata(
  metadata: Record<string, string | number | boolean | undefined> | undefined,
): Record<string, string | number | boolean> | undefined {
  if (!metadata) return undefined;
  const sanitized: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (value !== undefined) {
      sanitized[key] = value;
    }
  }
  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

export interface ReviewerHandlersDependencies {
  authenticator: RequestAuthenticator;
  repository: ReviewerRepository;
  authorization: ReviewerAuthorizationPort;
  auditRepository?: AuditRepository;
  keyResolver?: KeyResolver;
  clock?: () => Date;
}

const MAX_VERIFY_BODY_BYTES = 2 * 1024 * 1024;

function persistenceErrorResponse(err: unknown): Response {
  if (err !== null && typeof err === "object" && "status" in err && "code" in err && "message" in err) {
    return errorResponse(
      (err as { status: number }).status,
      (err as { code: string }).code,
      (err as { message: string }).message,
    );
  }
  return errorResponse(500, "INTERNAL_ERROR", "Reviewer operation failed");
}

export function createReviewerHandlers(deps: ReviewerHandlersDependencies) {
  const clock = deps.clock ?? (() => new Date());

  async function recordAudit(input: {
    eventType: string;
    actorId: string;
    actorRole: string;
    evidenceIds: readonly string[];
    proofId?: string;
    errorCode?: string;
    metadata?: Record<string, string | number | boolean | undefined>;
  }): Promise<void> {
    if (deps.auditRepository) {
      const auditInput: CreateProofAuditEventInput = {
        eventType: input.eventType as CreateProofAuditEventInput["eventType"],
        actorId: input.actorId,
        actorRole: input.actorRole as "candidate" | "employer" | "reviewer" | "service",
        evidenceIds: input.evidenceIds,
        ...(input.proofId !== undefined ? { proofId: input.proofId } : {}),
        ...(input.errorCode !== undefined ? { errorCode: input.errorCode } : {}),
        ...(input.metadata !== undefined ? { metadata: sanitizeReviewerMetadata(input.metadata) } : {}),
      };
      await deps.auditRepository.record(auditInput);
    }
  }

  async function authorizeReviewer(actorRole: string, actorId: string, operation: string) {
    const decision = await deps.authorization.authorizeReviewerAccess({
      actorRole,
      actorId,
      operation,
    });
    if (!decision.authorized) {
      await recordAudit({
        eventType: "REVIEWER_ACCESS_DENIED",
        actorId,
        actorRole,
        evidenceIds: [],
        errorCode: decision.reasonCode ?? "REVIEWER_ACCESS_DENIED",
        metadata: decision.metadata,
      });
      return { authorized: false, status: decision.reasonCode === "REVIEWER_ROLE_REQUIRED" ? 403 : 401, message: decision.reasonCode ?? "Reviewer access denied" } as const;
    }
    await recordAudit({
      eventType: "REVIEWER_ACCESS_GRANTED",
      actorId,
      actorRole,
      evidenceIds: [],
      metadata: { operation },
    });
    return { authorized: true } as const;
  }

  return {
    async listReviewQueue(request: Request): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) {
        return errorResponse(auth.status, auth.code, auth.message);
      }

      const authz = await authorizeReviewer(auth.actor.role, auth.actor.userId, "listReviewQueue");
      if (!authz.authorized) {
        return errorResponse(authz.status, authz.message, authz.message);
      }

      const params = new URL(request.url).searchParams;
      const query = queueQuerySchema.safeParse(Object.fromEntries(params));
      if (!query.success) {
        await recordAudit({
          eventType: "REVIEWER_ACCESS_DENIED",
          actorId: auth.actor.userId,
          actorRole: auth.actor.role,
          evidenceIds: [],
          errorCode: "INVALID_REQUEST",
        });
        return invalidFromZod(query.error);
      }

      try {
        const result = await deps.repository.listReviewQueue({
          reviewerId: auth.actor.userId,
          limit: query.data.limit,
          offset: query.data.offset,
        });
        return Response.json({
          data: result.data,
          pagination: { limit: query.data.limit, offset: query.data.offset, total: result.total },
        });
      } catch (err) {
        return persistenceErrorResponse(err);
      }
    },

    async getEvidenceForReview(request: Request, evidenceId: string): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) {
        return errorResponse(auth.status, auth.code, auth.message);
      }

      const authz = await authorizeReviewer(auth.actor.role, auth.actor.userId, "getEvidenceForReview");
      if (!authz.authorized) {
        return errorResponse(authz.status, authz.message, authz.message);
      }

      const parsedId = uuidSchema.safeParse(evidenceId);
      if (!parsedId.success) {
        await recordAudit({
          eventType: "REVIEWER_ACCESS_DENIED",
          actorId: auth.actor.userId,
          actorRole: auth.actor.role,
          evidenceIds: [evidenceId],
          errorCode: "INVALID_REQUEST",
        });
        return invalidFromZod(parsedId.error);
      }

      try {
        const inspection = await deps.repository.getEvidenceForReview({
          reviewerId: auth.actor.userId,
          evidenceId: parsedId.data,
        });
        if (!inspection) {
          await recordAudit({
            eventType: "REVIEWER_ACCESS_DENIED",
            actorId: auth.actor.userId,
            actorRole: auth.actor.role,
            evidenceIds: [parsedId.data],
            errorCode: "NOT_FOUND",
          });
          return errorResponse(404, "NOT_FOUND", "Evidence not found");
        }
        await recordAudit({
          eventType: "REVIEWER_EVIDENCE_VIEWED",
          actorId: auth.actor.userId,
          actorRole: auth.actor.role,
          evidenceIds: [parsedId.data],
          metadata: {
            validationStatus: inspection.validationStatus,
            proofId: inspection.proofId ?? undefined,
            proofStatus: inspection.proofStatus ?? undefined,
          },
        });
        return Response.json({ data: inspection });
      } catch (err) {
        return persistenceErrorResponse(err);
      }
    },

    async getProofForReview(request: Request, proofId: string): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) {
        return errorResponse(auth.status, auth.code, auth.message);
      }

      const authz = await authorizeReviewer(auth.actor.role, auth.actor.userId, "getProofForReview");
      if (!authz.authorized) {
        return errorResponse(authz.status, authz.message, authz.message);
      }

      const parsedId = uuidSchema.safeParse(proofId);
      if (!parsedId.success) {
        await recordAudit({
          eventType: "REVIEWER_ACCESS_DENIED",
          actorId: auth.actor.userId,
          actorRole: auth.actor.role,
          evidenceIds: [],
          errorCode: "INVALID_REQUEST",
        });
        return invalidFromZod(parsedId.error);
      }

      try {
        const inspection = await deps.repository.getProofForReview({
          reviewerId: auth.actor.userId,
          proofId: parsedId.data,
        });
        if (!inspection) {
          await recordAudit({
            eventType: "REVIEWER_ACCESS_DENIED",
            actorId: auth.actor.userId,
            actorRole: auth.actor.role,
            evidenceIds: [],
            errorCode: "NOT_FOUND",
          });
          return errorResponse(404, "NOT_FOUND", "Proof not found");
        }
        await recordAudit({
          eventType: "REVIEWER_ACCESS_GRANTED",
          actorId: auth.actor.userId,
          actorRole: auth.actor.role,
          evidenceIds: [...inspection.evidenceIds],
          metadata: { proofId: parsedId.data, proofStatus: inspection.status },
        });
        return Response.json({ data: inspection });
      } catch (err) {
        return persistenceErrorResponse(err);
      }
    },

    async verifyProofForReview(request: Request, proofId: string): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) {
        return errorResponse(auth.status, auth.code, auth.message);
      }

      const authz = await authorizeReviewer(auth.actor.role, auth.actor.userId, "verifyProofForReview");
      if (!authz.authorized) {
        return errorResponse(authz.status, authz.message, authz.message);
      }

      const parsedId = uuidSchema.safeParse(proofId);
      if (!parsedId.success) {
        await recordAudit({
          eventType: "REVIEWER_ACCESS_DENIED",
          actorId: auth.actor.userId,
          actorRole: auth.actor.role,
          evidenceIds: [],
          errorCode: "INVALID_REQUEST",
        });
        return invalidFromZod(parsedId.error);
      }

      try {
        const inspection = await deps.repository.getProofForReview({
          reviewerId: auth.actor.userId,
          proofId: parsedId.data,
        });
        if (!inspection) {
          await recordAudit({
            eventType: "REVIEWER_ACCESS_DENIED",
            actorId: auth.actor.userId,
            actorRole: auth.actor.role,
            evidenceIds: [],
            errorCode: "NOT_FOUND",
          });
          return errorResponse(404, "NOT_FOUND", "Proof not found");
        }

        // Fetch full evidence events for cryptographic verification
        const evidenceEvents = await deps.repository.getEvidenceEventsByIds({
          reviewerId: auth.actor.userId,
          ids: inspection.evidenceIds,
        });

        if (evidenceEvents.length !== inspection.evidenceIds.length) {
          await recordAudit({
            eventType: "REVIEWER_PROOF_VERIFICATION_FAILED",
            actorId: auth.actor.userId,
            actorRole: auth.actor.role,
            proofId: parsedId.data,
            evidenceIds: inspection.evidenceIds,
            errorCode: "REFERENCE_MISMATCH",
          });
          const result: ReviewerProofVerificationResult = {
            proofId: parsedId.data,
            cryptographicValidity: "invalid",
            evidenceValidationStatus: "not_assessed",
            proofLifecycleStatus: inspection.status as ReviewerProofVerificationResult["proofLifecycleStatus"],
            disclosureAuthorizationStatus: "not_assessed",
            errorCode: "REFERENCE_MISMATCH",
            errorMessage: "Not all evidence records are available for verification",
          };
          return Response.json({ data: result }, { status: 200 });
        }

        // Map strictly to the EvidenceEvent v1 contract expected by verifyEvidenceProof
        // (excludes internal repository fields such as candidateId).
        const verificationEvents = evidenceEvents.map((ev) => ({
          id: ev.id,
          persona: ev.persona,
          eventType: ev.eventType,
          title: ev.title,
          description: ev.description,
          timestamp: ev.timestamp,
          durationMinutes: ev.durationMinutes,
          source: ev.source,
          evidenceReference: ev.evidenceReference,
        }));

        const cryptoInput: CryptoVerificationInput = {
          cryptoSchemaVersion: inspection.cryptoSchemaVersion,
          signatureAlgorithm: inspection.signatureAlgorithm,
          canonicalization: inspection.canonicalization,
          digestAlgorithm: inspection.digestAlgorithm,
          keyId: inspection.keyId,
          evidenceSchemaVersion: 1,
          evidenceIds: inspection.evidenceIds,
          events: verificationEvents as any,
          signature: inspection.signature,
        };

        let cryptoResult: any;
        try {
          const baseVerificationEnvelopeSchema = z.object({
            cryptoSchemaVersion: z.number().int(),
            signatureAlgorithm: z.string().min(1).max(64),
            canonicalization: z.string().min(1).max(64),
            digestAlgorithm: z.string().min(1).max(64),
            keyId: z.string().regex(/^[^\s\u0000-\u001f\u007f]{1,256}$/),
            evidenceSchemaVersion: z.number().int(),
            evidenceIds: z.array(z.string().uuid()).min(1).max(1000),
            events: z.array(z.unknown()).min(1).max(1000),
            expectedEvidenceIds: z.array(z.string().uuid()).min(1).max(1000).optional(),
            expectedEvidenceDigest: z.string().optional(),
            signature: z.string().min(1).max(256),
            claimedSignedAt: z.string().optional(),
          }).strict();

          const schemaResult = baseVerificationEnvelopeSchema.safeParse(cryptoInput);
          if (!schemaResult.success) {
            console.log("Reviewer schema validation failed:", JSON.stringify(schemaResult.error.issues.map(i => ({ path: i.path.join("."), message: i.message }))));
          } else {
            console.log("Reviewer schema validation PASSED");
          }
          cryptoResult = await verifyEvidenceProof(cryptoInput, {
            keyResolver: deps.keyResolver ?? ({ resolveKey: async () => null } as KeyResolver),
            context: "historical_audit",
            clock,
            trustedAnchor: { source: "db_verified_at", recordedAt: inspection.verifiedAt },
            allowHistoricalPreRevocationForNonCompromise: false,
          });
          console.log("Reviewer verify result:", JSON.stringify({ status: cryptoResult.status, errorCode: cryptoResult.errorCode, errorMessage: cryptoResult.errorMessage }));
        } catch (err: any) {
          console.log("Reviewer verify catch:", err?.message ?? err);
          cryptoResult = {
            verified: false,
            status: "verification_error",
            errorCode: "INTERNAL_CRYPTO_ERROR",
            errorMessage: "Cryptographic verification encountered an internal failure",
            assessments: {
              payloadIntegrity: "failed",
              signatureMath: "failed",
              keyTrust: "not_assessed",
              signerIdentity: "not_assessed",
              signerAuthorization: "not_assessed",
              timestampAuthenticity: "not_assessed",
              evidenceProvenance: "not_assessed",
            },
          };
        }

        const verificationSucceeded = cryptoResult.verified === true;
        await recordAudit({
          eventType: verificationSucceeded ? "REVIEWER_PROOF_VERIFIED" : "REVIEWER_PROOF_VERIFICATION_FAILED",
          actorId: auth.actor.userId,
          actorRole: auth.actor.role,
          proofId: parsedId.data,
          evidenceIds: inspection.evidenceIds,
          errorCode: cryptoResult.errorCode,
          metadata: {
            cryptographicValidity: cryptoResult.status,
            keyTrust: cryptoResult.assessments?.keyTrust,
            proofLifecycleStatus: inspection.status,
            signatureMath: cryptoResult.assessments?.signatureMath,
            payloadIntegrity: cryptoResult.assessments?.payloadIntegrity,
          },
        });

        const result: ReviewerProofVerificationResult = {
          proofId: parsedId.data,
          cryptographicValidity: cryptoResult.status as ReviewerProofVerificationResult["cryptographicValidity"],
          evidenceValidationStatus: "not_assessed",
          proofLifecycleStatus: inspection.status as ReviewerProofVerificationResult["proofLifecycleStatus"],
          disclosureAuthorizationStatus: "not_assessed",
          errorCode: cryptoResult.errorCode,
          errorMessage: cryptoResult.errorMessage,
        };

        return Response.json({ data: result }, { status: 200 });
      } catch (err) {
        await recordAudit({
          eventType: "REVIEWER_PROOF_VERIFICATION_FAILED",
          actorId: auth.actor.userId,
          actorRole: auth.actor.role,
          proofId: parsedId.data,
          evidenceIds: [],
          errorCode: "INTERNAL_ERROR",
        });
        return errorResponse(500, "INTERNAL_ERROR", "Proof verification failed");
      }
    },
  };
}

export function createRuntimeReviewerHandlers(
  env: Record<string, string | undefined> = process.env,
) {
  const url = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) {
    const unavailable = async () =>
      errorResponse(503, "SERVICE_UNAVAILABLE", "Server database configuration is missing");
    return {
      listReviewQueue: unavailable,
      getEvidenceForReview: unavailable,
      getProofForReview: unavailable,
      verifyProofForReview: unavailable,
    };
  }

  const client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  return createReviewerHandlers({
    authenticator: createEnvAuthenticator(env),
    repository: new SupabaseReviewerRepository(client),
    authorization: createReviewerAuthorizationService(),
    auditRepository: new SupabaseAuditRepository(client),
    keyResolver: new SupabaseKeyResolver(client),
  });
}
