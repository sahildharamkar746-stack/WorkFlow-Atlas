import test from "node:test";
import assert from "node:assert/strict";
import { EvidenceValidationService, MAX_EVIDENCE_FILE_BYTES, validateEvidenceSubmission } from "../lib/validation/evidence.ts";
import { createEvidenceValidationPostHandler } from "../lib/validation/http.ts";

const validSubmission = () => ({
  schemaVersion: 1,
  event: {
    id: "evt-1", persona: "genuine", eventType: "task_completed", title: "Completed review",
    description: "Reviewed and resolved a workflow issue.", timestamp: "2026-12-28T12:00:00.000Z",
    durationMinutes: 25, source: "rings", evidenceReference: "ref-1",
  },
  file: { fileName: "proof.pdf", contentType: "application/pdf", sizeBytes: 1024 },
});

test("accepts a compatible complete evidence submission", () => {
  const result = validateEvidenceSubmission(validSubmission(), new Date("2026-12-28T13:00:00.000Z"));
  assert.equal(result.valid, true);
  assert.equal(result.status, "validated");
  assert.deepEqual(result.issues, []);
});

test("reports missing required metadata and unsupported schema version", () => {
  const result = validateEvidenceSubmission({ schemaVersion: 2, event: { id: "evt-2" } });
  assert.equal(result.valid, false);
  assert.ok(result.issues.some((issue) => issue.field === "schemaVersion"));
  assert.ok(result.issues.some((issue) => issue.field === "event.title" && issue.code === "required_field"));
});

test("rejects unsupported file types and files larger than 10 MiB", () => {
  const submission = validSubmission();
  submission.file.contentType = "application/zip";
  submission.file.sizeBytes = MAX_EVIDENCE_FILE_BYTES + 1;
  const result = validateEvidenceSubmission(submission);
  assert.ok(result.issues.some((issue) => issue.code === "unsupported_file_type"));
  assert.ok(result.issues.some((issue) => issue.code === "file_too_large"));
});

test("persists both passing and failing validation results", async () => {
  const saved = [];
  const service = new EvidenceValidationService({
    async save(result, submission) {
      saved.push({ result, submission });
      return { ...result, id: `validation-${saved.length}` };
    },
  }, () => new Date("2026-12-28T13:00:00.000Z"));

  const good = await service.validateAndPersist(validSubmission());
  const bad = await service.validateAndPersist({ schemaVersion: 1, event: {} });
  assert.equal(good.id, "validation-1");
  assert.equal(bad.id, "validation-2");
  assert.equal(saved.length, 2);
  assert.equal(saved[1].result.valid, false);
});

test("validation endpoint authenticates and returns persisted validation results", async () => {
  let savedUserId = "";
  const handler = createEvidenceValidationPostHandler(
    { async userIdForBearerToken(token) { return token === "ok" ? "user-1" : null; } },
    { async save() { throw new Error("use saveForUser"); }, async saveForUser(userId, result) { savedUserId = userId; return { ...result, id: "validation-1" }; } },
  );
  const denied = await handler(new Request("http://local/api/v1/evidence/validate", { method: "POST", body: JSON.stringify(validSubmission()) }));
  assert.equal(denied.status, 401);
  const accepted = await handler(new Request("http://local/api/v1/evidence/validate", {
    method: "POST", headers: { authorization: "Bearer ok", "content-type": "application/json" }, body: JSON.stringify(validSubmission()),
  }));
  assert.equal(accepted.status, 201);
  assert.equal(savedUserId, "user-1");
  assert.equal((await accepted.json()).valid, true);
});
