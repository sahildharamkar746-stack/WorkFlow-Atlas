import { evidenceContainmentResponse } from "@/lib/evidence/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  _context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return evidenceContainmentResponse();
}
