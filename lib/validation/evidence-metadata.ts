import { z } from "zod";
import { canonicalizeToUtf8Bytes } from "@/lib/crypto/canonicalize";
import { computeEvidenceDigest } from "@/lib/crypto/hash";
import { normalizeEvidenceEventV1 } from "@/lib/crypto/verify";
import { reconciledEvidenceEventSchema } from "@/lib/contracts/evidence-reconciliation";
import { EVIDENCE_PAYLOAD_SCHEMA_VERSION, MAX_PROOF_PAYLOAD_UTF8_BYTES } from "@/types/crypto";
import type { ValidationIssue, ValidationStatus } from "@/types/validation";

export const METADATA_VALIDATOR_VERSION = "metadata-validator-v1" as const;

export interface UploadedValidationFile {
  fileName: string;
  contentType: string;
  bytes: Uint8Array;
}

export interface MetadataValidationEvaluation {
  status: ValidationStatus;
  valid: boolean;
  issues: ValidationIssue[];
  submittedEventId?: string;
  evidenceReference?: string;
  payloadDigest: string | null;
}

const MILLISECOND_OR_COARSER_OFFSET_ISO =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

function hasUnpairedUtf16Surrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function normalizeOptionalString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) return undefined;
  return trimmed;
}

function mimeBase(contentType: string): string {
  return contentType.split(";")[0]?.trim().toLowerCase() ?? "";
}

function validateUploadedFile(file: UploadedValidationFile): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const baseMime = mimeBase(file.contentType);
  const lowerName = file.fileName.trim().toLowerCase();

  if (file.bytes.byteLength === 0) {
    issues.push({
      field: "file",
      code: "malformed_file",
      message: "Uploaded file must not be empty",
    });
    return issues;
  }

  if (baseMime === "application/pdf") {
    const header = Buffer.from(file.bytes.subarray(0, 5)).toString("ascii");
    if (header !== "%PDF-") {
      issues.push({
        field: "file",
        code: "invalid_file_signature",
        message: "PDF file signature is invalid",
      });
    }
    if (lowerName && !lowerName.endsWith(".pdf")) {
      issues.push({
        field: "file",
        code: "file_extension_mismatch",
        message: "File extension does not match application/pdf",
      });
    }
    return issues;
  }

  if (baseMime === "image/png") {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const matches = sig.every((b, idx) => file.bytes[idx] === b);
    if (!matches) {
      issues.push({
        field: "file",
        code: "invalid_file_signature",
        message: "PNG file signature is invalid",
      });
    }
    if (lowerName && !lowerName.endsWith(".png")) {
      issues.push({
        field: "file",
        code: "file_extension_mismatch",
        message: "File extension does not match image/png",
      });
    }
    return issues;
  }

  if (baseMime === "image/jpeg") {
    if (!(file.bytes[0] === 0xff && file.bytes[1] === 0xd8 && file.bytes[2] === 0xff)) {
      issues.push({
        field: "file",
        code: "invalid_file_signature",
        message: "JPEG file signature is invalid",
      });
    }
    if (lowerName && !lowerName.endsWith(".jpg") && !lowerName.endsWith(".jpeg")) {
      issues.push({
        field: "file",
        code: "file_extension_mismatch",
        message: "File extension does not match image/jpeg",
      });
    }
    return issues;
  }

  if (baseMime === "text/plain" || baseMime === "application/json") {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(file.bytes);
    if (text.trim().length === 0) {
      issues.push({
        field: "file",
        code: "malformed_file",
        message: "Text file contains no readable content",
      });
      return issues;
    }
    if (baseMime === "application/json") {
      try {
        JSON.parse(text);
      } catch {
        issues.push({
          field: "file",
          code: "malformed_file",
          message: "JSON file is malformed",
        });
      }
    }
    return issues;
  }

  issues.push({
    field: "file",
    code: "file_mime_mismatch",
    message: `Unsupported uploaded file media type: ${baseMime || "unknown"}`,
  });
  return issues;
}

