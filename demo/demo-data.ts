import type {
  DemoCandidate,
  DemoDisclosure,
  DemoEmployer,
  DemoEvidence,
  DemoReviewer,
} from "./demo-types";

// All UUIDs below are deterministic fictional RFC 4122 v4 UUIDs scoped to DEMO DATA.
export const DEMO_CANDIDATE_A_ID = "11111111-1111-4111-8111-111111111101";
export const DEMO_CANDIDATE_B_ID = "11111111-1111-4111-8111-111111111102";
export const DEMO_CANDIDATE_C_ID = "11111111-1111-4111-8111-111111111103";

export const DEMO_EMPLOYER_A_ID = "22222222-2222-4222-8222-222222222201";
export const DEMO_EMPLOYER_B_ID = "22222222-2222-4222-8222-222222222202";

export const DEMO_REVIEWER_A_ID = "33333333-3333-4333-8333-333333333301";

export const DEMO_EVIDENCE_1_ID = "44444444-4444-4444-8444-444444444401";
export const DEMO_EVIDENCE_2_ID = "44444444-4444-4444-8444-444444444402";
export const DEMO_EVIDENCE_3_ID = "44444444-4444-4444-8444-444444444403";
export const DEMO_EVIDENCE_4_ID = "44444444-4444-4444-8444-444444444404";

export const DEMO_DISCLOSURE_1_ID = "55555555-5555-4555-8555-555555555501";
export const DEMO_DISCLOSURE_2_ID = "55555555-5555-4555-8555-555555555502";

export const DEMO_CANDIDATES: DemoCandidate[] = [
  {
    id: DEMO_CANDIDATE_A_ID,
    email: "demo.candidate.a@example.com",
    role: "candidate",
    name: "Alice Johnson",
    title: "Staff Software Engineer",
    organization: "Demo Corp Industries",
    bio: "Backend and distributed systems engineer building verifiable evidence pipelines.",
    createdAt: "2026-10-15T10:30:00.000Z",
    _label: "DEMO DATA - synthetic identity",
  },
  {
    id: DEMO_CANDIDATE_B_ID,
    email: "demo.candidate.b@example.com",
    role: "candidate",
    name: "Bob Chen",
    title: "Product Designer & Systems Researcher",
    organization: "InnovateX Labs",
    bio: "Product designer focused on accessible developer workflows and design systems.",
    createdAt: "2026-11-02T14:15:00.000Z",
    _label: "DEMO DATA - synthetic identity",
  },
  {
    id: DEMO_CANDIDATE_C_ID,
    email: "demo.candidate.c@example.com",
    role: "candidate",
    name: "Carol Martinez",
    title: "Security Data Scientist",
    organization: "TechForward Solutions",
    bio: "Applied data scientist specializing in anomaly detection and telemetry integrity.",
    createdAt: "2026-11-18T09:45:00.000Z",
    _label: "DEMO DATA - synthetic identity",
  },
];

export const DEMO_EMPLOYERS: DemoEmployer[] = [
  {
    id: DEMO_EMPLOYER_A_ID,
    email: "demo.employer.a@example.com",
    role: "employer",
    name: "Demo Hiring Corp",
    organization: "Demo Hiring Corp",
    principalId: "org-demo-hiring-001",
    complianceScope: [DEMO_CANDIDATE_A_ID],
    createdAt: "2026-10-10T08:00:00.000Z",
    _label: "DEMO DATA - synthetic organization",
  },
  {
    id: DEMO_EMPLOYER_B_ID,
    email: "demo.employer.b@example.com",
    role: "employer",
    name: "InnovateX Recruiting",
    organization: "InnovateX Recruiting",
    principalId: "org-demo-innovatex-002",
    complianceScope: [DEMO_CANDIDATE_B_ID],
    createdAt: "2026-10-22T16:30:00.000Z",
    _label: "DEMO DATA - synthetic organization",
  },
];

export const DEMO_REVIEWER: DemoReviewer = {
  id: DEMO_REVIEWER_A_ID,
  email: "demo.reviewer@example.com",
  role: "reviewer",
  name: "Jordan Patel",
  organization: "WorkFlow-Atlas Trust & Review (Demo)",
  createdAt: "2026-10-05T08:00:00.000Z",
  _label: "DEMO DATA - synthetic reviewer",
};

