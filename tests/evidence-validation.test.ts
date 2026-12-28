import test from "node:test";
import assert from "node:assert/strict";
import { EvidenceValidationService, MAX_EVIDENCE_FILE_BYTES, validateEvidenceSubmission, validateUploadedEvidenceFile } from "../lib/validation/evidence.ts";
import { createEvidenceValidationPostHandler } from "../lib/validation/http.ts";

const validSubmission = () => ({
  schemaVersion: 1,
  candidateId: "11111111-1111-4111-8111-111111111111",
  event: {
    id: "evt-1", persona: "genuine", eventType: "task_completed", title: "Completed review",
    description: "Reviewed and resolved a workflow issue.", timestamp: "2026-12-28T12:00:00.000Z",
    durationMinutes: 25, source: "rings", evidenceReference: "ref-1",
  },
});

const validPdf = () => ({ fileName: "proof.pdf", contentType: "application/pdf", bytes: new TextEncoder().encode("%PDF-1.7\nbody\n%%EOF") });
const validPngBytes = () => new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10,
  0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 1, 73, 68, 65, 84, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 73, 69, 78, 68, 0, 0, 0, 0,
]);

test("accepts a compatible complete evidence submission", () => {
  const result = validateEvidenceSubmission(validSubmission(), new Date("2026-12-28T13:00:00.000Z"));
  assert.equal(result.valid, true);
  assert.equal(result.status, "validated");
  assert.deepEqual(result.issues, []);
});

test("reports missing required metadata and unsupported schema version", () => {
  const result = validateEvidenceSubmission({ schemaVersion: 2, candidateId: "candidate-1", event: { id: "evt-2" } });
  assert.equal(result.valid, false);
  assert.ok(result.issues.some((issue) => issue.field === "schemaVersion"));
  assert.ok(result.issues.some((issue) => issue.field === "event.title" && issue.code === "required_field"));
});

test("rejects unsupported file types and files larger than 10 MiB", () => {
  const unsupported = validateUploadedEvidenceFile({ fileName: "proof.zip", contentType: "application/zip", bytes: new Uint8Array([1]) });
  const oversized = validateUploadedEvidenceFile({ fileName: "proof.pdf", contentType: "application/pdf", bytes: new Uint8Array(MAX_EVIDENCE_FILE_BYTES + 1) });
  assert.ok(unsupported.some((issue) => issue.code === "unsupported_file_type"));
  assert.ok(oversized.some((issue) => issue.code === "file_too_large"));
});

test("accepts genuine supported files and rejects incorrect signatures, MIME mismatches, and malformed files", () => {
  assert.deepEqual(validateUploadedEvidenceFile(validPdf()), []);
  assert.deepEqual(validateUploadedEvidenceFile({ fileName: "proof.png", contentType: "image/png", bytes: validPngBytes() }), []);
  assert.deepEqual(validateUploadedEvidenceFile({ fileName: "proof.jpg", contentType: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xd9]) }), []);
  assert.deepEqual(validateUploadedEvidenceFile({ fileName: "notes.txt", contentType: "text/plain", bytes: new TextEncoder().encode("plain evidence notes\n") }), []);
  assert.ok(validateUploadedEvidenceFile({ fileName: "proof.pdf", contentType: "application/pdf", bytes: new TextEncoder().encode("not a pdf") }).some((issue) => issue.code === "invalid_file_signature"));
  assert.ok(validateUploadedEvidenceFile({ fileName: "proof.png", contentType: "image/png", bytes: validPdf().bytes }).some((issue) => issue.code === "invalid_file_signature"));
  assert.ok(validateUploadedEvidenceFile({ fileName: "proof.pdf", contentType: "application/pdf", bytes: new TextEncoder().encode("%PDF-1.7\ntruncated") }).some((issue) => issue.code === "malformed_file"));
  assert.ok(validateUploadedEvidenceFile({ fileName: "proof.exe", contentType: "application/pdf", bytes: validPdf().bytes }).some((issue) => issue.code === "file_extension_mismatch"));
  assert.ok(validateUploadedEvidenceFile({ fileName: "proof.png", contentType: "image/png", bytes: validPngBytes().subarray(0, 16) }).some((issue) => issue.code === "malformed_file"));
  assert.ok(validateUploadedEvidenceFile({ fileName: "notes.txt", contentType: "text/plain", bytes: new Uint8Array([0xff, 0xfe]) }).some((issue) => issue.code === "malformed_file"));
});

