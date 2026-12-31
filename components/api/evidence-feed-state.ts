import type { EvidenceEvent } from "@/types/evidence";

export type EvidenceFeedPhase = "demo" | "loading" | "live" | "empty" | "error";

export interface EvidenceFeedState {
  phase: EvidenceFeedPhase;
  records: EvidenceEvent[];
  total: number;
  message?: string;
}

export function loadingEvidenceFeed(): EvidenceFeedState {
  return { phase: "loading", records: [], total: 0 };
}

export function resolvedEvidenceFeed(records: EvidenceEvent[], total: number): EvidenceFeedState {
  return { phase: records.length === 0 ? "empty" : "live", records, total };
}

export function fallbackEvidenceFeed(
  records: EvidenceEvent[],
  phase: "demo" | "error",
  message?: string,
): EvidenceFeedState {
  return { phase, records, total: records.length, message };
}
