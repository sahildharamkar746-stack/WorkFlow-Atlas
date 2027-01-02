import type { EvidenceEvent } from "@/types/evidence";
import type { DemoEvidence } from "./demo-types";

export function toEvidenceEvent(evidence: DemoEvidence): EvidenceEvent {
  return {
    id: evidence.id,
    persona: evidence.persona,
    eventType: evidence.eventType,
    title: evidence.title,
    description: evidence.description,
    timestamp: evidence.timestamp,
    durationMinutes: evidence.durationMinutes,
    source: evidence.source,
    evidenceReference: evidence.evidenceReference,
  };
}

export function validateEvidenceLabelRecord(evidence: DemoEvidence | undefined): boolean {
  if (!evidence) return false;
  return evidence._label === "DEMO DATA - synthetic evidence record" && evidence._demoOnly === true;
}
