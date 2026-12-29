import { randomUUID } from "node:crypto";
import type {
  CreateProofAuditEventInput,
  ProofAuditEvent,
  SafeAuditMetadataValue,
} from "@/types/audit";

const FORBIDDEN_METADATA_KEY_PATTERN = /(private|secret|token|password|passwd|apikey|service_role|pem)/i;
const FORBIDDEN_PEM_MARKER_PATTERN = /-----\s*BEGIN\b/i;

export interface AuditRepository {
  record(input: CreateProofAuditEventInput): Promise<ProofAuditEvent>;
  listByProofId(proofId: string): Promise<ProofAuditEvent[]>;
  listByActorId(actorId: string, page?: { limit: number; offset: number }): Promise<ProofAuditEvent[]>;
}

export function sanitizeAuditMetadata(
  metadata: Record<string, SafeAuditMetadataValue> | undefined,
): Record<string, SafeAuditMetadataValue> | undefined {
  if (!metadata) return undefined;
  const sanitized: Record<string, SafeAuditMetadataValue> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (FORBIDDEN_METADATA_KEY_PATTERN.test(key)) {
      continue;
    }
    if (typeof value === "string") {
      if (FORBIDDEN_PEM_MARKER_PATTERN.test(value)) {
        sanitized[key] = "[REDACTED]";
      } else {
        sanitized[key] = value.slice(0, 512);
      }
    } else if (typeof value === "number" && Number.isFinite(value)) {
      sanitized[key] = value;
    } else if (typeof value === "boolean") {
      sanitized[key] = value;
    }
  }
  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

export function buildSafeAuditEvent(
  input: CreateProofAuditEventInput,
  clock: () => Date = () => new Date(),
  idGenerator: () => string = () => randomUUID(),
): ProofAuditEvent {
  const occurredAt = input.occurredAt ?? clock().toISOString();
  const safeMetadata = sanitizeAuditMetadata(input.metadata);
  return {
    id: idGenerator(),
    eventType: input.eventType,
    actorId: input.actorId,
    actorRole: input.actorRole,
    ...(input.proofId !== undefined ? { proofId: input.proofId } : {}),
    ...(input.candidateId !== undefined ? { candidateId: input.candidateId } : {}),
    ...(input.disclosureId !== undefined ? { disclosureId: input.disclosureId } : {}),
    ...(input.keyId !== undefined ? { keyId: input.keyId } : {}),
    ...(input.verificationContext !== undefined ? { verificationContext: input.verificationContext } : {}),
    ...(input.verificationStatus !== undefined ? { verificationStatus: input.verificationStatus } : {}),
    ...(input.errorCode !== undefined ? { errorCode: input.errorCode } : {}),
    evidenceIds: [...input.evidenceIds],
    ...(input.evidenceDigest !== undefined ? { evidenceDigest: input.evidenceDigest } : {}),
    ...(input.signedMessageDigest !== undefined ? { signedMessageDigest: input.signedMessageDigest } : {}),
    ...(input.proofArtifactDigest !== undefined ? { proofArtifactDigest: input.proofArtifactDigest } : {}),
    ...(input.trustedAnchorRecordedAt !== undefined ? { trustedAnchorRecordedAt: input.trustedAnchorRecordedAt } : {}),
    occurredAt,
    ...(safeMetadata !== undefined ? { metadata: safeMetadata } : {}),
  };
}

export class InMemoryAuditRepository implements AuditRepository {
  private readonly events: ProofAuditEvent[] = [];
  private readonly clock: () => Date;

  constructor(clock: () => Date = () => new Date()) {
    this.clock = clock;
  }

  async record(input: CreateProofAuditEventInput): Promise<ProofAuditEvent> {
    const event = buildSafeAuditEvent(input, this.clock);
    this.events.push(event);
    return { ...event, evidenceIds: [...event.evidenceIds] };
  }

  async listByProofId(proofId: string): Promise<ProofAuditEvent[]> {
    return this.events
      .filter((event) => event.proofId === proofId)
      .map((event) => ({ ...event, evidenceIds: [...event.evidenceIds] }));
  }

  async listByActorId(
    actorId: string,
    page: { limit: number; offset: number } = { limit: 50, offset: 0 },
  ): Promise<ProofAuditEvent[]> {
    return this.events
      .filter((event) => event.actorId === actorId)
      .slice(page.offset, page.offset + page.limit)
      .map((event) => ({ ...event, evidenceIds: [...event.evidenceIds] }));
  }

  allEvents(): ProofAuditEvent[] {
    return this.events.map((event) => ({ ...event, evidenceIds: [...event.evidenceIds] }));
  }
}
