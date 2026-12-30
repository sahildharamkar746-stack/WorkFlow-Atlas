import { createRuntimeDisclosureHandlers } from "@/lib/disclosure/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return createRuntimeDisclosureHandlers().list(request);
}

export async function POST(request: Request): Promise<Response> {
  return createRuntimeDisclosureHandlers().create(request);
}
