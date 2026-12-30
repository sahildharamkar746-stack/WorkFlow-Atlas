import type { ZodError } from "zod";
import type { KeyResolver } from "@/lib/crypto/key-resolver";
import { ProofOrchestrationError, type ProofOrchestrationService } from "@/lib/proof/orchestrator";
import {
  createProofRequestSchema,
  proofIdSchema,
  proofListQuerySchema,
  transitionProofStatusRequestSchema,
  uuidSchema,
  verifyStandaloneProofRequestSchema,
  verifyStoredProofRequestSchema,
} from "@/lib/proof/validation";
import type { RequestAuthenticator } from "@/types/auth";
import type {
  CreateProofResponse,
  ProofApiError,
  ProofApiErrorCode,
  ProofListResponse,
  ProofResponse,
  VerifyProofResponse,
} from "@/types/proof";

const MAX_CREATE_PROOF_BODY_BYTES = 128 * 1024;
const MAX_VERIFY_BODY_BYTES = 2 * 1024 * 1024;

function errorResponse(
  status: number,
  code: ProofApiErrorCode,
  message: string,
  issues?: { field: string; message: string }[],
): Response {
  const payload: ProofApiError = {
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

function handleOrchestrationFailure(err: unknown): Response {
  if (err instanceof ProofOrchestrationError) {
    return errorResponse(err.status, err.code, err.message);
  }
  return errorResponse(503, "SERVICE_UNAVAILABLE", "Proof service could not complete the request");
}

export interface ProofHandlersDependencies {
  authenticator: RequestAuthenticator;
  orchestrator: ProofOrchestrationService;
  keyResolver: KeyResolver;
}

export function createProofHandlers(deps: ProofHandlersDependencies) {
  return {
    async createProof(request: Request): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) {
        return errorResponse(auth.status, auth.code, auth.message);
      }

      const idempotencyKey = request.headers.get("idempotency-key")?.trim() ?? "";
      const parsedIdem = uuidSchema.safeParse(idempotencyKey);
      if (!parsedIdem.success) {
        return errorResponse(
          400,
          "INVALID_REQUEST",
          "A valid UUID Idempotency-Key header is required",
          [{ field: "headers.idempotency-key", message: "Must be a valid UUID" }],
        );
      }

      const bodyResult = await readBoundedJsonBody(request, MAX_CREATE_PROOF_BODY_BYTES);
      if (!bodyResult.ok) return bodyResult.response;

      const parsedBody = createProofRequestSchema.safeParse(bodyResult.value);
      if (!parsedBody.success) {
        return invalidFromZod(parsedBody.error);
      }

      try {
        const result = await deps.orchestrator.createProof({
          actor: auth.actor,
          idempotencyKey: parsedIdem.data,
          request: parsedBody.data,
        });
        return Response.json(
          { data: result.artifact, idempotentReplay: result.idempotentReplay } satisfies CreateProofResponse,
          { status: result.idempotentReplay ? 200 : 201 },
        );
      } catch (err) {
        return handleOrchestrationFailure(err);
      }
    },

    async listProofs(request: Request): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) {
        return errorResponse(auth.status, auth.code, auth.message);
      }

      const params = new URL(request.url).searchParams;
      const query = proofListQuerySchema.safeParse(Object.fromEntries(params));
      if (!query.success) {
        return invalidFromZod(query.error);
      }

      try {
        const { data, total } = await deps.orchestrator.listProofs({
          actor: auth.actor,
          limit: query.data.limit,
          offset: query.data.offset,
          disclosureId: query.data.disclosureId,
        });
        return Response.json({
          data,
          pagination: { limit: query.data.limit, offset: query.data.offset, total },
        } satisfies ProofListResponse);
      } catch (err) {
        return handleOrchestrationFailure(err);
      }
    },

    async getProof(request: Request, proofId: string): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) {
        return errorResponse(auth.status, auth.code, auth.message);
      }

      const parsedId = proofIdSchema.safeParse(proofId);
      if (!parsedId.success) {
        return invalidFromZod(parsedId.error);
      }

      const rawDisclosureId = new URL(request.url).searchParams.get("disclosureId") ?? undefined;
      if (rawDisclosureId !== undefined && !uuidSchema.safeParse(rawDisclosureId).success) {
        return errorResponse(400, "INVALID_REQUEST", "disclosureId must be a valid UUID");
      }

      try {
        const data = await deps.orchestrator.getProof({
          actor: auth.actor,
          proofId: parsedId.data,
          disclosureId: rawDisclosureId,
        });
        return Response.json({ data } satisfies ProofResponse);
      } catch (err) {
        return handleOrchestrationFailure(err);
      }
    },

    async transitionProofStatus(request: Request, proofId: string): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) {
        return errorResponse(auth.status, auth.code, auth.message);
      }

      const parsedId = proofIdSchema.safeParse(proofId);
      if (!parsedId.success) {
        return invalidFromZod(parsedId.error);
      }

      const bodyResult = await readBoundedJsonBody(request, MAX_CREATE_PROOF_BODY_BYTES);
      if (!bodyResult.ok) return bodyResult.response;

      const parsed = transitionProofStatusRequestSchema.safeParse(bodyResult.value);
      if (!parsed.success) {
        return invalidFromZod(parsed.error);
      }

      try {
        const data = await deps.orchestrator.transitionProofStatus({
          actor: auth.actor,
          proofId: parsedId.data,
          request: parsed.data,
        });
        return Response.json({ data } satisfies ProofResponse);
      } catch (err) {
        return handleOrchestrationFailure(err);
      }
    },

    async revokeProof(request: Request, proofId: string): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) {
        return errorResponse(auth.status, auth.code, auth.message);
      }

      const parsedId = proofIdSchema.safeParse(proofId);
      if (!parsedId.success) {
        return invalidFromZod(parsedId.error);
      }

      try {
        const data = await deps.orchestrator.transitionProofStatus({
          actor: auth.actor,
          proofId: parsedId.data,
          request: { status: "revoked" },
        });
        return Response.json({ data } satisfies ProofResponse);
      } catch (err) {
        return handleOrchestrationFailure(err);
      }
    },

    async verifyStoredProof(request: Request, proofId: string): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) {
        return errorResponse(auth.status, auth.code, auth.message);
      }

      const parsedId = proofIdSchema.safeParse(proofId);
      if (!parsedId.success) {
        return invalidFromZod(parsedId.error);
      }

      let optionsPayload: unknown = {};
      const declaredLength = Number(request.headers.get("content-length") ?? 0);
      if (Number.isFinite(declaredLength) && declaredLength > MAX_CREATE_PROOF_BODY_BYTES) {
        return errorResponse(413, "PAYLOAD_TOO_LARGE", `Request body must not exceed ${MAX_CREATE_PROOF_BODY_BYTES} bytes`);
      }

      const rawText = await request.text().catch(() => "");
      if (rawText.trim().length > 0) {
        if (Buffer.byteLength(rawText, "utf8") > MAX_CREATE_PROOF_BODY_BYTES) {
          return errorResponse(413, "PAYLOAD_TOO_LARGE", "Verification options exceed maximum size");
        }
        try {
          optionsPayload = JSON.parse(rawText);
        } catch {
          return errorResponse(400, "INVALID_REQUEST", "Request body must be valid JSON");
        }
      }

      const parsedOptions = verifyStoredProofRequestSchema.safeParse(optionsPayload);
      if (!parsedOptions.success) {
        return invalidFromZod(parsedOptions.error);
      }

      try {
        const report = await deps.orchestrator.verifyStoredProof({
          actor: auth.actor,
          proofId: parsedId.data,
          options: parsedOptions.data,
        });
        return Response.json({ data: report } satisfies VerifyProofResponse, { status: 200 });
      } catch (err) {
        return handleOrchestrationFailure(err);
      }
    },

    async verifyStandaloneProof(request: Request): Promise<Response> {
      const auth = await deps.authenticator.authenticate(request);
      if (!auth.ok) {
        return errorResponse(auth.status, auth.code, auth.message);
      }

      const bodyResult = await readBoundedJsonBody(request, MAX_VERIFY_BODY_BYTES);
      if (!bodyResult.ok) return bodyResult.response;

      const parsed = verifyStandaloneProofRequestSchema.safeParse(bodyResult.value);
      if (!parsed.success) {
        return invalidFromZod(parsed.error);
      }

      try {
        const report = await deps.orchestrator.verifyStandaloneProof({
          actor: auth.actor,
          request: parsed.data,
        });
        return Response.json({ data: report } satisfies VerifyProofResponse, { status: 200 });
      } catch (err) {
        return handleOrchestrationFailure(err);
      }
    },

    async getPublicKey(keyId: string): Promise<Response> {
      const trimmed = keyId.trim();
      if (!trimmed || trimmed.length > 256 || /[\s\u0000-\u001f\u007f]/.test(trimmed)) {
        return errorResponse(400, "INVALID_REQUEST", "Invalid keyId parameter");
      }

      try {
        const record = await deps.keyResolver.resolveKey(trimmed);
        if (!record || record.keyId !== trimmed) {
          return errorResponse(404, "NOT_FOUND", "Signing key not found");
        }

        const encodedKey = record.publicKey.format === "spki-pem"
          ? { format: "spki-pem" as const, key: record.publicKey.key }
          : { format: "spki-der-base64" as const, key: Buffer.from(record.publicKey.key).toString("base64") };

        return Response.json({
          data: {
            keyId: record.keyId,
            algorithm: record.algorithm,
            publicKey: encodedKey,
            status: record.status,
            notBefore: record.notBefore,
            ...(record.notAfter !== undefined ? { notAfter: record.notAfter } : {}),
            ...(record.rotatedAt !== undefined ? { rotatedAt: record.rotatedAt } : {}),
            ...(record.graceUntil !== undefined ? { graceUntil: record.graceUntil } : {}),
            ...(record.revokedAt !== undefined ? { revokedAt: record.revokedAt } : {}),
            ...(record.revocationReason !== undefined ? { revocationReason: record.revocationReason } : {}),
          },
        });
      } catch {
        return errorResponse(503, "SERVICE_UNAVAILABLE", "Unable to resolve public key record");
      }
    },
  };
}
