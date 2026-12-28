import type { EvidenceEvent } from "@/types/evidence";

// Mirrors Member 1's evidence API contract inspected on feature/crypto-integration.
export interface EvidenceListResponse {
  data: EvidenceEvent[];
  pagination: { limit: number; offset: number; total: number };
}

export interface EvidenceResponse {
  data: EvidenceEvent;
}

export interface EvidenceApiErrorResponse {
  error: {
    code: "INVALID_REQUEST" | "NOT_FOUND" | "INTERNAL_ERROR";
    message: string;
    issues?: { field: string; message: string }[];
  };
}

const personas = new Set(["genuine", "padded", "scripted"]);
const eventTypes = new Set(["task_completed", "workflow_built", "bug_resolved", "artifact_produced"]);
const sources = new Set(["synthetic", "rings"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isEvidenceEvent(value: unknown): value is EvidenceEvent {
  if (!isRecord(value)) return false;
  return typeof value.id === "string"
    && personas.has(String(value.persona))
    && eventTypes.has(String(value.eventType))
    && typeof value.title === "string"
    && typeof value.description === "string"
    && typeof value.timestamp === "string"
    && Number.isFinite(Date.parse(value.timestamp))
    && typeof value.durationMinutes === "number"
    && Number.isInteger(value.durationMinutes)
    && sources.has(String(value.source))
    && typeof value.evidenceReference === "string";
}

export function parseEvidenceListResponse(value: unknown): EvidenceListResponse | null {
  if (!isRecord(value) || !Array.isArray(value.data) || !isRecord(value.pagination)) return null;
  const { limit, offset, total } = value.pagination;
  if (![limit, offset, total].every((item) => typeof item === "number" && Number.isInteger(item) && item >= 0)) return null;
  if (!value.data.every(isEvidenceEvent)) return null;
  return value as unknown as EvidenceListResponse;
}

export function parseEvidenceResponse(value: unknown): EvidenceResponse | null {
  if (!isRecord(value) || !isEvidenceEvent(value.data)) return null;
  return value as unknown as EvidenceResponse;
}

export function parseEvidenceApiError(value: unknown): EvidenceApiErrorResponse["error"] | null {
  if (!isRecord(value) || !isRecord(value.error)) return null;
  const { code, message, issues } = value.error;
  if ((code !== "INVALID_REQUEST" && code !== "NOT_FOUND" && code !== "INTERNAL_ERROR") || typeof message !== "string") return null;
  if (issues !== undefined && (!Array.isArray(issues) || !issues.every((issue) => isRecord(issue) && typeof issue.field === "string" && typeof issue.message === "string"))) return null;
  return value.error as EvidenceApiErrorResponse["error"];
}
