import { randomUUID } from "node:crypto";
import { buildSignedDemoProof, verifyDemoProof } from "./demo-candidates";
import {
  DEMO_CANDIDATE_A_ID,
  DEMO_CANDIDATE_B_ID,
  DEMO_CANDIDATE_C_ID,
  DEMO_CANDIDATES,
  DEMO_DISCLOSURES,
  DEMO_EMPLOYERS,
  DEMO_EVIDENCE,
  DEMO_EVIDENCE_1_ID,
  DEMO_EVIDENCE_2_ID,
  DEMO_EVIDENCE_3_ID,
  DEMO_EVIDENCE_4_ID,
  DEMO_REVIEWER,
} from "./demo-data";
import { buildEmployerCandidateSummaries } from "./demo-employers";
import { toEvidenceEvent, validateEvidenceLabelRecord } from "./demo-evidence";
import { getDemoKeyId, getDemoKeyPair, getDemoPublicKeySpkiPem } from "./demo-keys";
import type {
  DemoActor,
  DemoAuditEvent,
  DemoCandidate,
  DemoDisclosure,
  DemoEmployer,
  DemoEvidence,
  DemoProofRecord,
  DemoReviewer,
  DemoRole,
  DemoVerificationReport,
} from "./demo-types";
import type { EvidenceEvent } from "@/types/evidence";

export const DEMO_PROOF_1_ID = "66666666-6666-4666-8666-666666666601";
export const DEMO_PROOF_2_ID = "66666666-6666-4666-8666-666666666602";
export const DEMO_PROOF_3_ID = "66666666-6666-4666-8666-666666666603";

interface DemoState {
  initialized: boolean;
  keyId: string;
  candidates: Map<string, DemoCandidate>;
  employers: Map<string, DemoEmployer>;
  reviewer: DemoReviewer;
  evidence: Map<string, DemoEvidence>;
  disclosures: Map<string, DemoDisclosure>;
  proofs: Map<string, DemoProofRecord>;
  audit: DemoAuditEvent[];
}

type GlobalWithDemoState = typeof globalThis & {
  __wfaDemoState?: DemoState;
};

function createInitialState(): DemoState {
  // Ensure server-side Ed25519 keypair exists before seeding signed proofs.
  const key = getDemoKeyPair();

  const candidates = new Map(DEMO_CANDIDATES.map((c) => [c.id, { ...c }]));
  const employers = new Map(
    DEMO_EMPLOYERS.map((e) => [e.id, { ...e, complianceScope: [...e.complianceScope] }]),
  );
  const evidence = new Map(
    DEMO_EVIDENCE.map((ev) => [ev.id, { ...ev, validationIssues: [...ev.validationIssues] }]),
  );
  const disclosures = new Map(
    DEMO_DISCLOSURES.map((d) => [d.id, { ...d, evidenceIds: [...d.evidenceIds] }]),
  );
  const proofs = new Map<string, DemoProofRecord>();

  // Pre-generate genuine Ed25519 proofs over the synthetic fixtures.
  const ev1 = evidence.get(DEMO_EVIDENCE_1_ID)!;
  const ev2 = evidence.get(DEMO_EVIDENCE_2_ID)!;
  const ev3 = evidence.get(DEMO_EVIDENCE_3_ID)!;
  const ev4 = evidence.get(DEMO_EVIDENCE_4_ID)!;

  const p1 = buildSignedDemoProof({
    proofId: DEMO_PROOF_1_ID,
    candidateId: DEMO_CANDIDATE_A_ID,
    actorId: DEMO_CANDIDATE_A_ID,
    events: [toEvidenceEvent(ev1), toEvidenceEvent(ev2)],
  });
  const p2 = buildSignedDemoProof({
    proofId: DEMO_PROOF_2_ID,
    candidateId: DEMO_CANDIDATE_B_ID,
    actorId: DEMO_CANDIDATE_B_ID,
    events: [toEvidenceEvent(ev3)],
  });
  const p3 = buildSignedDemoProof({
    proofId: DEMO_PROOF_3_ID,
    candidateId: DEMO_CANDIDATE_C_ID,
    actorId: DEMO_CANDIDATE_C_ID,
    events: [toEvidenceEvent(ev4)],
  });
  proofs.set(p1.id, p1);
  proofs.set(p2.id, p2);
  proofs.set(p3.id, p3);

  const audit: DemoAuditEvent[] = [
    {
      id: randomUUID(),
      eventType: "DEMO_PROOF_CREATED",
      actorId: DEMO_CANDIDATE_A_ID,
      actorRole: "candidate",
      targetId: p1.id,
      summary: "Signed bundle proof for Alice Johnson (ev-1, ev-2) with runtime Ed25519 key.",
      timestamp: p1.createdAt,
      _label: "DEMO DATA - synthetic audit event",
    },
    {
      id: randomUUID(),
      eventType: "DEMO_DISCLOSURE_CREATED",
      actorId: DEMO_CANDIDATE_A_ID,
      actorRole: "candidate",
      targetId: DEMO_DISCLOSURES[0].id,
      summary: "Alice Johnson disclosed 2 evidence records to Demo Hiring Corp.",
      timestamp: DEMO_DISCLOSURES[0].createdAt,
      _label: "DEMO DATA - synthetic audit event",
    },
    {
      id: randomUUID(),
      eventType: "DEMO_PROOF_CREATED",
      actorId: DEMO_CANDIDATE_B_ID,
      actorRole: "candidate",
      targetId: p2.id,
      summary: "Signed proof for Bob Chen (Design System Accessibility Audit) with runtime Ed25519 key.",
      timestamp: p2.createdAt,
      _label: "DEMO DATA - synthetic audit event",
    },
    {
      id: randomUUID(),
      eventType: "DEMO_PROOF_CREATED",
      actorId: DEMO_CANDIDATE_C_ID,
      actorRole: "candidate",
      targetId: p3.id,
      summary: "Signed proof for Carol Martinez (Auth Header CORS Preflight Remediation).",
      timestamp: p3.createdAt,
      _label: "DEMO DATA - synthetic audit event",
    },
  ];

  return {
    initialized: true,
    keyId: key.keyId,
    candidates,
    employers,
    reviewer: { ...DEMO_REVIEWER },
    evidence,
    disclosures,
    proofs,
    audit,
  };
}

