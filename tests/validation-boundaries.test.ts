import test from "node:test";
import assert from "node:assert/strict";
import { MAX_EVIDENCE_FILE_BYTES, VALIDATOR_VERSION, validateEvidenceSubmission, validateUploadedEvidenceFile } from "../lib/validation/evidence.ts";

const VALID_CANDIDATE_ID = "11111111-1111-4111-8111-111111111111";
const FIXED_NOW = new Date("2026-12-28T13:00:00.000Z");

const baseEvent = (overrides: Record<string, unknown> = {}) => ({
  id: "evt-boundary-1",
  persona: "genuine",
  eventType: "task_completed",
  title: "Boundary test review",
  description: "Reviewed boundary test conditions.",
  timestamp: "2026-12-28T12:00:00.000Z",
  durationMinutes: 15,
  source: "rings",
  evidenceReference: "ref-boundary-1",
  ...overrides,
});

const baseSubmission = (overrides: Record<string, unknown> = {}, eventOverrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  candidateId: VALID_CANDIDATE_ID,
  event: baseEvent(eventOverrides),
  ...overrides,
});

const validPdfBytes = () => new TextEncoder().encode("%PDF-1.7\nbody\n%%EOF");
const validPngBytes = () => new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10,
  0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 1, 73, 68, 65, 84, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 73, 69, 78, 68, 0, 0, 0, 0,
]);

test("input validation: handles missing fields, null values, and non-object roots without throwing", () => {
  for (const root of [null, undefined, "raw-string", 42, true, []]) {
    const result = validateEvidenceSubmission(root, FIXED_NOW);
    assert.equal(result.valid, false);
    assert.equal(result.status, "needs_review");
    assert.equal(result.eventId, "unknown");
    assert.equal(result.evidenceReference, undefined);
    assert.ok(result.issues.some((i) => i.field === "candidateId" && i.code === "required_field"));
    assert.ok(result.issues.some((i) => i.field === "schemaVersion" && i.code === "unsupported_schema_version"));
    assert.ok(result.issues.some((i) => i.field === "event.id" && i.code === "required_field"));
  }

  const nullFields = validateEvidenceSubmission({
    schemaVersion: null,
    candidateId: null,
    event: {
      id: null,
      persona: null,
      eventType: null,
      title: null,
      description: null,
      timestamp: null,
      durationMinutes: null,
      source: null,
      evidenceReference: null,
    },
    file: null,
  }, FIXED_NOW);

  assert.equal(nullFields.valid, false);
  for (const field of [
    "candidateId",
    "schemaVersion",
    "event.id",
    "event.title",
    "event.description",
    "event.timestamp",
    "event.evidenceReference",
    "event.eventType",
    "event.source",
    "event.persona",
    "event.durationMinutes",
    "file",
  ]) {
    assert.ok(nullFields.issues.some((i) => i.field === field), `expected issue for ${field}`);
  }
});

test("input validation: rejects incorrect data types including array-coercion on enum fields", () => {
  const wrongTypes = validateEvidenceSubmission({
    schemaVersion: "1",
    candidateId: 12345,
    event: {
      id: 999,
      persona: ["genuine"],
      eventType: ["task_completed"],
      source: ["rings"],
      title: { text: "title" },
      description: false,
      timestamp: 1798459200000,
      durationMinutes: "25",
      evidenceReference: ["ref"],
    },
  }, FIXED_NOW);

  assert.equal(wrongTypes.valid, false);
  assert.ok(wrongTypes.issues.some((i) => i.field === "schemaVersion" && i.code === "unsupported_schema_version"));
  assert.ok(wrongTypes.issues.some((i) => i.field === "candidateId" && i.code === "required_field"));
  assert.ok(wrongTypes.issues.some((i) => i.field === "event.id" && i.code === "required_field"));
  assert.ok(wrongTypes.issues.some((i) => i.field === "event.persona" && i.code === "invalid_field"));
  assert.ok(wrongTypes.issues.some((i) => i.field === "event.eventType" && i.code === "unsupported_event_type"));
  assert.ok(wrongTypes.issues.some((i) => i.field === "event.source" && i.code === "unsupported_source"));
  assert.ok(wrongTypes.issues.some((i) => i.field === "event.title" && i.code === "required_field"));
  assert.ok(wrongTypes.issues.some((i) => i.field === "event.description" && i.code === "required_field"));
  assert.ok(wrongTypes.issues.some((i) => i.field === "event.timestamp" && i.code === "required_field"));
  assert.ok(wrongTypes.issues.some((i) => i.field === "event.durationMinutes" && i.code === "invalid_field"));
  assert.ok(wrongTypes.issues.some((i) => i.field === "event.evidenceReference" && i.code === "required_field"));
});

