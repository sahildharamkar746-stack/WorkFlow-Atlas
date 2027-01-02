import { describe, expect, it, beforeEach } from "vitest";
import {
  DEMO_CANDIDATE_A_ID,
  DEMO_CANDIDATE_B_ID,
  DEMO_EMPLOYER_A_ID,
  DEMO_EVIDENCE_1_ID,
  DEMO_EVIDENCE_3_ID,
  demoRepository,
  initDemoEnvironment,
  resetDemoState,
  validateDemoConfig,
} from "@/demo/demo";
import { DEMO_PROOF_1_ID } from "@/demo/demo-repository";
import {
  generateDemoKeypair,
  getDemoKeyId,
  getDemoPublicKeySpkiPem,
  validateDemoKey,
} from "@/demo/demo-keys";
import { GET as demoSessionGet } from "@/app/api/demo/session/route";
import { GET as demoCandidateGet } from "@/app/api/demo/candidate/route";
import { GET as demoEmployerGet } from "@/app/api/demo/employer/route";
import { GET as demoReviewerGet } from "@/app/api/demo/reviewer/route";
import { GET as evidenceGet, POST as evidencePost } from "@/app/api/evidence/route";

describe("Isolated Demo Environment — Config, Auth, Disclosures & Genuine Ed25519", () => {
  beforeEach(() => {
    resetDemoState();
  });

  describe("Configuration Isolation (fail-closed)", () => {
    it("accepts isolated local URLs", () => {
      const res = validateDemoConfig({ DEMO_SUPABASE_URL: "http://127.0.0.1:59321" });
      expect(res.valid).toBe(true);
      expect(res.errors).toEqual([]);
    });

    it("rejects production supabase.co URLs", () => {
      const res = validateDemoConfig({ NEXT_PUBLIC_SUPABASE_URL: "https://abc123.supabase.co" });
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes("supabase.co"))).toBe(true);
    });

    it("rejects vercel.app hosted URLs", () => {
      const res = validateDemoConfig({ DEMO_SUPABASE_URL: "https://workflow-atlas.vercel.app" });
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes("vercel.app"))).toBe(true);
    });

    it("rejects staging hostnames and VERCEL_ENV=production/preview", () => {
      expect(validateDemoConfig({ DEMO_SUPABASE_URL: "https://staging-api.example.com" }).valid).toBe(false);
      expect(validateDemoConfig({ VERCEL_ENV: "production" }).valid).toBe(false);
      expect(validateDemoConfig({ VERCEL_ENV: "preview" }).valid).toBe(false);
    });

    it("rejects malformed URLs and production/service_role key markers", () => {
      expect(validateDemoConfig({ DEMO_SUPABASE_URL: "not-a-url" }).valid).toBe(false);
      expect(validateDemoConfig({ NEXT_PUBLIC_SUPABASE_ANON_KEY: "service_role_live" }).valid).toBe(false);
    });
  });

  describe("Role Authorization & Disclosure Scoping", () => {
    it("initializes demo environment with a valid runtime Ed25519 key", () => {
      const init = initDemoEnvironment();
      expect(init.configValid).toBe(true);
      expect(init.repository).toBeDefined();
      expect(init.keyId).toMatch(/^demo-ed25519-/);
      expect(validateDemoKey(generateDemoKeypair())).toBe(true);
    });

    it("candidate, employer, and reviewer sign-in return DEMO DATA actors", () => {
      const c = demoRepository.signInCandidate("demo.candidate.a@example.com");
      const e = demoRepository.signInEmployer("demo.employer.a@example.com");
      const r = demoRepository.signInReviewer();
      expect(c?.actor.role).toBe("candidate");
      expect(c?.actor.demo).toBe(true);
      expect(e?.actor.role).toBe("employer");
      expect(e?.actor.userId).toBe(DEMO_EMPLOYER_A_ID);
      expect(r.actor.role).toBe("reviewer");
    });

    it("candidate sees own evidence only", () => {
      const evA = demoRepository.listCandidateEvidence(DEMO_CANDIDATE_A_ID);
      expect(evA.length).toBe(2);
      expect(evA.every((ev) => ev.candidateId === DEMO_CANDIDATE_A_ID)).toBe(true);
      expect(evA.every((ev) => ev._label === "DEMO DATA - synthetic evidence record")).toBe(true);
    });

    it("employer sees only explicitly disclosed evidence and hides undisclosed records", () => {
      const visible = demoRepository.getEmployerVisibleEvidence(DEMO_EMPLOYER_A_ID);
      expect(visible.some((ev) => ev.id === DEMO_EVIDENCE_1_ID)).toBe(true);
      expect(visible.some((ev) => ev.id === DEMO_EVIDENCE_3_ID)).toBe(false);
    });

    it("revoking a disclosure immediately removes employer visibility", () => {
      const disclosures = demoRepository.listCandidateDisclosures(DEMO_CANDIDATE_A_ID);
      demoRepository.revokeDisclosure(DEMO_CANDIDATE_A_ID, disclosures[0].id);
      expect(demoRepository.getEmployerVisibleEvidence(DEMO_EMPLOYER_A_ID)).toEqual([]);
      expect(demoRepository.getEmployerVisibleProofs(DEMO_EMPLOYER_A_ID)).toEqual([]);
    });

    it("prevents candidate from signing another candidate's evidence", () => {
      expect(() =>
        demoRepository.createCandidateProof(DEMO_CANDIDATE_A_ID, [DEMO_EVIDENCE_3_ID]),
      ).toThrow();
    });

    it("enforces unauthorized/wrong-role HTTP checks on demo API routes", async () => {
      expect((await demoCandidateGet(new Request("http://localhost:3000/api/demo/candidate"))).status).toBe(401);
      expect((await demoEmployerGet(new Request("http://localhost:3000/api/demo/employer"))).status).toBe(401);
      expect((await demoReviewerGet(new Request("http://localhost:3000/api/demo/reviewer"))).status).toBe(401);

      const candCookie = `wfa_demo_session=${encodeURIComponent(JSON.stringify({ role: "candidate", userId: DEMO_CANDIDATE_A_ID }))}`;
      expect(
        (await demoEmployerGet(new Request("http://localhost:3000/api/demo/employer", { headers: { cookie: candCookie } }))).status,
      ).toBe(403);
      expect(
        (await demoReviewerGet(new Request("http://localhost:3000/api/demo/reviewer", { headers: { cookie: candCookie } }))).status,
      ).toBe(403);
    });

    it("never leaks private key material in public session response", async () => {
      const res = await demoSessionGet(new Request("http://localhost:3000/api/demo/session"));
      const text = await res.text();
      expect(res.status).toBe(200);
      expect(text).not.toContain("PRIVATE KEY");
      expect(text).not.toContain("privateKeyPem");
      expect(text).toContain(getDemoKeyId());
      expect(JSON.parse(text).publicKey.publicKeySpkiPem).toBe(getDemoPublicKeySpkiPem());
    });

    it("preserves HTTP 503 containment on production /api/evidence routes", async () => {
      expect((await evidenceGet(new Request("http://localhost:3000/api/evidence"))).status).toBe(503);
      expect((await evidencePost(new Request("http://localhost:3000/api/evidence", { method: "POST" }))).status).toBe(503);
    });
  });

  describe("Genuine Ed25519 Signing & Tamper Rejection", () => {
    it("generates genuine 86-char base64url Ed25519 signatures verified independently", async () => {
      const proof = demoRepository.getProof(DEMO_PROOF_1_ID)!;
      expect(proof.signature).toMatch(/^[A-Za-z0-9_-]{86}$/);
      expect(proof.evidenceDigest).toMatch(/^[0-9a-f]{64}$/);
      expect(proof.signedMessageDigest).toMatch(/^[0-9a-f]{64}$/);
      expect(proof.proofArtifactDigest).toMatch(/^[0-9a-f]{64}$/);

      const reviewer = demoRepository.signInReviewer().actor;
      const report = await demoRepository.verifyProofForActor({
        actor: reviewer,
        proofId: proof.id,
      });
      expect(report.verified).toBe(true);
      expect(report.cryptographicValidity).toBe("verified");
      expect(report.assessments.payloadIntegrity).toBe("verified");
      expect(report.assessments.signatureMath).toBe("verified");
      expect(report.assessments.keyTrust).toBe("trusted");
    });

    it("rejects tampered evidence payload", async () => {
      const reviewer = demoRepository.signInReviewer().actor;
      const report = await demoRepository.verifyProofForActor({
        actor: reviewer,
        proofId: DEMO_PROOF_1_ID,
        simulateTamper: "payload",
      });
      expect(report.verified).toBe(false);
      expect(report.cryptographicValidity).toBe("invalid");
    });

    it("rejects corrupted Ed25519 signature", async () => {
      const reviewer = demoRepository.signInReviewer().actor;
      const report = await demoRepository.verifyProofForActor({
        actor: reviewer,
        proofId: DEMO_PROOF_1_ID,
        simulateTamper: "signature",
      });
      expect(report.verified).toBe(false);
      expect(report.cryptographicValidity).toBe("invalid");
    });

    it("allows candidate to submit new evidence, sign it, and verify it", async () => {
      const cand = demoRepository.signInCandidate("demo.candidate.b@example.com")!.actor;
      expect(cand.userId).toBe(DEMO_CANDIDATE_B_ID);
      const ev = demoRepository.submitCandidateEvidence({
        candidateId: cand.userId,
        persona: "genuine",
        eventType: "task_completed",
        title: "Fresh Demo Verification Event",
        description: "End-to-end demo signing test event.",
        durationMinutes: 40,
        source: "synthetic",
        evidenceReference: "https://example.invalid/demo/fresh-event",
      });
      const proof = demoRepository.createCandidateProof(cand.userId, [ev.id]);
      const report = await demoRepository.verifyProofForActor({
        actor: cand,
        proofId: proof.id,
      });
      expect(report.verified).toBe(true);
      expect(report.cryptographicValidity).toBe("verified");
    });

    it("rejects unknown evidence label checks", () => {
      expect(demoRepository.validateEvidenceLabel("missing-id")).toBe(false);
    });
  });
});