test("requires actual bytes when a submission supplies file metadata", () => {
  const submission = { ...validSubmission(), file: { fileName: "proof.pdf", contentType: "application/pdf", sizeBytes: 100 } };
  assert.ok(validateEvidenceSubmission(submission).issues.some((issue) => issue.code === "file_bytes_required"));
  assert.equal(validateEvidenceSubmission(submission, new Date(), validPdf()).valid, false);
});

test("rejects malformed field values", () => {
  const submission = validSubmission();
  submission.event.timestamp = "not-a-date";
  submission.event.durationMinutes = -1;
  const result = validateEvidenceSubmission(submission);
  assert.ok(result.issues.some((issue) => issue.field === "event.timestamp" && issue.code === "invalid_field"));
  assert.ok(result.issues.some((issue) => issue.field === "event.durationMinutes" && issue.code === "invalid_field"));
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
    { async principalForBearerToken(token) { return token === "ok" ? { id: "11111111-1111-4111-8111-111111111111", role: "candidate" } : null; } },
    { async save() { throw new Error("use saveForUser"); }, async saveForUser(userId, _key, result) { savedUserId = userId; return { ...result, id: "validation-1" }; } },
  );
  const denied = await handler(new Request("http://local/api/v1/evidence/validate", { method: "POST", headers: { "idempotency-key": "22222222-2222-4222-8222-222222222222" }, body: JSON.stringify(validSubmission()) }));
  assert.equal(denied.status, 401);
  const accepted = await handler(new Request("http://local/api/v1/evidence/validate", {
    method: "POST", headers: { authorization: "Bearer ok", "content-type": "application/json", "idempotency-key": "22222222-2222-4222-8222-222222222222" }, body: JSON.stringify(validSubmission()),
  }));
  assert.equal(accepted.status, 201);
  assert.equal(savedUserId, "11111111-1111-4111-8111-111111111111");
  assert.equal((await accepted.json()).valid, true);
});

test("rejects cross-candidate ownership and duplicate submissions", async () => {
  const handler = createEvidenceValidationPostHandler(
    { async principalForBearerToken() { return { id: "11111111-1111-4111-8111-111111111111", role: "candidate" }; } },
    {
      async save() { throw new Error("use saveForUser"); },
      async saveForUser() { const { DuplicateValidationSubmissionError } = await import("../lib/validation/http.ts"); throw new DuplicateValidationSubmissionError(); },
    },
  );
  const headers = { authorization: "Bearer signed-token", "content-type": "application/json", "idempotency-key": "22222222-2222-4222-8222-222222222222" };
  const crossCandidate = { ...validSubmission(), candidateId: "33333333-3333-4333-8333-333333333333" };
  const forbidden = await handler(new Request("http://local", { method: "POST", headers, body: JSON.stringify(crossCandidate) }));
  assert.equal(forbidden.status, 403);
  const duplicate = await handler(new Request("http://local", { method: "POST", headers, body: JSON.stringify(validSubmission()) }));
  assert.equal(duplicate.status, 409);
});

test("rejects non-candidate roles even with a valid authenticated principal", async () => {
  let persisted = false;
  const handler = createEvidenceValidationPostHandler(
    { async principalForBearerToken() { return { id: "11111111-1111-4111-8111-111111111111", role: "employer" }; } },
    {
      async save() { throw new Error("unused"); },
      async saveForUser() { persisted = true; throw new Error("must not write"); },
    },
  );
  const response = await handler(new Request("http://local", {
    method: "POST",
    headers: { authorization: "Bearer signed-token", "content-type": "application/json", "idempotency-key": "33333333-3333-4333-8333-333333333333" },
    body: JSON.stringify(validSubmission()),
  }));
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, "forbidden_role");
  assert.equal(persisted, false);
});

test("returns a persistence error when storage fails", async () => {
  const handler = createEvidenceValidationPostHandler(
    { async principalForBearerToken() { return { id: "11111111-1111-4111-8111-111111111111", role: "candidate" }; } },
    { async save() { throw new Error("unexpected"); }, async saveForUser() { throw new Error("database down"); } },
  );
  const response = await handler(new Request("http://local", {
    method: "POST",
    headers: { authorization: "Bearer signed-token", "content-type": "application/json", "idempotency-key": "22222222-2222-4222-8222-222222222222" },
    body: JSON.stringify(validSubmission()),
  }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "persistence_failed");
});
