import { createRuntimeReviewerHandlers } from "@/lib/reviewer/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return createRuntimeReviewerHandlers().getEvidenceForReview(request, id);
}

export async function POST(_request: Request): Promise<Response> {
  return Response.json(
    { error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed" } },
    { status: 405 },
  );
}

export async function DELETE(_request: Request): Promise<Response> {
  return Response.json(
    { error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed" } },
    { status: 405 },
  );
}
