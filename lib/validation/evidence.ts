import type { EvidenceSubmission, EvidenceValidationResult, ValidationIssue } from "../../types/validation.ts";
import { EVIDENCE_SCHEMA_VERSION } from "../../types/validation.ts";

export const MAX_EVIDENCE_FILE_BYTES = 10 * 1024 * 1024;
export const VALIDATOR_VERSION = "evidence-metadata-v1";
export const ALLOWED_EVIDENCE_CONTENT_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "text/plain",
]);

const EVENT_TYPES = new Set(["task_completed", "workflow_built", "bug_resolved", "artifact_produced"]);
const SOURCES = new Set(["synthetic", "rings"]);
const PERSONAS = new Set(["genuine", "padded", "scripted"]);

const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;

export function validateEvidenceSubmission(input: unknown, now = new Date()): EvidenceValidationResult {
  const issues: ValidationIssue[] = [];
  const body = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const event = body.event && typeof body.event === "object" ? body.event as Record<string, unknown> : {};

  if (!nonEmpty(body.candidateId)) issues.push({ field: "candidateId", code: "required_field", message: "candidateId is required." });

  if (body.schemaVersion !== EVIDENCE_SCHEMA_VERSION) {
    issues.push({ field: "schemaVersion", code: "unsupported_schema_version", message: `schemaVersion must be ${EVIDENCE_SCHEMA_VERSION}.` });
  }

  for (const field of ["id", "title", "description", "timestamp", "evidenceReference"] as const) {
    if (!nonEmpty(event[field])) issues.push({ field: `event.${field}`, code: "required_field", message: `${field} is required.` });
  }
  if (!EVENT_TYPES.has(String(event.eventType))) issues.push({ field: "event.eventType", code: "unsupported_event_type", message: "eventType is not supported." });
  if (!SOURCES.has(String(event.source))) issues.push({ field: "event.source", code: "unsupported_source", message: "source is not supported." });
  if (!PERSONAS.has(String(event.persona))) issues.push({ field: "event.persona", code: "invalid_field", message: "persona is not supported." });
  if (typeof event.durationMinutes !== "number" || !Number.isInteger(event.durationMinutes) || event.durationMinutes < 0) {
    issues.push({ field: "event.durationMinutes", code: "invalid_field", message: "durationMinutes must be a non-negative integer." });
  }
  if (nonEmpty(event.timestamp) && !Number.isFinite(Date.parse(event.timestamp))) {
    issues.push({ field: "event.timestamp", code: "invalid_field", message: "timestamp must be a valid date-time." });
  }

  const file = body.file;
  if (file !== undefined) {
    const metadata = file && typeof file === "object" ? file as Record<string, unknown> : {};
    if (!nonEmpty(metadata.fileName)) issues.push({ field: "file.fileName", code: "required_field", message: "fileName is required when file metadata is provided." });
    if (!nonEmpty(metadata.contentType) || !ALLOWED_EVIDENCE_CONTENT_TYPES.has(String(metadata.contentType).toLowerCase())) {
      issues.push({ field: "file.contentType", code: "unsupported_file_type", message: "File type must be PDF, JPEG, PNG, or plain text." });
    }
    if (typeof metadata.sizeBytes !== "number" || !Number.isInteger(metadata.sizeBytes) || metadata.sizeBytes < 0) {
      issues.push({ field: "file.sizeBytes", code: "invalid_field", message: "sizeBytes must be a non-negative integer." });
    } else if (metadata.sizeBytes > MAX_EVIDENCE_FILE_BYTES) {
      issues.push({ field: "file.sizeBytes", code: "file_too_large", message: "File size must not exceed 10 MiB." });
    }
  }

  const eventId = nonEmpty(event.id) ? event.id : "unknown";
  const evidenceReference = nonEmpty(event.evidenceReference) ? event.evidenceReference : undefined;
  return {
    eventId,
    evidenceReference,
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    validatorVersion: VALIDATOR_VERSION,
    status: issues.length === 0 ? "validated" : "needs_review",
    valid: issues.length === 0,
    issues,
    createdAt: now.toISOString(),
  };
}

export interface ValidationResultRepository {
  save(result: EvidenceValidationResult, submission: unknown): Promise<EvidenceValidationResult>;
}

export class EvidenceValidationService {
  private readonly repository: ValidationResultRepository;
  private readonly clock: () => Date;

  constructor(repository: ValidationResultRepository, clock: () => Date = () => new Date()) {
    this.repository = repository;
    this.clock = clock;
  }

  async validateAndPersist(submission: unknown): Promise<EvidenceValidationResult> {
    const result = validateEvidenceSubmission(submission, this.clock());
    return this.repository.save(result, submission);
  }
}
