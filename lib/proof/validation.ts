import { z } from "zod";
import { MAX_PROOF_EVENTS } from "@/types/crypto";

export const uuidSchema = z.uuid();
export const proofIdSchema = uuidSchema;
export const sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/, "Must be a 64-character lowercase SHA-256 hex digest");

export const createProofRequestSchema = z.object({
  evidenceIds: z.array(uuidSchema)
    .min(1, "At least one evidenceId is required")
    .max(MAX_PROOF_EVENTS, `At most ${MAX_PROOF_EVENTS} evidenceIds are allowed`)
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate evidenceIds are not permitted"),
  candidateId: uuidSchema.optional(),
}).strict();

const integerParam = (max: number, fallback: string, min: number) =>
  z.string().regex(/^\d+$/).default(fallback).transform(Number)
    .pipe(z.number().int().min(min).max(max));

export const proofListQuerySchema = z.object({
  limit: integerParam(100, "50", 1),
  offset: integerParam(Number.MAX_SAFE_INTEGER - 100, "0", 0),
  disclosureId: uuidSchema.optional(),
}).strict();

export const verifyStoredProofRequestSchema = z.object({
  disclosureId: uuidSchema.optional(),
  expectedEvidenceIds: z.array(uuidSchema)
    .min(1)
    .max(MAX_PROOF_EVENTS)
    .refine((ids) => new Set(ids).size === ids.length, "Duplicate expectedEvidenceIds are not permitted")
    .optional(),
  expectedEvidenceDigest: sha256HexSchema.optional(),
  allowHistoricalPreRevocationForNonCompromise: z.boolean().optional(),
}).strict();

export const verifyStandaloneProofRequestSchema = z.object({
  cryptoSchemaVersion: z.number().int(),
  signatureAlgorithm: z.string().min(1).max(64),
  canonicalization: z.string().min(1).max(64),
  digestAlgorithm: z.string().min(1).max(64),
  keyId: z.string().min(1).max(256),
  evidenceSchemaVersion: z.number().int(),
  evidenceIds: z.array(z.string()).min(1).max(MAX_PROOF_EVENTS),
  events: z.array(z.unknown()).min(1).max(MAX_PROOF_EVENTS),
  expectedEvidenceIds: z.array(uuidSchema).min(1).max(MAX_PROOF_EVENTS).optional(),
  expectedEvidenceDigest: z.string().optional(),
  signature: z.string().min(1).max(512),
  claimedSignedAt: z.string().optional(),
  disclosureId: uuidSchema.optional(),
  allowRotatedDuringGrace: z.boolean().optional(),
}).strict();

export const transitionProofStatusRequestSchema = z.object({
  status: z.enum(["superseded", "revoked"]),
  reason: z.string().trim().min(1, "reason must not be empty").max(256, "reason must not exceed 256 characters").optional(),
}).strict();
