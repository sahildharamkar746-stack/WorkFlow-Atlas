import { demoRepository } from "@/demo/demo";
import { demoJson, ensureDemoEnabled, getDemoActorFromRequest } from "@/lib/demo/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const disabled = ensureDemoEnabled();
  if (disabled) return disabled;

  const actor = getDemoActorFromRequest(request);
  if (!actor) return demoJson({ error: { code: "UNAUTHORIZED", message: "Demo sign-in required." } }, 401);
  if (actor.role !== "employer") {
    return demoJson({ error: { code: "FORBIDDEN", message: "Employer demo role required." } }, 403);
  }

  const profile = demoRepository.getEmployer(actor.userId);
  const candidates = demoRepository.discoverCandidatesForEmployer(actor.userId);
  const disclosures = demoRepository.getEmployerDisclosures(actor.userId);
  const evidence = demoRepository.getEmployerVisibleEvidence(actor.userId);
  const proofs = demoRepository.getEmployerVisibleProofs(actor.userId);

  return demoJson({
    label: "DEMO DATA",
    actor,
    profile,
    candidates,
    disclosures,
    evidence,
    proofs,
    publicKey: demoRepository.getPublicKeyInfo(),
  });
}

export async function POST(request: Request): Promise<Response> {
  const disabled = ensureDemoEnabled();
  if (disabled) return disabled;

  const actor = getDemoActorFromRequest(request);
  if (!actor) return demoJson({ error: { code: "UNAUTHORIZED", message: "Demo sign-in required." } }, 401);
  if (actor.role !== "employer") {
    return demoJson({ error: { code: "FORBIDDEN", message: "Employer demo role required." } }, 403);
  }

  let body: { proofId?: string };
  try {
    body = (await request.json()) as { proofId?: string };
  } catch {
    return demoJson({ error: { code: "INVALID_REQUEST", message: "Invalid JSON body." } }, 400);
  }

  try {
    const verification = await demoRepository.verifyProofForActor({
      actor,
      proofId: String(body.proofId ?? ""),
    });
    return demoJson({ label: "DEMO DATA", verification }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Verification failed.";
    const status = message.startsWith("FORBIDDEN:") ? 403 : 400;
    return demoJson({ error: { code: status === 403 ? "FORBIDDEN" : "INVALID_REQUEST", message } }, status);
  }
}
