import { evidenceContainmentResponse } from "@/lib/evidence/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request): Promise<Response> {
  return evidenceContainmentResponse();
}

export async function POST(_request: Request): Promise<Response> {
  return evidenceContainmentResponse();
}