export const DEMO_EVIDENCE: DemoEvidence[] = [
  {
    id: DEMO_EVIDENCE_1_ID,
    candidateId: DEMO_CANDIDATE_A_ID,
    persona: "genuine",
    eventType: "artifact_produced",
    title: "Ed25519 Signing Pipeline Implementation",
    description:
      "Implemented RFC 8785 canonical serialization and PureEdDSA Ed25519 proof signing with independent verification.",
    timestamp: "2026-12-10T12:00:00.000Z",
    durationMinutes: 140,
    source: "synthetic",
    evidenceReference: "https://example.invalid/demo/ed25519-pipeline-pr-104",
    validationStatus: "validated",
    validationIssues: [],
    createdAt: "2026-12-10T12:00:00.000Z",
    _label: "DEMO DATA - synthetic evidence record",
    _demoOnly: true,
  },
  {
    id: DEMO_EVIDENCE_2_ID,
    candidateId: DEMO_CANDIDATE_A_ID,
    persona: "genuine",
    eventType: "workflow_built",
    title: "Disclosure-Gated Employer Verification Workflow",
    description:
      "Built candidate-controlled selective disclosure rules ensuring employers only access explicitly shared proofs.",
    timestamp: "2026-12-14T09:30:00.000Z",
    durationMinutes: 95,
    source: "synthetic",
    evidenceReference: "https://example.invalid/demo/disclosure-workflow-pr-118",
    validationStatus: "validated",
    validationIssues: [],
    createdAt: "2026-12-14T09:30:00.000Z",
    _label: "DEMO DATA - synthetic evidence record",
    _demoOnly: true,
  },
  {
    id: DEMO_EVIDENCE_3_ID,
    candidateId: DEMO_CANDIDATE_B_ID,
    persona: "padded",
    eventType: "artifact_produced",
    title: "Design System Accessibility Audit",
    description:
      "Documented contrast ratios, focus states, and touch targets across dashboard components.",
    timestamp: "2026-12-18T14:20:00.000Z",
    durationMinutes: 210,
    source: "synthetic",
    evidenceReference: "https://example.invalid/demo/design-system-audit-doc",
    validationStatus: "needs_review",
    validationIssues: [
      {
        field: "event.durationMinutes",
        code: "context_check",
        message: "Duration is above median for similar artifact reviews; human context recommended.",
      },
    ],
    createdAt: "2026-12-18T14:20:00.000Z",
    _label: "DEMO DATA - synthetic evidence record",
    _demoOnly: true,
  },
  {
    id: DEMO_EVIDENCE_4_ID,
    candidateId: DEMO_CANDIDATE_C_ID,
    persona: "genuine",
    eventType: "bug_resolved",
    title: "Auth Header CORS Preflight Remediation",
    description:
      "Diagnosed and resolved cross-origin preflight rejection affecting browser authentication sessions.",
    timestamp: "2026-12-22T11:10:00.000Z",
    durationMinutes: 65,
    source: "synthetic",
    evidenceReference: "https://example.invalid/demo/cors-auth-fix-pr-142",
    validationStatus: "validated",
    validationIssues: [],
    createdAt: "2026-12-22T11:10:00.000Z",
    _label: "DEMO DATA - synthetic evidence record",
    _demoOnly: true,
  },
];

export const DEMO_DISCLOSURES: DemoDisclosure[] = [
  {
    id: DEMO_DISCLOSURE_1_ID,
    candidateId: DEMO_CANDIDATE_A_ID,
    granteeId: DEMO_EMPLOYER_A_ID,
    evidenceIds: [DEMO_EVIDENCE_1_ID, DEMO_EVIDENCE_2_ID],
    includeCandidateName: true,
    includeOrganization: true,
    status: "active",
    createdAt: "2026-12-20T08:00:00.000Z",
    revokedAt: null,
    _label: "DEMO DATA - synthetic disclosure",
  },
  {
    id: DEMO_DISCLOSURE_2_ID,
    candidateId: DEMO_CANDIDATE_B_ID,
    granteeId: DEMO_EMPLOYER_B_ID,
    evidenceIds: [DEMO_EVIDENCE_3_ID],
    includeCandidateName: true,
    includeOrganization: false,
    status: "active",
    createdAt: "2026-12-24T10:00:00.000Z",
    revokedAt: null,
    _label: "DEMO DATA - synthetic disclosure",
  },
];
