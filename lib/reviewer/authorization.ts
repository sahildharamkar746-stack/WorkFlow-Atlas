import { z } from "zod";
import type {
  ReviewerAuthorizationDecision,
  ReviewerAuthorizationPort,
} from "@/types/reviewer";

const uuidSchema = z.uuid();

/**
 * Evaluates whether an authenticated actor is authorized to perform a reviewer
 * operation. Fails closed: only actors with role "reviewer" are authorized.
 */
export function evaluateReviewerAccess(params: {
  actorRole: string;
  actorId: string;
  operation: string;
}): ReviewerAuthorizationDecision {
  const { actorRole, actorId, operation } = params;

  if (actorRole !== "reviewer") {
    return {
      authorized: false,
      reasonCode: "REVIEWER_ROLE_REQUIRED",
      metadata: {
        operation,
        requiredRole: "reviewer",
        observedRole: actorRole,
      },
    };
  }

  return {
    authorized: true,
    actorId,
    metadata: {
      operation,
      role: "reviewer",
    },
  };
}

export function createReviewerAuthorizationService(): ReviewerAuthorizationPort {
  return {
    async authorizeReviewerAccess(params) {
      const decision = evaluateReviewerAccess({
        actorRole: params.actorRole,
        actorId: params.actorId,
        operation: params.operation,
      });
      return {
        authorized: decision.authorized,
        reasonCode: decision.reasonCode,
        actorId: decision.actorId,
        metadata: decision.metadata,
      };
    },
  };
}

export function createDenyAllReviewerAuthorization(): ReviewerAuthorizationPort {
  return {
    async authorizeReviewerAccess() {
      return {
        authorized: false,
        reasonCode: "REVIEWER_NOT_AUTHORIZED",
        metadata: { reason: "reviewer_authorization_not_configured" },
      };
    },
  };
}
