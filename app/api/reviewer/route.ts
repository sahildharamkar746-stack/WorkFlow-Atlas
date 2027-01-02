import { createRuntimeReviewerHandlers } from "@/lib/reviewer/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return createRuntimeReviewerHandlers().listReviewQueue(request);
}

export async function POST(_request: Request): Promise<Response> {
  return Response.json(
    { error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed" } },
    { status: 405 },
  );
}
