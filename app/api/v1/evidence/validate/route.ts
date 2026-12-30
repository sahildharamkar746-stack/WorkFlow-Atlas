import { createRuntimeMetadataValidationHandlers } from "@/lib/validation/metadata-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return createRuntimeMetadataValidationHandlers().validate(request);
}
