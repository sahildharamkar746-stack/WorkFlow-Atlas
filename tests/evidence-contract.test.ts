import { describe, expect, expectTypeOf, it } from "vitest";
import type { output } from "zod";
import { createEvidenceSchema } from "@/lib/validation/evidence";
import type { CreateEvidenceRequest } from "@/types/evidence-api";

describe("evidence request contract", () => {
  it("keeps the parsed request shape aligned with the shared type", () => {
    expectTypeOf<output<typeof createEvidenceSchema>>().toEqualTypeOf<CreateEvidenceRequest>();
  });

  it("accepts each documented enum value and trims text", () => {
    const base: CreateEvidenceRequest = {
      persona: "genuine", eventType: "task_completed", title: "  Task  ",
      description: "  Completed  ", timestamp: "2026-12-27T12:00:00+02:00",
      durationMinutes: 1, source: "synthetic", evidenceReference: "  sample  ",
    };
    for (const persona of ["genuine", "padded", "scripted"]) {
      for (const eventType of ["task_completed", "workflow_built", "bug_resolved", "artifact_produced"]) {
        for (const source of ["synthetic", "rings"]) {
          const parsed = createEvidenceSchema.parse({ ...base, persona, eventType, source });
          expect(parsed).toMatchObject({ title: "Task", description: "Completed", evidenceReference: "sample" });
        }
      }
    }
  });

  it("rejects values beyond the database integer range and text limits", () => {
    const base: CreateEvidenceRequest = {
      persona: "genuine", eventType: "task_completed", title: "Task", description: "Completed",
      timestamp: "2026-12-27T10:00:00Z", durationMinutes: 1,
      source: "synthetic", evidenceReference: "sample",
    };
    for (const change of [
      { durationMinutes: 2147483648 }, { title: "x".repeat(201) },
      { description: "x".repeat(4001) }, { evidenceReference: "x".repeat(2049) },
    ]) {
      expect(createEvidenceSchema.safeParse({ ...base, ...change }).success).toBe(false);
    }
  });
});
