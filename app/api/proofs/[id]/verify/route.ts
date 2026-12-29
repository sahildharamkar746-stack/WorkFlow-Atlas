import { createRuntimeProofHandlers } from "@/lib/proof/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return createRuntimeProofHandlers().verifyStoredProof(request, id);
}
