import { z } from "zod";

export const createEvidenceSchema = z.object({
  persona: z.enum(["genuine", "padded", "scripted"]),
  eventType: z.enum(["task_completed", "workflow_built", "bug_resolved", "artifact_produced"]),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(4000),
  timestamp: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().int().min(1).max(2147483647),
  source: z.enum(["synthetic", "rings"]),
  evidenceReference: z.string().trim().min(1).max(2048),
}).strict();

export const ingestEvidenceSchema = createEvidenceSchema.extend({
  id: z.uuid().optional(),
  validationId: z.uuid().optional(),
}).strict();

const integerParam = (max: number, fallback: string, min: number) =>
  z.string().regex(/^\d+$/).default(fallback).transform(Number)
    .pipe(z.number().int().min(min).max(max));

export const evidenceListQuerySchema = z.object({
  limit: integerParam(100, "50", 1),
  offset: integerParam(Number.MAX_SAFE_INTEGER - 100, "0", 0),
  disclosureId: z.uuid().optional(),
});

export const evidenceIdSchema = z.uuid();