function getState(): DemoState {
  const g = globalThis as GlobalWithDemoState;
  const currentKeyId = getDemoKeyId();
  if (!g.__wfaDemoState || g.__wfaDemoState.keyId !== currentKeyId) {
    g.__wfaDemoState = createInitialState();
  }
  return g.__wfaDemoState;
}

function pushAudit(
  state: DemoState,
  event: Omit<DemoAuditEvent, "id" | "timestamp" | "_label">,
): void {
  state.audit.unshift({
    id: randomUUID(),
    ...event,
    timestamp: new Date().toISOString(),
    _label: "DEMO DATA - synthetic audit event",
  });
}

export function resetDemoState(): void {
  const g = globalThis as GlobalWithDemoState;
  g.__wfaDemoState = createInitialState();
}

export const demoRepository = {
  getPublicKeyInfo() {
    return {
      keyId: getDemoKeyId(),
      algorithm: "Ed25519" as const,
      format: "spki-pem" as const,
      publicKeySpkiPem: getDemoPublicKeySpkiPem(),
      _label: "DEMO DATA - public verification key only" as const,
    };
  },

  signInCandidate(email: string): { actor: DemoActor; evidence: DemoEvidence[] } | null {
    const state = getState();
    const candidate = Array.from(state.candidates.values()).find(
      (c) => c.email.toLowerCase() === email.toLowerCase(),
    );
    if (!candidate) return null;
    const actor: DemoActor = {
      userId: candidate.id,
      role: "candidate",
      displayName: candidate.name,
      email: candidate.email,
      organization: candidate.organization,
      demo: true,
    };
    pushAudit(state, {
      eventType: "DEMO_SESSION_STARTED",
      actorId: actor.userId,
      actorRole: "candidate",
      summary: `Demo candidate session started for ${candidate.name}.`,
    });
    return { actor, evidence: this.listCandidateEvidence(candidate.id) };
  },

  signInEmployer(email: string): { actor: DemoActor; disclosureAccess: string[] } | null {
    const state = getState();
    const employer = Array.from(state.employers.values()).find(
      (e) => e.email.toLowerCase() === email.toLowerCase(),
    );
    if (!employer) return null;
    const actor: DemoActor = {
      userId: employer.id,
      role: "employer",
      displayName: employer.name,
      email: employer.email,
      organization: employer.organization,
      principalId: employer.principalId,
      demo: true,
    };
    const disclosureAccess = Array.from(state.disclosures.values())
      .filter((d) => d.granteeId === employer.id && d.status === "active")
      .map((d) => d.id);
    pushAudit(state, {
      eventType: "DEMO_SESSION_STARTED",
      actorId: actor.userId,
      actorRole: "employer",
      summary: `Demo employer session started for ${employer.name}.`,
    });
    return { actor, disclosureAccess };
  },

  signInReviewer(): { actor: DemoActor } {
    const state = getState();
    const r = state.reviewer;
    const actor: DemoActor = {
      userId: r.id,
      role: "reviewer",
      displayName: r.name,
      email: r.email,
      organization: r.organization,
      demo: true,
    };
    pushAudit(state, {
      eventType: "DEMO_SESSION_STARTED",
      actorId: actor.userId,
      actorRole: "reviewer",
      summary: `Demo reviewer session started for ${r.name}.`,
    });
    return { actor };
  },

  resolveActor(role: DemoRole, userId?: string): DemoActor | null {
    const state = getState();
    if (role === "candidate") {
      const c = (userId ? state.candidates.get(userId) : undefined) ?? state.candidates.get(DEMO_CANDIDATE_A_ID);
      if (!c) return null;
      return {
        userId: c.id,
        role: "candidate",
        displayName: c.name,
        email: c.email,
        organization: c.organization,
        demo: true,
      };
    }
    if (role === "employer") {
      const e = (userId ? state.employers.get(userId) : undefined) ?? Array.from(state.employers.values())[0];
      if (!e) return null;
      return {
        userId: e.id,
        role: "employer",
        displayName: e.name,
        email: e.email,
        organization: e.organization,
        principalId: e.principalId,
        demo: true,
      };
    }
    const r = state.reviewer;
    return {
      userId: r.id,
      role: "reviewer",
      displayName: r.name,
      email: r.email,
      organization: r.organization,
      demo: true,
    };
  },

  getCandidate(id: string): DemoCandidate | null {
    return getState().candidates.get(id) ?? null;
  },

  listCandidates(): DemoCandidate[] {
    return Array.from(getState().candidates.values());
  },

  getEmployer(id: string): DemoEmployer | null {
    return getState().employers.get(id) ?? null;
  },

  listEmployers(): DemoEmployer[] {
    return Array.from(getState().employers.values());
  },

  getEvidence(id: string): DemoEvidence | null {
    return getState().evidence.get(id) ?? null;
  },

  validateEvidenceLabel(id: string): boolean {
    return validateEvidenceLabelRecord(getState().evidence.get(id));
  },

  listAllEvidence(): DemoEvidence[] {
    return Array.from(getState().evidence.values()).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
  },

  listCandidateEvidence(candidateId: string): DemoEvidence[] {
    return this.listAllEvidence().filter((e) => e.candidateId === candidateId);
  },

  submitCandidateEvidence(params: {
    candidateId: string;
    persona: EvidenceEvent["persona"];
    eventType: EvidenceEvent["eventType"];
    title: string;
    description: string;
    durationMinutes: number;
    source: EvidenceEvent["source"];
    evidenceReference: string;
  }): DemoEvidence {
    const state = getState();
    if (!state.candidates.has(params.candidateId)) {
      throw new Error("Unknown demo candidate.");
    }
    const title = params.title.trim();
    const description = params.description.trim();
    const evidenceReference = params.evidenceReference.trim();
    if (!title || title.length > 200) throw new Error("Title must be between 1 and 200 characters.");
    if (!description || description.length > 4000) throw new Error("Description must be between 1 and 4000 characters.");
    if (!evidenceReference || evidenceReference.length > 2048) throw new Error("Evidence reference is required.");
    if (!Number.isInteger(params.durationMinutes) || params.durationMinutes < 1) {
      throw new Error("Duration must be a positive integer.");
    }

    const now = new Date().toISOString();
    const issues =
      params.persona === "padded" || params.durationMinutes > 180
        ? [
            {
              field: "event.durationMinutes",
              code: "context_check",
              message: "Duration is elevated for this event type; flagged for reviewer context.",
            },
          ]
        : params.persona === "scripted"
          ? [
              {
                field: "event.persona",
                code: "pattern_signal",
                message: "Automated/scripted pattern signal detected; human review recommended.",
              },
            ]
          : [];

    const record: DemoEvidence = {
      id: randomUUID(),
      candidateId: params.candidateId,
      persona: params.persona,
      eventType: params.eventType,
      title,
      description,
      timestamp: now,
      durationMinutes: params.durationMinutes,
      source: params.source,
      evidenceReference,
      validationStatus:
        params.persona === "scripted"
          ? "suspicious"
          : issues.length > 0
            ? "needs_review"
            : "validated",
      validationIssues: issues,
      createdAt: now,
      _label: "DEMO DATA - synthetic evidence record",
      _demoOnly: true,
    };

    state.evidence.set(record.id, record);
    pushAudit(state, {
      eventType: "DEMO_EVIDENCE_SUBMITTED",
      actorId: params.candidateId,
      actorRole: "candidate",
      targetId: record.id,
      summary: `Submitted "${record.title}" (validation: ${record.validationStatus}).`,
    });
    return record;
  },

  listCandidateProofs(candidateId: string): DemoProofRecord[] {
    return Array.from(getState().proofs.values())
      .filter((p) => p.candidateId === candidateId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },

  listAllProofs(): DemoProofRecord[] {
    return Array.from(getState().proofs.values()).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
  },

  getProof(proofId: string): DemoProofRecord | null {
    return getState().proofs.get(proofId) ?? null;
  },

  createCandidateProof(candidateId: string, evidenceIds: string[]): DemoProofRecord {
    const state = getState();
    if (!state.candidates.has(candidateId)) {
      throw new Error("Unknown demo candidate.");
    }
    const uniqueIds = Array.from(new Set(evidenceIds));
    if (uniqueIds.length === 0) {
      throw new Error("Select at least one evidence record to sign.");
    }
    const events: EvidenceEvent[] = [];
    for (const eid of uniqueIds) {
      const ev = state.evidence.get(eid);
      if (!ev || ev.candidateId !== candidateId) {
        throw new Error("All selected evidence records must belong to the signed-in candidate.");
      }
      events.push(toEvidenceEvent(ev));
    }

    const proof = buildSignedDemoProof({
      candidateId,
      actorId: candidateId,
      events,
    });
    state.proofs.set(proof.id, proof);
    pushAudit(state, {
      eventType: "DEMO_PROOF_CREATED",
      actorId: candidateId,
      actorRole: "candidate",
      targetId: proof.id,
      summary: `Generated genuine Ed25519 proof covering ${events.length} evidence record(s).`,
    });
    return proof;
  },

  listCandidateDisclosures(candidateId: string): DemoDisclosure[] {
    return Array.from(getState().disclosures.values())
      .filter((d) => d.candidateId === candidateId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },

  createDisclosure(params: {
    candidateId: string;
    granteeId: string;
    evidenceIds: string[];
    includeCandidateName: boolean;
    includeOrganization: boolean;
  }): DemoDisclosure {
    const state = getState();
    if (!state.candidates.has(params.candidateId)) throw new Error("Unknown demo candidate.");
    const employer = state.employers.get(params.granteeId);
    if (!employer) throw new Error("Unknown demo employer.");
    const uniqueIds = Array.from(new Set(params.evidenceIds));
    if (uniqueIds.length === 0) throw new Error("Select at least one evidence record to disclose.");
    for (const eid of uniqueIds) {
      const ev = state.evidence.get(eid);
      if (!ev || ev.candidateId !== params.candidateId) {
        throw new Error("Disclosed evidence must belong to the candidate.");
      }
    }
    const record: DemoDisclosure = {
      id: randomUUID(),
      candidateId: params.candidateId,
      granteeId: employer.id,
      evidenceIds: uniqueIds,
      includeCandidateName: params.includeCandidateName,
      includeOrganization: params.includeOrganization,
      status: "active",
      createdAt: new Date().toISOString(),
      revokedAt: null,
      _label: "DEMO DATA - synthetic disclosure",
    };
    state.disclosures.set(record.id, record);
    pushAudit(state, {
      eventType: "DEMO_DISCLOSURE_CREATED",
      actorId: params.candidateId,
      actorRole: "candidate",
      targetId: record.id,
      summary: `Disclosed ${uniqueIds.length} record(s) to ${employer.name}.`,
    });
    return record;
  },

  revokeDisclosure(candidateId: string, disclosureId: string): DemoDisclosure {
    const state = getState();
    const record = state.disclosures.get(disclosureId);
    if (!record || record.candidateId !== candidateId) {
      throw new Error("Disclosure not found for this candidate.");
    }
    if (record.status === "revoked") return record;
    const updated: DemoDisclosure = {
      ...record,
      status: "revoked",
      revokedAt: new Date().toISOString(),
    };
    state.disclosures.set(updated.id, updated);
    pushAudit(state, {
      eventType: "DEMO_DISCLOSURE_REVOKED",
      actorId: candidateId,
      actorRole: "candidate",
      targetId: updated.id,
      summary: `Revoked disclosure ${updated.id}.`,
    });
    return updated;
  },

  getEmployerDisclosures(employerId: string): DemoDisclosure[] {
    return Array.from(getState().disclosures.values())
      .filter((d) => d.granteeId === employerId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  },

  getEmployerVisibleEvidence(employerId: string): DemoEvidence[] {
    const active = this.getEmployerDisclosures(employerId).filter((d) => d.status === "active");
    const allowedIds = new Set<string>();
    for (const d of active) {
      for (const eid of d.evidenceIds) allowedIds.add(eid);
    }
    return this.listAllEvidence().filter((e) => allowedIds.has(e.id));
  },

  getEmployerVisibleProofs(employerId: string): DemoProofRecord[] {
    const active = this.getEmployerDisclosures(employerId).filter((d) => d.status === "active");
    const allowedEvidenceIds = new Set<string>();
    for (const d of active) {
      for (const eid of d.evidenceIds) allowedEvidenceIds.add(eid);
    }
    return this.listAllProofs().filter((p) =>
      p.evidenceIds.some((eid) => allowedEvidenceIds.has(eid)),
    );
  },

  discoverCandidatesForEmployer(employerId: string) {
    const state = getState();
    const employer = state.employers.get(employerId);
    if (!employer) return [];
    return buildEmployerCandidateSummaries({
      employer,
      candidates: Array.from(state.candidates.values()),
      disclosures: Array.from(state.disclosures.values()),
      evidence: Array.from(state.evidence.values()),
      proofs: Array.from(state.proofs.values()),
    });
  },

  listAuditEvents(): DemoAuditEvent[] {
    return [...getState().audit];
  },

  async verifyProofForActor(params: {
    actor: DemoActor;
    proofId: string;
    simulateTamper?: "payload" | "signature";
  }): Promise<DemoVerificationReport> {
    const state = getState();
    const proof = state.proofs.get(params.proofId);
    if (!proof) {
      throw new Error("Proof not found.");
    }

    if (params.actor.role === "candidate" && proof.candidateId !== params.actor.userId) {
      throw new Error("FORBIDDEN: Candidate cannot verify another candidate's proof.");
    }
    if (params.actor.role === "employer") {
      const visible = this.getEmployerVisibleProofs(params.actor.userId).some(
        (p) => p.id === proof.id,
      );
      if (!visible) {
        throw new Error("FORBIDDEN: Employer does not have an active disclosure for this proof.");
      }
    }

    let overrideEvents: EvidenceEvent[] | undefined;
    let overrideSignature: string | undefined;

    if (params.simulateTamper === "payload") {
      overrideEvents = proof.events.map((ev, idx) =>
        idx === 0 ? { ...ev, title: `${ev.title} [TAMPERED]` } : ev,
      );
    } else if (params.simulateTamper === "signature") {
      const raw = Buffer.from(proof.signature, "base64url");
      raw[0] = raw[0] ^ 0xff;
      overrideSignature = raw.toString("base64url");
    }

    const report = await verifyDemoProof(proof, {
      overrideEvents,
      overrideSignature,
    });

    pushAudit(state, {
      eventType: report.verified ? "DEMO_PROOF_VERIFIED" : "DEMO_PROOF_VERIFICATION_FAILED",
      actorId: params.actor.userId,
      actorRole: params.actor.role,
      targetId: proof.id,
      summary: params.simulateTamper
        ? `Tamper check (${params.simulateTamper}) rejected: ${report.errorCode ?? report.cryptographicValidity}.`
        : report.verified
          ? `Independent Ed25519 verification passed (${report.keyId}).`
          : `Verification failed: ${report.errorCode ?? report.cryptographicValidity}.`,
    });

    return report;
  },
};
