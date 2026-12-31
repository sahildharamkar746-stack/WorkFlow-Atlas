import type { EvidenceEvent, EvidenceStatus, ValidationResult } from "@/types/evidence";
import { demoEvents, demoValidationByEvent } from "@/components/dashboard/demo-data";

export type LocalReviewDecision = "pending" | "approved" | "rejected";

export interface ReviewCaseDemo {
  id: string;
  candidateName: string;
  event: EvidenceEvent;
  validation: ValidationResult;
  sentinelStatus: EvidenceStatus;
  sentinelFlags: string[];
  reviewReason: string;
}

export const demoReviewCases: ReviewCaseDemo[] = [
  {
    id: "DEMO-REV-0416",
    candidateName: "Maya Chen",
    event: demoEvents[2],
    validation: demoValidationByEvent[demoEvents[2].id],
    sentinelStatus: "needs_review",
    sentinelFlags: ["Output context needs a human review"],
    reviewReason: "The artifact is present, but the supporting context is incomplete in this synthetic record.",
  },
  {
    id: "DEMO-REV-0415",
    candidateName: "Maya Chen",
    event: demoEvents[3],
    validation: demoValidationByEvent[demoEvents[3].id],
    sentinelStatus: "suspicious",
    sentinelFlags: ["Completion duration is unusually short for the described task"],
    reviewReason: "Compare the stated scope with available work context. This signal alone does not establish misconduct.",
  },
];
