import { demoRepository } from "@/demo/demo";
import { demoJson, ensureDemoEnabled, getDemoActorFromRequest } from "@/lib/demo/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const disabled = ensureDemoEnabled();
  if (disabled) return disabled;

  const actor = getDemoActorFromRequest(request);
  if (!actor) return demoJson({ error: { code: "UNAUTHORIZED", message: "Demo sign-in required." } }, 401);
  if (actor.role !== "reviewer") {
    return demoJson({ error: { code: "FORBIDDEN", message: "Reviewer demo role required." } }, 403);
  }

  return demoJson({
    label: "DEMO DATA",
    actor,
    evidence: demoRepository.listAllEvidence(),
    proofs: demoRepository.listAllProofs(),
    candidates: demoRepository.listCandidates(),
    audit: demoRepository.listAuditEvents(),
    publicKey: demoRepository.getPublicKeyInfo(),
  });
}

export async function POST(request: Request): Promise<Response> {
  const disabled = ensureDemoEnabled();
  if (disabled) return disabled;

  const actor = getDemoActorFromRequest(request);
  if (!actor) return demoJson({ error: { code: "UNAUTHORIZED", message: "Demo sign-in required." } }, 401);
  if (actor.role !== "reviewer") {
    return demoJson({ error: { code: "FORBIDDEN", message: "Reviewer demo role required." } }, 403);
  }

  let body: { proofId?: string; simulateTamper?: string };
  try {
    body = (await request.json()) as { proofId?: string; simulateTamper?: string };
  } catch {
    return demoJson({ error: { code: "INVALID_REQUEST", message: "Invalid JSON body." } }, 400);
  }

  try {
    const simulateTamper =
      body.simulateTamper === "payload" || body.simulateTamper === "signature"
        ? body.simulateTamper
        : undefined;
    const verification = await demoRepository.verifyProofForActor({
      actor,
      proofId: String(body.proofId ?? ""),
      simulateTamper,
    });
    return demoJson({ label: "DEMO DATA", verification, audit: demoRepository.listAuditEvents() }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Verification failed.";
    return demoJson({ error: { code: "INVALID_REQUEST", message } }, 400);
  }
}
