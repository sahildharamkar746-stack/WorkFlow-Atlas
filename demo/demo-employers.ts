import type {
  DemoCandidate,
  DemoDisclosure,
  DemoEmployer,
  DemoEvidence,
  DemoProofRecord,
} from "./demo-types";

export interface EmployerCandidateSummary {
  candidateId: string;
  name: string | null;
  title: string;
  organization: string | null;
  disclosureIds: string[];
  disclosedEvidenceCount: number;
  activeProofCount: number;
  _label: "DEMO DATA - disclosure-scoped candidate view";
}

export function buildEmployerCandidateSummaries(params: {
  employer: DemoEmployer;
  candidates: DemoCandidate[];
  disclosures: DemoDisclosure[];
  evidence: DemoEvidence[];
  proofs: DemoProofRecord[];
}): EmployerCandidateSummary[] {
  const activeDisclosures = params.disclosures.filter(
    (d) => d.granteeId === params.employer.id && d.status === "active",
  );

  const byCandidate = new Map<string, DemoDisclosure[]>();
  for (const d of activeDisclosures) {
    const list = byCandidate.get(d.candidateId) ?? [];
    list.push(d);
    byCandidate.set(d.candidateId, list);
  }

  const summaries: EmployerCandidateSummary[] = [];
  for (const [candidateId, candDisclosures] of byCandidate.entries()) {
    const candidate = params.candidates.find((c) => c.id === candidateId);
    if (!candidate) continue;

    const evidenceIdSet = new Set<string>();
    let includeName = false;
    let includeOrg = false;
    for (const d of candDisclosures) {
      for (const eid of d.evidenceIds) evidenceIdSet.add(eid);
      if (d.includeCandidateName) includeName = true;
      if (d.includeOrganization) includeOrg = true;
    }

    const activeProofCount = params.proofs.filter(
      (p) =>
        p.candidateId === candidateId &&
        p.status === "active" &&
        p.evidenceIds.some((eid) => evidenceIdSet.has(eid)),
    ).length;

    summaries.push({
      candidateId,
      name: includeName ? candidate.name : null,
      title: candidate.title,
      organization: includeOrg ? candidate.organization : null,
      disclosureIds: candDisclosures.map((d) => d.id),
      disclosedEvidenceCount: params.evidence.filter((e) => evidenceIdSet.has(e.id)).length,
      activeProofCount,
      _label: "DEMO DATA - disclosure-scoped candidate view",
    });
  }

  return summaries;
}
