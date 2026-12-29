import { createRuntimeProofHandlers } from "@/lib/proof/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ keyId: string }> },
): Promise<Response> {
  const { keyId } = await context.params;
  return createRuntimeProofHandlers().getPublicKey(keyId);
}
