import { z } from "zod";
import type {
  DisclosureAuthorizationDecision,
  DisclosureAuthorizationPort,
  DisclosureGrant,
} from "@/types/disclosure";

const uuidSchema = z.uuid();
const isoDatetimeSchema = z.iso.datetime({ offset: true });

export interface DisclosureRepository {
  getById(disclosureId: string): Promise<DisclosureGrant | null>;
}

export function evaluateDisclosureGrantAccess(params: {
  disclosure: DisclosureGrant | null;
  employerUserId: string;
  proofCandidateId?: string;
  now: Date;
}): DisclosureAuthorizationDecision {
  const { disclosure, employerUserId, proofCandidateId, now } = params;
  if (!disclosure) {
    return { authorized: false, reasonCode: "DISCLOSURE_NOT_FOUND" };
  }

  if (proofCandidateId !== undefined && disclosure.candidateId !== proofCandidateId) {
    return { authorized: false, reasonCode: "DISCLOSURE_CANDIDATE_MISMATCH" };
  }

  if (disclosure.granteeId !== employerUserId) {
    return { authorized: false, reasonCode: "DISCLOSURE_GRANTEE_MISMATCH" };
  }

  if (disclosure.status !== "active" || disclosure.revokedAt !== undefined) {
    return { authorized: false, reasonCode: "DISCLOSURE_REVOKED" };
  }

  if (!Number.isFinite(now.getTime())) {
    return { authorized: false, reasonCode: "DISCLOSURE_INVALID_TIME" };
  }

  if (disclosure.expiresAt !== undefined) {
    const parsedExpiry = isoDatetimeSchema.safeParse(disclosure.expiresAt);
    if (!parsedExpiry.success) {
      return { authorized: false, reasonCode: "DISCLOSURE_INVALID_TIME" };
    }
    if (now.getTime() > Date.parse(parsedExpiry.data)) {
      return { authorized: false, reasonCode: "DISCLOSURE_EXPIRED" };
    }
  }

  return { authorized: true, disclosure };
}

/**
 * Evaluates whether an employer user is explicitly authorized to inspect and verify
 * a proof covering all requested proofEvidenceIds under a single disclosure grant.
 * Fails closed on missing, revoked, expired, mismatched, or partial-coverage grants.
 */
export function evaluateDisclosureGrantForProof(params: {
  disclosure: DisclosureGrant | null;
  employerUserId: string;
  proofCandidateId?: string;
  proofEvidenceIds: readonly string[];
  now: Date;
}): DisclosureAuthorizationDecision {
  const baseDecision = evaluateDisclosureGrantAccess(params);
  if (!baseDecision.authorized || !baseDecision.disclosure) {
    return baseDecision;
  }

  if (params.proofEvidenceIds.length === 0) {
    return { authorized: false, reasonCode: "EVIDENCE_NOT_SHARED" };
  }

  const sharedSet = new Set(baseDecision.disclosure.evidenceIds);
  const allCovered = params.proofEvidenceIds.every(
    (id) => uuidSchema.safeParse(id).success && sharedSet.has(id),
  );
  if (!allCovered) {
    return { authorized: false, reasonCode: "EVIDENCE_NOT_SHARED" };
  }

  return baseDecision;
}

export function createDisclosureAuthorizationService(
  repository: DisclosureRepository,
  clock: () => Date = () => new Date(),
): DisclosureAuthorizationPort {
  return {
    async authorizeProofAccess(params): Promise<DisclosureAuthorizationDecision> {
      if (!uuidSchema.safeParse(params.disclosureId).success) {
        return { authorized: false, reasonCode: "DISCLOSURE_NOT_FOUND" };
      }
      const disclosure = await repository.getById(params.disclosureId);
      return evaluateDisclosureGrantForProof({
        disclosure,
        employerUserId: params.employerUserId,
        proofCandidateId: params.proofCandidateId,
        proofEvidenceIds: params.proofEvidenceIds,
        now: params.now ?? clock(),
      });
    },
    async authorizeDisclosureRead(params): Promise<DisclosureAuthorizationDecision> {
      if (!uuidSchema.safeParse(params.disclosureId).success) {
        return { authorized: false, reasonCode: "DISCLOSURE_NOT_FOUND" };
      }
      const disclosure = await repository.getById(params.disclosureId);
      return evaluateDisclosureGrantAccess({
        disclosure,
        employerUserId: params.employerUserId,
        now: params.now ?? clock(),
      });
    },
  };
}

export function createDenyAllDisclosureAuthorization(): DisclosureAuthorizationPort {
  return {
    async authorizeProofAccess(): Promise<DisclosureAuthorizationDecision> {
      return { authorized: false, reasonCode: "DISCLOSURE_NOT_FOUND" };
    },
    async authorizeDisclosureRead(): Promise<DisclosureAuthorizationDecision> {
      return { authorized: false, reasonCode: "DISCLOSURE_NOT_FOUND" };
    },
  };
}
