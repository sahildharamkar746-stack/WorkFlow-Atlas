import type { EvidenceSubmission, EvidenceValidationResult, UploadedEvidenceFile, ValidationIssue } from "../../types/validation.ts";
import { EVIDENCE_SCHEMA_VERSION } from "../../types/validation.ts";

export const MAX_EVIDENCE_FILE_BYTES = 10 * 1024 * 1024;
export const VALIDATOR_VERSION = "evidence-metadata-v2";
export const ALLOWED_EVIDENCE_CONTENT_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "text/plain",
]);

const EVENT_TYPES = new Set(["task_completed", "workflow_built", "bug_resolved", "artifact_produced"]);
const SOURCES = new Set(["synthetic", "rings"]);
const PERSONAS = new Set(["genuine", "padded", "scripted"]);
const MIME_EXTENSIONS: Record<string, Set<string>> = {
  "application/pdf": new Set(["pdf"]),
  "image/jpeg": new Set(["jpg", "jpeg"]),
  "image/png": new Set(["png"]),
  "text/plain": new Set(["txt"]),
};

const nonEmpty = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const mimeBase = (value: string): string => value.split(";", 1)[0].trim().toLowerCase();
const ascii = (value: string): Uint8Array => new TextEncoder().encode(value);
const startsWith = (bytes: Uint8Array, signature: Uint8Array): boolean => signature.every((byte, index) => bytes[index] === byte);
const endsWith = (bytes: Uint8Array, signature: Uint8Array): boolean => signature.every((byte, index) => bytes[bytes.length - signature.length + index] === byte);
const contains = (bytes: Uint8Array, needle: Uint8Array): boolean => {
  for (let offset = 0; offset <= bytes.length - needle.length; offset += 1) {
    if (needle.every((byte, index) => bytes[offset + index] === byte)) return true;
  }
  return false;
};

function add(issues: ValidationIssue[], field: string, code: ValidationIssue["code"], message: string): void {
  issues.push({ field, code, message });
}

function signatureIsValid(contentType: string, bytes: Uint8Array): { valid: boolean; malformed: boolean } {
  if (contentType === "application/pdf") {
    const validHeader = startsWith(bytes, ascii("%PDF-"));
    const tail = bytes.subarray(Math.max(0, bytes.length - 1024));
    return { valid: validHeader && contains(tail, ascii("%%EOF")), malformed: validHeader && !contains(tail, ascii("%%EOF")) };
  }
  if (contentType === "image/jpeg") {
    const validStart = bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const validEnd = bytes.length >= 2 && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
    return { valid: validStart && validEnd, malformed: validStart && !validEnd };
  }
  if (contentType === "image/png") {
    const validPngSignature = startsWith(bytes, new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
    let offset = 8;
    let chunkIndex = 0;
    let hasIhdr = false;
    let hasIdat = false;
    let hasIend = false;
    let malformed = false;
    while (validPngSignature && offset < bytes.length) {
      if (bytes.length - offset < 12) { malformed = true; break; }
      const chunkLength = bytes[offset] * 0x1000000 + bytes[offset + 1] * 0x10000 + bytes[offset + 2] * 0x100 + bytes[offset + 3];
      if (chunkLength > bytes.length - offset - 12) { malformed = true; break; }
      const chunkType = new TextDecoder().decode(bytes.subarray(offset + 4, offset + 8));
      if (chunkIndex === 0 && (chunkType !== "IHDR" || chunkLength !== 13)) malformed = true;
      if (chunkIndex > 0 && chunkType === "IHDR") malformed = true;
      if (chunkType === "IHDR") hasIhdr = true;
      if (chunkType === "IDAT") hasIdat = true;
      offset += chunkLength + 12;
      chunkIndex += 1;
      if (chunkType === "IEND") {
        hasIend = chunkLength === 0 && offset === bytes.length;
        if (!hasIend) malformed = true;
        break;
      }
    }
    const valid = validPngSignature && hasIhdr && hasIdat && hasIend && !malformed;
    return { valid, malformed: validPngSignature && !valid };
  }
  if (contentType === "text/plain") {
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return { valid: text.length > 0 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text), malformed: true };
    } catch {
      return { valid: false, malformed: true };
    }
  }
  return { valid: false, malformed: false };
}