test("input validation: rejects empty/whitespace strings and malformed identifiers; documents unapproved extra fields and text IDs", () => {
  for (const empty of ["", "   ", "\t\n\r"]) {
    const res = validateEvidenceSubmission(
      baseSubmission({ candidateId: empty }, { id: empty, title: empty, description: empty, timestamp: empty, evidenceReference: empty }),
      FIXED_NOW,
    );
    assert.equal(res.valid, false);
    assert.equal(res.eventId, "unknown");
    assert.equal(res.evidenceReference, undefined);
    for (const field of ["candidateId", "event.id", "event.title", "event.description", "event.timestamp", "event.evidenceReference"]) {
      assert.ok(res.issues.some((i) => i.field === field && i.code === "required_field"));
    }
  }

  // Current behavior: opaque non-UUID event.id (and non-UUID candidateId outside HTTP handler)
  // and unexpected extra fields are accepted; documented conflict with Member 1/3 strict UUID/.strict().
  const withOpaqueIdAndExtras = validateEvidenceSubmission({
    ...baseSubmission({ candidateId: "non-uuid-candidate", extraEnvelopeField: true }, { id: "evt-non-uuid", extraEventField: 123 }),
  }, FIXED_NOW);
  assert.equal(withOpaqueIdAndExtras.valid, true);
  assert.equal(withOpaqueIdAndExtras.eventId, "evt-non-uuid");
});

test("timestamps: validates UTC, offsets, invalid syntax, and documents current Date.parse permissiveness", () => {
  const validCases = [
    "2026-12-28T12:00:00Z",
    "2026-12-28T12:00:00.123Z",
    "2026-12-28T17:30:00+05:30",
    "2026-12-28T07:00:00-05:00",
    "2026-12-28T12:00:00+00:00",
    "2024-02-29T23:59:59.999Z",
    "1970-01-01T00:00:00.000Z",
    "0000-01-01T00:00:00Z",
    "9999-12-31T23:59:59.999Z",
  ];
  for (const timestamp of validCases) {
    const res = validateEvidenceSubmission(baseSubmission({}, { timestamp }), FIXED_NOW);
    assert.equal(res.valid, true, `expected valid timestamp: ${timestamp}`);
  }

  for (const bad of ["not-a-date", "2026-13-01T00:00:00Z", "2026-12-32T00:00:00Z", "2026-12-28T25:00:00Z"]) {
    const res = validateEvidenceSubmission(baseSubmission({}, { timestamp: bad }), FIXED_NOW);
    assert.equal(res.valid, false, `expected invalid timestamp: ${bad}`);
    assert.ok(res.issues.some((i) => i.field === "event.timestamp" && i.code === "invalid_field"));
  }

  // Documented current Date.parse gaps vs Member 1 strict RFC3339/ISO-8601 <= ms requirement:
  // missing timezone, date-only, sub-ms truncation, non-ISO text, and V8 calendar rollover (Feb 30 -> Mar 2).
  for (const permissiveCurrent of [
    "2026-12-28T12:00:00",
    "2026-12-28",
    "2026-12-28T12:00:00.123456Z",
    "Dec 28, 2026",
    "2026-02-30T00:00:00Z",
  ]) {
    const res = validateEvidenceSubmission(baseSubmission({}, { timestamp: permissiveCurrent }), FIXED_NOW);
    assert.equal(res.valid, true, `current Date.parse implementation accepts: ${permissiveCurrent}`);
  }
});

