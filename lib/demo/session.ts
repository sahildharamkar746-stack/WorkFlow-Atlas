import { demoRepository, validateDemoConfig } from "@/demo/demo";
import type { DemoActor, DemoRole } from "@/demo/demo-types";

export const DEMO_SESSION_COOKIE = "wfa_demo_session";

export function parseDemoCookie(request: Request): { role: DemoRole; userId: string } | null {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const match = cookieHeader
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${DEMO_SESSION_COOKIE}=`));
  if (!match) return null;
  try {
    const raw = decodeURIComponent(match.slice(DEMO_SESSION_COOKIE.length + 1));
    const parsed = JSON.parse(raw) as { role?: string; userId?: string };
    if (
      (parsed.role === "candidate" ||
        parsed.role === "employer" ||
        parsed.role === "reviewer") &&
      typeof parsed.userId === "string" &&
      parsed.userId.length > 0
    ) {
      return { role: parsed.role, userId: parsed.userId };
    }
  } catch {
    return null;
  }
  return null;
}

export function ensureDemoEnabled(): Response | null {
  const validation = validateDemoConfig();
  if (!validation.valid) {
    return Response.json(
      {
        error: {
          code: "DEMO_UNAVAILABLE",
          message: `Demo environment disabled (fail-closed): ${validation.errors.join(" ")}`,
        },
      },
      { status: 503, headers: { "X-WorkFlow-Atlas-Demo": "true" } },
    );
  }
  return null;
}

export function getDemoActorFromRequest(request: Request): DemoActor | null {
  const parsed = parseDemoCookie(request);
  if (!parsed) return null;
  return demoRepository.resolveActor(parsed.role, parsed.userId);
}

export function demoJson(body: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  return Response.json(body, {
    status,
    headers: {
      "X-WorkFlow-Atlas-Demo": "true",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export function buildDemoSetCookie(role: DemoRole, userId: string): string {
  const value = encodeURIComponent(JSON.stringify({ role, userId }));
  return `${DEMO_SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`;
}

export function buildDemoClearCookie(): string {
  return `${DEMO_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
