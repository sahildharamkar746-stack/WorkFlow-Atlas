import type { EvidenceEvent, EvidenceStatus } from "./evidence.ts";

export const EVIDENCE_SCHEMA_VERSION = 1 as const;

export interface EvidenceFileMetadata {
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface EvidenceSubmission {
  schemaVersion: number;
  /** In this initial schema, candidateId is the authenticated Supabase user UUID. */
  candidateId: string;
  event: EvidenceEvent;
  file?: EvidenceFileMetadata;
}

export type ValidationIssueCode =
  | "unsupported_schema_version"
  | "required_field"
  | "invalid_field"
  | "unsupported_event_type"
  | "unsupported_source"
  | "unsupported_file_type"
  | "file_too_large";

export interface ValidationIssue {
  field: string;
  code: ValidationIssueCode;
  message: string;
}

export interface EvidenceValidationResult {
  id?: string;
  actorId?: string;
  eventId: string;
  evidenceReference?: string;
  schemaVersion: number;
  validatorVersion: string;
  status: EvidenceStatus;
  valid: boolean;
  issues: ValidationIssue[];
  createdAt: string;
}
