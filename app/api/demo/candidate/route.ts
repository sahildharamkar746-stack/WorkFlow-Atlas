import { demoRepository } from "@/demo/demo";
import { demoJson, ensureDemoEnabled, getDemoActorFromRequest } from "@/lib/demo/session";
import type { EvidenceEvent } from "@/types/evidence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const disabled = ensureDemoEnabled();
  if (disabled) return disabled;

  const actor = getDemoActorFromRequest(request);
  if (!actor) return demoJson({ error: { code: "UNAUTHORIZED", message: "Demo sign-in required." } }, 401);
  if (actor.role !== "candidate") {
    return demoJson({ error: { code: "FORBIDDEN", message: "Candidate demo role required." } }, 403);
  }

  const profile = demoRepository.getCandidate(actor.userId);
  const evidence = demoRepository.listCandidateEvidence(actor.userId);
  const proofs = demoRepository.listCandidateProofs(actor.userId);
  const disclosures = demoRepository.listCandidateDisclosures(actor.userId);
  const employers = demoRepository.listEmployers();

  return demoJson({
    label: "DEMO DATA",
    actor,
    profile,
    evidence,
    proofs,
    disclosures,
    employers,
    publicKey: demoRepository.getPublicKeyInfo(),
  });
}

export async function POST(request: Request): Promise<Response> {
  const disabled = ensureDemoEnabled();
  if (disabled) return disabled;

  const actor = getDemoActorFromRequest(request);
  if (!actor) return demoJson({ error: { code: "UNAUTHORIZED", message: "Demo sign-in required." } }, 401);
  if (actor.role !== "candidate") {
    return demoJson({ error: { code: "FORBIDDEN", message: "Candidate demo role required." } }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return demoJson({ error: { code: "INVALID_REQUEST", message: "Invalid JSON body." } }, 400);
  }

  try {
    const action = body.action;
    if (action === "submit_evidence") {
      const record = demoRepository.submitCandidateEvidence({
        candidateId: actor.userId,
        persona: (body.persona as EvidenceEvent["persona"]) || "genuine",
        eventType: (body.eventType as EvidenceEvent["eventType"]) || "task_completed",
        title: String(body.title ?? ""),
        description: String(body.description ?? ""),
        durationMinutes: Number(body.durationMinutes ?? 0),
        source: (body.source as EvidenceEvent["source"]) || "synthetic",
        evidenceReference: String(body.evidenceReference ?? ""),
      });
      return demoJson({ label: "DEMO DATA", evidence: record }, 201);
    }

    if (action === "create_proof") {
      const ids = Array.isArray(body.evidenceIds)
        ? body.evidenceIds.filter((v): v is string => typeof v === "string")
        : [];
      const proof = demoRepository.createCandidateProof(actor.userId, ids);
      return demoJson({ label: "DEMO DATA", proof }, 201);
    }

    if (action === "verify_proof") {
      const proofId = String(body.proofId ?? "");
      const simulateTamper =
        body.simulateTamper === "payload" || body.simulateTamper === "signature"
          ? body.simulateTamper
          : undefined;
      const report = await demoRepository.verifyProofForActor({
        actor,
        proofId,
        simulateTamper,
      });
      return demoJson({ label: "DEMO DATA", verification: report }, 200);
    }

    if (action === "create_disclosure") {
      const ids = Array.isArray(body.evidenceIds)
        ? body.evidenceIds.filter((v): v is string => typeof v === "string")
        : [];
      const disclosure = demoRepository.createDisclosure({
        candidateId: actor.userId,
        granteeId: String(body.granteeId ?? ""),
        evidenceIds: ids,
        includeCandidateName: Boolean(body.includeCandidateName),
        includeOrganization: Boolean(body.includeOrganization),
      });
      return demoJson({ label: "DEMO DATA", disclosure }, 201);
    }

    if (action === "revoke_disclosure") {
      const disclosure = demoRepository.revokeDisclosure(
        actor.userId,
        String(body.disclosureId ?? ""),
      );
      return demoJson({ label: "DEMO DATA", disclosure }, 200);
    }

    return demoJson({ error: { code: "INVALID_ACTION", message: "Unsupported candidate action." } }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Operation failed.";
    const status = message.startsWith("FORBIDDEN:") ? 403 : 400;
    return demoJson({ error: { code: status === 403 ? "FORBIDDEN" : "INVALID_REQUEST", message } }, status);
  }
}
