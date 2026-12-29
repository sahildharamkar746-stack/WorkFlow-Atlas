import { z } from "zod";
import { createEvidenceSchema, evidenceIdSchema } from "@/lib/validation/evidence";
import type { EvidenceEvent } from "@/types/evidence";

/**
 * Cross-branch reconciliation schema bridging Member 1's strict EvidenceEvent contract
 * with Member 2's versioned EvidenceSubmission wrapper (schemaVersion + candidateId + event).
 *
 * Known divergence documented with Member 2:
 * - Member 1 requires positive durationMinutes (>= 1), UUID event.id, offset ISO timestamp,
 *   and trimmed bounded text fields (200 / 4000 / 2048).
 * - Member 2's branch validator permits durationMinutes >= 0 and non-UUID event.id strings.
 * - Proof generation requires the strict Member 1 canonical EvidenceEvent contract so RFC 8785
 *   canonicalization and database UUID linkage stay consistent.
 */
export const reconciledEvidenceEventSchema = createEvidenceSchema.extend({
  id: evidenceIdSchema,
}).strict();

export const reconciledSubmissionEnvelopeSchema = z.object({
  schemaVersion: z.literal(1),
  candidateId: evidenceIdSchema,
  event: reconciledEvidenceEventSchema,
}).strict();

export interface ReconciledEvidenceSubmission {
  schemaVersion: 1;
  candidateId: string;
  event: EvidenceEvent;
}

export function normalizeReconciledEvidenceEvent(event: EvidenceEvent): EvidenceEvent {
  const parsed = reconciledEvidenceEventSchema.parse(event);
  return {
    ...parsed,
    timestamp: new Date(parsed.timestamp).toISOString(),
  };
}
