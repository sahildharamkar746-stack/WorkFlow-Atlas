import type { EvidenceEvent } from "./evidence";

export type CreateEvidenceRequest = Omit<EvidenceEvent, "id">;

export interface EvidenceResponse {
  data: EvidenceEvent;
}

export interface EvidenceListResponse {
  data: EvidenceEvent[];
  pagination: { limit: number; offset: number; total: number };
}

export interface EvidenceApiError {
  error: {
    code: "INVALID_REQUEST" | "NOT_FOUND" | "INTERNAL_ERROR";
    message: string;
    issues?: { field: string; message: string }[];
  };
}
