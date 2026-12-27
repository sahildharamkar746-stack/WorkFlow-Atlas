import type { EvidenceEvent, ValidationResult } from "@/types/evidence";
import { demoEvents, demoSkills, demoValidationByEvent } from "@/components/dashboard/demo-data";

export interface DisclosedActivity {
  event: EvidenceEvent;
  validation: ValidationResult;
}

export interface VerificationViewModel {
  source: "synthetic-demo" | "backend";
  proofId: string;
  overallStatus: "not_run" | "pending" | "verified" | "failed";
  evidenceDigest: string | null;
  merkleRoot: string | null;
  signatureStatus: "not_run" | "pending" | "verified" | "failed";
  integrityStatus: "not_run" | "pending" | "verified" | "failed";
  failureMessage: string | null;
}

// This is a sample of the fields the candidate chose to include in the demo view.
// No organization details or non-selected evidence are included here.
export const disclosedPassportDemo = {
  sourceLabel: "Synthetic disclosed snapshot",
  profile: {
    name: "Maya Chen",
    initials: "MC",
    role: "Product engineering candidate",
    organization: null,
  },
  skills: demoSkills.slice(0, 3).map(({ name, category }) => ({ name, category })),
  activities: demoEvents.slice(0, 3).map((event): DisclosedActivity => ({
    event,
    validation: demoValidationByEvent[event.id],
  })),
};

// A display model only: no proof values or verification result are generated in the frontend.
export const demoVerificationView: VerificationViewModel = {
  source: "synthetic-demo",
  proofId: "DEMO-PROOF-0419-01",
  overallStatus: "not_run",
  evidenceDigest: null,
  merkleRoot: null,
  signatureStatus: "not_run",
  integrityStatus: "not_run",
  failureMessage: null,
};
