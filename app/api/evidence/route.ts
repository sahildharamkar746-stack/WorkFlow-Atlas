import { createEvidenceHandlers } from "@/lib/evidence/handlers";
import { evidenceRepository } from "@/lib/evidence/repository";

export const dynamic = "force-dynamic";
const handlers = createEvidenceHandlers(evidenceRepository);
export const GET = handlers.list;
export const POST = handlers.create;
