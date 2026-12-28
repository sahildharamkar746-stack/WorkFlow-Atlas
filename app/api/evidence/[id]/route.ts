import { createEvidenceHandlers } from "@/lib/evidence/handlers";
import { evidenceRepository } from "@/lib/evidence/repository";

export const dynamic = "force-dynamic";
const handlers = createEvidenceHandlers(evidenceRepository);

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return handlers.get(id);
}
