import { createRuntimeProofHandlers } from "@/lib/proof/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return createRuntimeProofHandlers().verifyStandaloneProof(request);
}
