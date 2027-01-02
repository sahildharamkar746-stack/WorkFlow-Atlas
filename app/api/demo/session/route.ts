import { demoRepository } from "@/demo/demo";
import {
  buildDemoClearCookie,
  buildDemoSetCookie,
  demoJson,
  ensureDemoEnabled,
  getDemoActorFromRequest,
} from "@/lib/demo/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const disabled = ensureDemoEnabled();
  if (disabled) return disabled;

  const actor = getDemoActorFromRequest(request);
  const publicKey = demoRepository.getPublicKeyInfo();

  return demoJson({
    demoMode: true,
    label: "DEMO DATA",
    authenticated: Boolean(actor),
    actor,
    publicKey,
    availableRoles: {
      candidates: demoRepository.listCandidates().map((c) => ({
        id: c.id,
        email: c.email,
        name: c.name,
        title: c.title,
        organization: c.organization,
      })),
      employers: demoRepository.listEmployers().map((e) => ({
        id: e.id,
        email: e.email,
        name: e.name,
        organization: e.organization,
      })),
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  const disabled = ensureDemoEnabled();
  if (disabled) return disabled;

  let body: { role?: string; email?: string } = {};
  try {
    body = (await request.json()) as { role?: string; email?: string };
  } catch {
    return demoJson({ error: { code: "INVALID_REQUEST", message: "Invalid JSON body." } }, 400);
  }

  let actor = null;
  if (body.role === "candidate") {
    const email = body.email?.trim() || "demo.candidate.a@example.com";
    actor = demoRepository.signInCandidate(email)?.actor ?? null;
  } else if (body.role === "employer") {
    const email = body.email?.trim() || "demo.employer.a@example.com";
    actor = demoRepository.signInEmployer(email)?.actor ?? null;
  } else if (body.role === "reviewer") {
    actor = demoRepository.signInReviewer().actor;
  } else {
    return demoJson(
      { error: { code: "INVALID_ROLE", message: "Role must be candidate, employer, or reviewer." } },
      400,
    );
  }

  if (!actor) {
    return demoJson({ error: { code: "UNAUTHORIZED", message: "Demo account not found." } }, 401);
  }

  return demoJson(
    { demoMode: true, label: "DEMO DATA", actor, publicKey: demoRepository.getPublicKeyInfo() },
    200,
    { "Set-Cookie": buildDemoSetCookie(actor.role, actor.userId) },
  );
}

export async function DELETE(): Promise<Response> {
  const disabled = ensureDemoEnabled();
  if (disabled) return disabled;
  return demoJson(
    { demoMode: true, label: "DEMO DATA", signedOut: true },
    200,
    { "Set-Cookie": buildDemoClearCookie() },
  );
}