export function validateUploadedEvidenceFile(file: UploadedEvidenceFile, declared: unknown = undefined): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const contentType = mimeBase(file.contentType);
  const byteLength = file.bytes.byteLength;
  if (byteLength > MAX_EVIDENCE_FILE_BYTES) {
    add(issues, "file.sizeBytes", "file_too_large", "File size must not exceed 10 MiB.");
  }
  if (byteLength === 0) add(issues, "file", "malformed_file", "Uploaded file must not be empty.");
  if (!file.fileName || file.fileName.length > 255 || /[\\/\u0000-\u001f\u007f]/u.test(file.fileName) || file.fileName.trim() !== file.fileName) {
    add(issues, "file.fileName", "invalid_file_name", "File name must be a plain file name without path or control characters.");
  }
  if (!ALLOWED_EVIDENCE_CONTENT_TYPES.has(contentType)) {
    add(issues, "file.contentType", "unsupported_file_type", "File type must be PDF, JPEG, PNG, or plain text.");
    return issues;
  }

  const extension = file.fileName.includes(".") ? file.fileName.split(".").pop()?.toLowerCase() ?? "" : "";
  if (!MIME_EXTENSIONS[contentType].has(extension)) {
    add(issues, "file.fileName", "file_extension_mismatch", "File extension does not match the declared MIME type.");
  }
  const signature = signatureIsValid(contentType, file.bytes);
  if (!signature.valid) {
    add(issues, "file", signature.malformed ? "malformed_file" : "invalid_file_signature", signature.malformed ? "File content is truncated or malformed." : "File bytes do not match the declared MIME type.");
  }

  if (declared !== undefined) {
    const metadata = declared && typeof declared === "object" && !Array.isArray(declared)
      ? declared as Record<string, unknown>
      : {};
    if (metadata.fileName !== file.fileName) add(issues, "file.fileName", "invalid_field", "Declared file name does not match the uploaded file.");
    if (typeof metadata.contentType !== "string" || mimeBase(metadata.contentType) !== contentType) {
      add(issues, "file.contentType", "file_mime_mismatch", "Declared MIME type does not match the uploaded file MIME type.");
    }
    if (metadata.sizeBytes !== byteLength) add(issues, "file.sizeBytes", "invalid_field", "Declared file size does not match the uploaded file size.");
  }
  return issues;
}

export function validateEvidenceSubmission(input: unknown, now = new Date(), uploadedFile?: UploadedEvidenceFile): EvidenceValidationResult {
  const issues: ValidationIssue[] = [];
  const body = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const event = body.event && typeof body.event === "object" && !Array.isArray(body.event) ? body.event as Record<string, unknown> : {};

  if (!nonEmpty(body.candidateId)) add(issues, "candidateId", "required_field", "candidateId is required.");
  if (body.schemaVersion !== EVIDENCE_SCHEMA_VERSION) add(issues, "schemaVersion", "unsupported_schema_version", `schemaVersion must be ${EVIDENCE_SCHEMA_VERSION}.`);

  for (const field of ["id", "title", "description", "timestamp", "evidenceReference"] as const) {
    if (!nonEmpty(event[field])) add(issues, `event.${field}`, "required_field", `${field} is required.`);
  }
  if (typeof event.eventType !== "string" || !EVENT_TYPES.has(event.eventType)) {
    add(issues, "event.eventType", "unsupported_event_type", "eventType is not supported.");
  }
  if (typeof event.source !== "string" || !SOURCES.has(event.source)) {
    add(issues, "event.source", "unsupported_source", "source is not supported.");
  }
  if (typeof event.persona !== "string" || !PERSONAS.has(event.persona)) {
    add(issues, "event.persona", "invalid_field", "persona is not supported.");
  }
  if (typeof event.durationMinutes !== "number" || !Number.isInteger(event.durationMinutes) || event.durationMinutes < 0) {
    add(issues, "event.durationMinutes", "invalid_field", "durationMinutes must be a non-negative integer.");
  }
  if (nonEmpty(event.timestamp) && !Number.isFinite(Date.parse(event.timestamp))) {
    add(issues, "event.timestamp", "invalid_field", "timestamp must be a valid date-time.");
  }

  if (uploadedFile) {
    issues.push(...validateUploadedEvidenceFile(uploadedFile, body.file));
  } else if (body.file !== undefined) {
    add(issues, "file", "file_bytes_required", "File metadata cannot be validated without the actual uploaded file bytes.");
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

  async validateAndPersist(submission: unknown, uploadedFile?: UploadedEvidenceFile): Promise<EvidenceValidationResult> {
    const result = validateEvidenceSubmission(submission, this.clock(), uploadedFile);
    return this.repository.save(result, submission);
  }
}
