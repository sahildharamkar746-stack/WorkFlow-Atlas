import type { ApiErrorCode, ApiErrorIssue, ApiErrorResponse } from "./api-error";
import type { EvidenceEvent } from "./evidence";

export type { ApiErrorCode, ApiErrorIssue, ApiErrorResponse };

export type CreateEvidenceRequest = Omit<EvidenceEvent, "id">;

export type IngestEvidenceRequest = CreateEvidenceRequest & {
  id?: string;
  validationId?: string;
};

export interface EvidenceResponse {
  data: EvidenceEvent;
  idempotentReplay?: boolean;
}

export interface EvidenceListResponse {
  data: EvidenceEvent[];
  pagination: { limit: number; offset: number; total: number };
}

export type EvidenceApiError = ApiErrorResponse;
