import type { EvidenceEvent } from "@/types/evidence";
import type { CreateEvidenceRequest } from "@/types/evidence-api";
import { getSupabaseClient, type EvidenceRow } from "@/lib/supabase/server";

export interface EvidenceRepository {
  create(input: CreateEvidenceRequest): Promise<EvidenceEvent>;
  list(page: { limit: number; offset: number }): Promise<{ data: EvidenceEvent[]; total: number }>;
  get(id: string): Promise<EvidenceEvent | null>;
}

export function toEvidenceEvent(row: EvidenceRow): EvidenceEvent {
  return {
    id: row.id,
    persona: row.persona,
    eventType: row.event_type,
    title: row.title,
    description: row.description,
    timestamp: new Date(row.timestamp).toISOString(),
    durationMinutes: row.duration_minutes,
    source: row.source,
    evidenceReference: row.evidence_reference,
  };
}

export const evidenceRepository: EvidenceRepository = {
  async create(input) {
    const { data, error } = await getSupabaseClient().from("evidence_events").insert({
      persona: input.persona,
      event_type: input.eventType,
      title: input.title,
      description: input.description,
      timestamp: input.timestamp,
      duration_minutes: input.durationMinutes,
      source: input.source,
      evidence_reference: input.evidenceReference,
    }).select().single();
    if (error || !data) throw new Error("Evidence creation failed");
    return toEvidenceEvent(data);
  },
  async list({ limit, offset }) {
    const { data, count, error } = await getSupabaseClient().from("evidence_events")
      .select("*", { count: "exact" })
      .order("timestamp", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error?.code === "PGRST103" && offset > 0) {
      const result = await getSupabaseClient().from("evidence_events")
        .select("*", { count: "exact", head: true });
      if (!result.error && result.count !== null && offset >= result.count) {
        return { data: [], total: result.count };
      }
    }
    if (error || !data || count === null) throw new Error("Evidence listing failed");
    return { data: data.map(toEvidenceEvent), total: count };
  },
  async get(id) {
    const { data, error } = await getSupabaseClient().from("evidence_events")
      .select().eq("id", id).maybeSingle();
    if (error) throw new Error("Evidence retrieval failed");
    return data ? toEvidenceEvent(data) : null;
  },
};
