import { createEvidenceValidationPostHandler } from "../../../../../lib/validation/http.ts";
import { SupabaseValidationAuthenticator, SupabaseValidationRepository } from "../../../../../lib/validation/supabase.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function environment(): Record<string, string | undefined> {
  return (globalThis as typeof globalThis & { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
}

export async function POST(request: Request): Promise<Response> {
  const env = environment();
  const url = env.SUPABASE_URL;
  const anonKey = env.SUPABASE_ANON_KEY;
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anonKey || !serviceRoleKey) {
    return Response.json({ error: { code: "server_misconfigured", message: "Evidence validation is not configured." } }, { status: 503 });
  }
  const handler = createEvidenceValidationPostHandler(
    new SupabaseValidationAuthenticator(url, anonKey),
    new SupabaseValidationRepository(url, anonKey, serviceRoleKey),
  );
  return handler(request);
}