test("duration: rejects negative, fractional, and non-finite values; documents zero and large/unsafe-integer acceptance", () => {
  for (const bad of [-1, -100, -0.5, Number.MIN_SAFE_INTEGER, 0.5, 25.75, 1.0001, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const res = validateEvidenceSubmission(baseSubmission({}, { durationMinutes: bad }), FIXED_NOW);
    assert.equal(res.valid, false, `expected rejection for durationMinutes=${String(bad)}`);
    assert.ok(res.issues.some((i) => i.field === "event.durationMinutes" && i.code === "invalid_field"));
  }

  for (const validPositive of [1, 25, 2147483647]) {
    const res = validateEvidenceSubmission(baseSubmission({}, { durationMinutes: validPositive }), FIXED_NOW);
    assert.equal(res.valid, true, `expected valid positive integer: ${validPositive}`);
  }

  // Documented current behavior conflicting with Member 1 (1..2147483647) and Postgres int4 > 0:
  // zero, int4 overflow (> 2147483647), and values outside JS safe-integer range currently satisfy Number.isInteger.
  for (const currentlyPermitted of [0, -0, 2147483648, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1, 1e21]) {
    const res = validateEvidenceSubmission(baseSubmission({}, { durationMinutes: currentlyPermitted }), FIXED_NOW);
    assert.equal(res.valid, true, `current implementation permits durationMinutes=${String(currentlyPermitted)}`);
  }
});

test("text fields: enforces non-empty checks, supports Unicode/special characters, and documents missing upper bounds", () => {
  const maxAligned = validateEvidenceSubmission(
    baseSubmission({}, {
      title: "a".repeat(200),
      description: "b".repeat(4000),
      evidenceReference: "c".repeat(2048),
    }),
    FIXED_NOW,
  );
  assert.equal(maxAligned.valid, true);

  // Documented current behavior: exceeds Member 1/DB limits (200/4000/2048) yet passes validator today.
  const exceedsAlignedLimits = validateEvidenceSubmission(
    baseSubmission({}, {
      title: "a".repeat(201),
      description: "b".repeat(10001),
      evidenceReference: "c".repeat(2049),
    }),
    FIXED_NOW,
  );
  assert.equal(exceedsAlignedLimits.valid, true);

  const unicodeAndSpecial = validateEvidenceSubmission(
    baseSubmission({}, {
      title: "🚀 Workflow review — café & \"quotes\" \\ slashes",
      description: "Line 1\nLine 2\t日本語テスト\nاختبار عربي\né combining",
      evidenceReference: "rings://artifact/2026/12/28/item_#1?v=1&ok=true",
    }),
    FIXED_NOW,
  );
  assert.equal(unicodeAndSpecial.valid, true);
});

test("file validation: checks filename boundaries, MIME/extension rules, signatures, and metadata mismatches", () => {
  const maxName = `${"a".repeat(251)}.txt`;
  const overMaxName = `${"a".repeat(252)}.txt`;
  const txtBytes = new TextEncoder().encode("valid\tline1\r\nline2");

  assert.deepEqual(validateUploadedEvidenceFile({ fileName: maxName, contentType: "text/plain; charset=utf-8", bytes: txtBytes }, {
    fileName: maxName,
    contentType: "text/plain",
    sizeBytes: txtBytes.byteLength,
  }), []);

  assert.ok(validateUploadedEvidenceFile({ fileName: overMaxName, contentType: "text/plain", bytes: txtBytes }).some((i) => i.code === "invalid_file_name"));

  for (const badName of ["", "../notes.txt", "dir/notes.txt", "dir\\notes.txt", " notes.txt", "notes.txt ", "notes\u0000.txt", "notes\u007f.txt"]) {
    const issues = validateUploadedEvidenceFile({ fileName: badName, contentType: "text/plain", bytes: txtBytes });
    assert.ok(issues.some((i) => i.field === "file.fileName" && i.code === "invalid_file_name"), `expected invalid_file_name for ${JSON.stringify(badName)}`);
  }

  // Empty file and text control characters
  const zeroFileIssues = validateUploadedEvidenceFile({ fileName: "empty.pdf", contentType: "application/pdf", bytes: new Uint8Array(0) });
  assert.ok(zeroFileIssues.some((i) => i.field === "file" && i.code === "malformed_file"));

  const controlCharTxt = validateUploadedEvidenceFile({ fileName: "bad.txt", contentType: "text/plain", bytes: new TextEncoder().encode("ok\u0000bad") });
  assert.ok(controlCharTxt.some((i) => i.field === "file" && i.code === "malformed_file"));

  // PNG trailing bytes after IEND and duplicate IHDR
  const pngWithTrailingByte = new Uint8Array([...validPngBytes(), 0x00]);
  assert.ok(validateUploadedEvidenceFile({ fileName: "trail.png", contentType: "image/png", bytes: pngWithTrailingByte }).some((i) => i.code === "malformed_file"));

  // Metadata mismatch checks (fileName, MIME, sizeBytes, null metadata)
  const pdf = validPdfBytes();
  const mismatchIssues = validateUploadedEvidenceFile(
    { fileName: "proof.pdf", contentType: "application/pdf", bytes: pdf },
    { fileName: "other.pdf", contentType: "image/png", sizeBytes: pdf.byteLength + 1 },
  );
  assert.ok(mismatchIssues.some((i) => i.field === "file.fileName" && i.code === "invalid_field"));
  assert.ok(mismatchIssues.some((i) => i.field === "file.contentType" && i.code === "file_mime_mismatch"));
  assert.ok(mismatchIssues.some((i) => i.field === "file.sizeBytes" && i.code === "invalid_field"));

  const nullMetaIssues = validateUploadedEvidenceFile({ fileName: "proof.pdf", contentType: "application/pdf", bytes: pdf }, null);
  assert.equal(nullMetaIssues.length, 3);

  const exactLimitPdf = new Uint8Array(MAX_EVIDENCE_FILE_BYTES);
  exactLimitPdf.set(pdf, 0);
  exactLimitPdf.set(new TextEncoder().encode("%%EOF"), exactLimitPdf.length - 5);
  assert.deepEqual(validateUploadedEvidenceFile({ fileName: "max.pdf", contentType: "application/pdf", bytes: exactLimitPdf }), []);
});

test("multiple failures: accumulates all structured issues deterministically without discarding errors", () => {
  const badPayload = {
    schemaVersion: 99,
    candidateId: "",
    event: {
      id: "  ",
      persona: "unknown_persona",
      eventType: "unknown_event",
      title: "",
      description: "",
      timestamp: "invalid-date-value",
      durationMinutes: -5,
      source: "unknown_source",
      evidenceReference: "",
    },
    file: { fileName: "mismatch.pdf", contentType: "image/png", sizeBytes: 999 },
  };
  const badUpload = { fileName: "proof.pdf", contentType: "application/pdf", bytes: new TextEncoder().encode("corrupt") };

  const first = validateEvidenceSubmission(badPayload, FIXED_NOW, badUpload);
  const second = validateEvidenceSubmission(badPayload, FIXED_NOW, badUpload);

  assert.deepEqual(first, second);
  assert.equal(first.valid, false);
  assert.equal(first.status, "needs_review");
  assert.equal(first.schemaVersion, 1);
  assert.equal(first.validatorVersion, VALIDATOR_VERSION);
  assert.equal(first.eventId, "unknown");
  assert.equal(first.evidenceReference, undefined);
  assert.equal("confidence" in first, false);
  assert.equal("reasons" in first, false);

  const expectedPairs: Array<[string, string]> = [
    ["candidateId", "required_field"],
    ["schemaVersion", "unsupported_schema_version"],
    ["event.id", "required_field"],
    ["event.title", "required_field"],
    ["event.description", "required_field"],
    ["event.timestamp", "invalid_field"],
    ["event.evidenceReference", "required_field"],
    ["event.eventType", "unsupported_event_type"],
    ["event.source", "unsupported_source"],
    ["event.persona", "invalid_field"],
    ["event.durationMinutes", "invalid_field"],
    ["file", "invalid_file_signature"],
    ["file.fileName", "invalid_field"],
    ["file.contentType", "file_mime_mismatch"],
    ["file.sizeBytes", "invalid_field"],
  ];

  for (const [field, code] of expectedPairs) {
    assert.ok(
      first.issues.some((issue) => issue.field === field && issue.code === code && issue.message.length > 0),
      `missing structured issue (${field}, ${code})`,
    );
  }
  assert.equal(first.issues.length, expectedPairs.length);
});
