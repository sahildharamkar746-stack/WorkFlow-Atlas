import type { EvidenceEvent, EvidenceStatus, SentinelResult, ValidationResult } from "@/types/evidence";

export const demoProfile = {
  name: "Maya Chen",
  initials: "MC",
  role: "Product engineering candidate",
  organization: "Northstar Institute of Technology",
  location: "Toronto, Canada",
  updatedAt: "April 20, 2027",
};

export const demoEvents: EvidenceEvent[] = [
  {
    id: "evt-0419-01",
    persona: "genuine",
    eventType: "workflow_built",
    title: "Built customer onboarding workflow",
    description: "Connected intake, validation, and CRM handoff steps into one workflow.",
    timestamp: "2027-04-19T14:20:00.000Z",
    durationMinutes: 155,
    source: "synthetic",
    evidenceReference: "DEMO-EV-0419-01",
  },
  {
    id: "evt-0418-02",
    persona: "genuine",
    eventType: "bug_resolved",
    title: "Resolved retry idempotency issue",
    description: "Added a guard for repeated webhook delivery and documented the regression case.",
    timestamp: "2027-04-18T11:05:00.000Z",
    durationMinutes: 80,
    source: "synthetic",
    evidenceReference: "DEMO-EV-0418-02",
  },
  {
    id: "evt-0416-03",
    persona: "genuine",
    eventType: "artifact_produced",
    title: "Created weekly workflow metrics view",
    description: "Prepared a dashboard view for completion time and exception rates.",
    timestamp: "2027-04-16T16:10:00.000Z",
    durationMinutes: 190,
    source: "synthetic",
    evidenceReference: "DEMO-EV-0416-03",
  },
  {
    id: "evt-0415-04",
    persona: "padded",
    eventType: "task_completed",
    title: "Completed multi-step data migration",
    description: "A short completion window was flagged for reviewer context.",
    timestamp: "2027-04-15T09:40:00.000Z",
    durationMinutes: 12,
    source: "synthetic",
    evidenceReference: "DEMO-EV-0415-04",
  },
  {
    id: "evt-0412-05",
    persona: "genuine",
    eventType: "artifact_produced",
    title: "Added data quality checks",
    description: "Introduced validation cases for missing and duplicated source records.",
    timestamp: "2027-04-12T13:30:00.000Z",
    durationMinutes: 105,
    source: "synthetic",
    evidenceReference: "DEMO-EV-0412-05",
  },
];

export const demoValidationByEvent: Record<string, ValidationResult> = {
  "evt-0419-01": { eventId: "evt-0419-01", status: "validated", confidence: 94, reasons: ["Artifact and workflow events align"] },
  "evt-0418-02": { eventId: "evt-0418-02", status: "validated", confidence: 91, reasons: ["Change and regression note align"] },
  "evt-0416-03": { eventId: "evt-0416-03", status: "needs_review", confidence: 67, reasons: ["Output context needs a human review"] },
  "evt-0415-04": { eventId: "evt-0415-04", status: "suspicious", confidence: 42, reasons: ["Duration is unusually short for the described task"] },
  "evt-0412-05": { eventId: "evt-0412-05", status: "validated", confidence: 89, reasons: ["Test artifact and change summary align"] },
};

export const demoSentinel: SentinelResult = {
  persona: "padded",
  status: "needs_review",
  confidence: 67,
  riskFlags: ["One activity has an unusually short duration", "One activity needs reviewer context"],
  requiresHumanReview: true,
};

export const demoSkills = [
  { name: "Workflow design", evidenceCount: 4, strength: 88, category: "Product delivery" },
  { name: "API integration", evidenceCount: 3, strength: 82, category: "Engineering" },
  { name: "Data quality", evidenceCount: 2, strength: 73, category: "Engineering" },
  { name: "Technical documentation", evidenceCount: 2, strength: 69, category: "Collaboration" },
];

export const statusLabel: Record<EvidenceStatus, string> = {
  validated: "Validated · demo",
  suspicious: "Flagged · demo",
  needs_review: "Review needed · demo",
};

export function formatDate(timestamp: string) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(timestamp));
}

export function formatDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  return remaining ? `${hours} hr ${remaining} min` : `${hours} hr`;
}
