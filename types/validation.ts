import { z } from "zod";

export const validationIssueCodeSchema = z.enum([
  "invalid_schema_version",
  "invalid_candidate_id",
  "invalid_event_id",
  "invalid_field",
  "unknown_field",
  "invalid_timestamp",
  "invalid_utf16",
  "payload_not_canonicalizable",
  "malformed_file",
  "invalid_file_signature",
  "file_mime_mismatch",
  "file_extension_mismatch",
]);

export type ValidationIssueCode = z.infer<typeof validationIssueCodeSchema>;

export const validationIssueSchema = z.object({
  field: z.string().min(1),
  code: validationIssueCodeSchema,
  message: z.string().min(1),
});

export type ValidationIssue = z.infer<typeof validationIssueSchema>;

export type ValidationStatus = "validated" | "needs_review";
export type ValidationSourceOperation = "validate" | "ingest";

export interface EvidenceMetadataValidationResult {
  id: string;
  candidateId: string;
  actorId: string;
  sourceOperation: ValidationSourceOperation;
  submittedEventId?: string;
  resolvedEvidenceId?: string;
  evidenceReference?: string;
  schemaVersion: 1;
  validatorVersion: string;
  status: ValidationStatus;
  valid: boolean;
  issues: ValidationIssue[];
  payloadDigest: string | null;
  requestDigest: string;
  idempotencyKey: string;
  createdAt: string;
}
