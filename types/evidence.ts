
export type Persona =
  | "genuine"
  | "padded"
  | "scripted";

export type EvidenceStatus =
  | "validated"
  | "suspicious"
  | "needs_review";

export interface EvidenceEvent {
  id: string;
  persona: Persona;
  eventType:
    | "task_completed"
    | "workflow_built"
    | "bug_resolved"
    | "artifact_produced";

  title: string;
  description: string;
  timestamp: string;
  durationMinutes: number;
  source: "synthetic" | "rings";
  evidenceReference: string;
}

export interface ValidationResult {
  eventId: string;
  status: EvidenceStatus;
  confidence: number;
  reasons: string[];
}

export interface SentinelResult {
  persona: Persona;
  status: EvidenceStatus;
  confidence: number;
  riskFlags: string[];
  requiresHumanReview: boolean;
}

export interface ProofRecord {
  id: string;
  evidenceIds: string[];
  evidenceHash: string;
  signature: string;
  publicKey: string;
  createdAt: string;
}