export function evaluateEvidenceMetadataSubmission(params: {
  submission: unknown;
  file?: UploadedValidationFile;
}): MetadataValidationEvaluation {
  const issues: ValidationIssue[] = [];
  const raw = params.submission;

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      status: "needs_review",
      valid: false,
      issues: [{ field: "body", code: "invalid_field", message: "Submission must be a JSON object" }],
      payloadDigest: null,
    };
  }

  const envelope = raw as Record<string, unknown>;
  const allowedTopKeys = new Set(["schemaVersion", "candidateId", "event"]);
  for (const key of Object.keys(envelope)) {
    if (!allowedTopKeys.has(key)) {
      issues.push({
        field: key,
        code: "unknown_field",
        message: `Unknown top-level field: ${key}`,
      });
    }
  }

  if (envelope.schemaVersion !== 1) {
    issues.push({
      field: "schemaVersion",
      code: "invalid_schema_version",
      message: "schemaVersion must be 1",
    });
  }

  if (typeof envelope.candidateId !== "string" || !z.uuid().safeParse(envelope.candidateId).success) {
    issues.push({
      field: "candidateId",
      code: "invalid_candidate_id",
      message: "candidateId must be a valid UUID",
    });
  }

  const rawEvent = envelope.event;
  let submittedEventId: string | undefined;
  let evidenceReference: string | undefined;
  let payloadDigest: string | null = null;

  if (!rawEvent || typeof rawEvent !== "object" || Array.isArray(rawEvent)) {
    issues.push({
      field: "event",
      code: "invalid_field",
      message: "event must be an object",
    });
  } else {
    const evtObj = rawEvent as Record<string, unknown>;
    submittedEventId = normalizeOptionalString(evtObj.id, 256);
    evidenceReference = normalizeOptionalString(evtObj.evidenceReference, 2048);

    for (const [k, v] of Object.entries(evtObj)) {
      if (typeof v === "string" && hasUnpairedUtf16Surrogate(v)) {
        issues.push({
          field: `event.${k}`,
          code: "invalid_utf16",
          message: `Field event.${k} contains unpaired UTF-16 surrogates`,
        });
      }
    }

    if (typeof evtObj.timestamp === "string" && !MILLISECOND_OR_COARSER_OFFSET_ISO.test(evtObj.timestamp)) {
      issues.push({
        field: "event.timestamp",
        code: "invalid_timestamp",
        message: "timestamp must be an offset ISO-8601 string with at most millisecond precision",
      });
    }

    const parsedEvent = reconciledEvidenceEventSchema.safeParse(rawEvent);
    if (!parsedEvent.success) {
      for (const issue of parsedEvent.error.issues) {
        const path = issue.path.length > 0 ? `event.${issue.path.join(".")}` : "event";
        const code = issue.code === "unrecognized_keys"
          ? "unknown_field"
          : path === "event.id"
            ? "invalid_event_id"
            : path === "event.timestamp"
              ? "invalid_timestamp"
              : "invalid_field";
        issues.push({ field: path, code, message: issue.message });
      }
    } else if (issues.every((i) => !i.field.startsWith("event"))) {
      try {
        const normalized = normalizeEvidenceEventV1(parsedEvent.data);
        const bytes = canonicalizeToUtf8Bytes(
          {
            evidenceSchemaVersion: EVIDENCE_PAYLOAD_SCHEMA_VERSION,
            events: [normalized],
          },
          { maxBytes: MAX_PROOF_PAYLOAD_UTF8_BYTES },
        );
        payloadDigest = computeEvidenceDigest(bytes);
      } catch {
        issues.push({
          field: "event",
          code: "payload_not_canonicalizable",
          message: "Event payload cannot be canonicalized within bounds",
        });
      }
    }
  }

  if (params.file) {
    issues.push(...validateUploadedFile(params.file));
  }

  const valid = issues.length === 0 && payloadDigest !== null;
  return {
    status: valid ? "validated" : "needs_review",
    valid,
    issues,
    ...(submittedEventId !== undefined ? { submittedEventId } : {}),
    ...(evidenceReference !== undefined ? { evidenceReference } : {}),
    payloadDigest: valid ? payloadDigest : null,
  };
}
