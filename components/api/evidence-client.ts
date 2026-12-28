import type { EvidenceEvent } from "@/types/evidence";
import { parseEvidenceApiError, parseEvidenceListResponse, parseEvidenceResponse } from "./evidence-contracts.ts";

export class EvidenceApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "EvidenceApiClientError";
    this.status = status;
    this.code = code;
  }
}

export interface EvidencePage {
  records: EvidenceEvent[];
  pagination: { limit: number; offset: number; total: number };
}

type Fetcher = typeof fetch;

async function getJson(path: string, fetcher: Fetcher, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(path, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new EvidenceApiClientError(0, "NETWORK_ERROR", "Could not reach the evidence API.");
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const apiError = parseEvidenceApiError(body);
    throw new EvidenceApiClientError(response.status, apiError?.code ?? "HTTP_ERROR", apiError?.message ?? `Evidence API returned HTTP ${response.status}.`);
  }
  return body;
}

export async function listEvidence(options: { limit?: number; offset?: number; signal?: AbortSignal } = {}, fetcher: Fetcher = fetch): Promise<EvidencePage> {
  const limit = options.limit ?? 100;
  const offset = options.offset ?? 0;
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const response = parseEvidenceListResponse(await getJson(`/api/evidence?${query.toString()}`, fetcher, options.signal));
  if (!response) throw new EvidenceApiClientError(502, "INVALID_RESPONSE", "Evidence API returned an unexpected list response.");
  return { records: response.data, pagination: response.pagination };
}

export async function getEvidence(id: string, options: { signal?: AbortSignal } = {}, fetcher: Fetcher = fetch): Promise<EvidenceEvent> {
  const response = parseEvidenceResponse(await getJson(`/api/evidence/${encodeURIComponent(id)}`, fetcher, options.signal));
  if (!response) throw new EvidenceApiClientError(502, "INVALID_RESPONSE", "Evidence API returned an unexpected record response.");
  return response.data;
}

export function evidenceApiReadsEnabled() {
  return process.env.NEXT_PUBLIC_EVIDENCE_API_READS === "true";
}
