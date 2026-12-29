import { createPublicKey, type KeyObject } from "node:crypto";
import { z } from "zod";
import type { EncodedPublicKey, KeyRecord, KeyResolver } from "@/lib/crypto/key-resolver";
import type { RevocationReason } from "@/types/crypto";

const KEY_ID_PATTERN = /^[^\s\u0000-\u001f\u007f]{1,256}$/;
const MILLISECOND_OR_COARSER_OFFSET_ISO =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

const isoDatetimeWithOffsetSchema = z.iso.datetime({ offset: true }).refine(
  (value) => MILLISECOND_OR_COARSER_OFFSET_ISO.test(value),
  "Timestamp precision beyond milliseconds is not supported",
);

const publicKeyJsonEntrySchema = z.object({
  keyId: z.string().regex(KEY_ID_PATTERN),
  algorithm: z.literal("Ed25519"),
  format: z.enum(["spki-pem", "spki-der-base64"]),
  publicKey: z.string().min(1).max(8192),
  status: z.enum(["active", "rotated", "expired", "revoked"]),
  notBefore: isoDatetimeWithOffsetSchema,
  notAfter: isoDatetimeWithOffsetSchema.optional(),
  rotatedAt: isoDatetimeWithOffsetSchema.optional(),
  graceUntil: isoDatetimeWithOffsetSchema.optional(),
  revokedAt: isoDatetimeWithOffsetSchema.optional(),
  revocationReason: z.enum(["compromise", "superseded", "cessation", "unspecified"]).optional(),
}).strict();

export class KeyRegistryError extends Error {
  readonly code:
    | "INVALID_KEY_RECORD"
    | "KEY_NOT_FOUND"
    | "KEY_NOT_ACTIVE"
    | "KEY_EXPIRED"
    | "KEY_NOT_YET_VALID"
    | "KEY_REVOKED"
    | "KEY_ROTATED"
    | "KEY_ALGORITHM_MISMATCH"
    | "INVALID_STATE_TRANSITION";

  constructor(code: KeyRegistryError["code"], message: string) {
    super(message);
    this.name = "KeyRegistryError";
    this.code = code;
  }
}

function parseStrictMs(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = isoDatetimeWithOffsetSchema.safeParse(value);
  if (!parsed.success) return Number.NaN;
  return Date.parse(parsed.data);
}

/**
 * Decodes and validates an SPKI public key as Ed25519, rejecting private-key material.
 */
export function decodeEd25519PublicKey(encoded: EncodedPublicKey): KeyObject {
  if (encoded.format === "spki-pem") {
    if (/PRIVATE\s+KEY/i.test(encoded.key)) {
      throw new KeyRegistryError("INVALID_KEY_RECORD", "Private key material is forbidden in public key registry");
    }
    try {
      const keyObj = createPublicKey({ key: encoded.key, format: "pem", type: "spki" });
      if (keyObj.type !== "public" || keyObj.asymmetricKeyType !== "ed25519") {
        throw new KeyRegistryError("KEY_ALGORITHM_MISMATCH", "Public key is not an Ed25519 SPKI key");
      }
      return keyObj;
    } catch (err) {
      if (err instanceof KeyRegistryError) throw err;
      throw new KeyRegistryError("INVALID_KEY_RECORD", "Malformed SPKI PEM public key");
    }
  }

  try {
    const keyObj = createPublicKey({ key: Buffer.from(encoded.key), format: "der", type: "spki" });
    if (keyObj.type !== "public" || keyObj.asymmetricKeyType !== "ed25519") {
      throw new KeyRegistryError("KEY_ALGORITHM_MISMATCH", "Public key is not an Ed25519 SPKI key");
    }
    return keyObj;
  } catch (err) {
    if (err instanceof KeyRegistryError) throw err;
    throw new KeyRegistryError("INVALID_KEY_RECORD", "Malformed SPKI DER public key");
  }
}

export function exportPublicKeySpkiDer(encoded: EncodedPublicKey): Buffer {
  return decodeEd25519PublicKey(encoded).export({ format: "der", type: "spki" }) as Buffer;
}

export function validatePublicKeyRecord(record: KeyRecord): KeyRecord {
  if (!KEY_ID_PATTERN.test(record.keyId)) {
    throw new KeyRegistryError("INVALID_KEY_RECORD", "Invalid keyId format");
  }
  if (record.algorithm !== "Ed25519") {
    throw new KeyRegistryError("KEY_ALGORITHM_MISMATCH", "Only Ed25519 keys are supported");
  }
  decodeEd25519PublicKey(record.publicKey);

  const notBeforeMs = parseStrictMs(record.notBefore);
  const notAfterMs = parseStrictMs(record.notAfter);
  const rotatedAtMs = parseStrictMs(record.rotatedAt);
  const graceUntilMs = parseStrictMs(record.graceUntil);
  const revokedAtMs = parseStrictMs(record.revokedAt);

  const hasContradictoryActive =
    record.status === "active" &&
    (record.revokedAt !== undefined ||
      record.revocationReason !== undefined ||
      record.rotatedAt !== undefined ||
      record.graceUntil !== undefined);
  const hasContradictoryNonRevoked =
    record.status !== "revoked" &&
    (record.revokedAt !== undefined || record.revocationReason !== undefined);
  const hasInvalidRotated =
    (record.status === "rotated" && rotatedAtMs === undefined) ||
    (graceUntilMs !== undefined && rotatedAtMs === undefined);

  if (
    notBeforeMs === undefined ||
    Number.isNaN(notBeforeMs) ||
    Number.isNaN(notAfterMs) ||
    Number.isNaN(rotatedAtMs) ||
    Number.isNaN(graceUntilMs) ||
    Number.isNaN(revokedAtMs) ||
    (notAfterMs !== undefined && notAfterMs < notBeforeMs) ||
    (rotatedAtMs !== undefined && rotatedAtMs < notBeforeMs) ||
    (graceUntilMs !== undefined && graceUntilMs < notBeforeMs) ||
    (graceUntilMs !== undefined && rotatedAtMs !== undefined && graceUntilMs < rotatedAtMs) ||
    (revokedAtMs !== undefined && revokedAtMs < notBeforeMs) ||
    hasContradictoryActive ||
    hasContradictoryNonRevoked ||
    hasInvalidRotated
  ) {
    throw new KeyRegistryError("INVALID_KEY_RECORD", "Key record lifecycle metadata is inconsistent");
  }

  return cloneKeyRecord(record);
}

export function cloneKeyRecord(record: KeyRecord): KeyRecord {
  return {
    keyId: record.keyId,
    algorithm: record.algorithm,
    publicKey: record.publicKey.format === "spki-pem"
      ? { format: "spki-pem", key: record.publicKey.key }
      : { format: "spki-der", key: new Uint8Array(record.publicKey.key) },
    status: record.status,
    notBefore: record.notBefore,
    ...(record.notAfter !== undefined ? { notAfter: record.notAfter } : {}),
    ...(record.rotatedAt !== undefined ? { rotatedAt: record.rotatedAt } : {}),
    ...(record.graceUntil !== undefined ? { graceUntil: record.graceUntil } : {}),
    ...(record.revokedAt !== undefined ? { revokedAt: record.revokedAt } : {}),
    ...(record.revocationReason !== undefined ? { revocationReason: record.revocationReason } : {}),
  };
}

export type KeySigningEligibility =
  | { eligible: true; publicKeyObject: KeyObject }
  | {
      eligible: false;
      code:
        | "KEY_ALGORITHM_MISMATCH"
        | "KEY_REVOKED"
        | "KEY_ROTATED"
        | "KEY_EXPIRED"
        | "KEY_NOT_YET_VALID"
        | "INVALID_KEY_RECORD";
      message: string;
    };

/**
 * Enforces fail-closed key lifecycle eligibility before signing a new proof.
 */
export function evaluateKeyForSigning(record: KeyRecord, now: Date): KeySigningEligibility {
  if (!Number.isFinite(now.getTime())) {
    return { eligible: false, code: "INVALID_KEY_RECORD", message: "Evaluation clock is invalid" };
  }
  let validated: KeyRecord;
  try {
    validated = validatePublicKeyRecord(record);
  } catch (err) {
    if (err instanceof KeyRegistryError && err.code === "KEY_ALGORITHM_MISMATCH") {
      return { eligible: false, code: "KEY_ALGORITHM_MISMATCH", message: err.message };
    }
    return { eligible: false, code: "INVALID_KEY_RECORD", message: "Key record lifecycle metadata is invalid" };
  }

  const nowMs = now.getTime();
  const notBeforeMs = Date.parse(validated.notBefore);
  const notAfterMs = validated.notAfter ? Date.parse(validated.notAfter) : undefined;
  const rotatedAtMs = validated.rotatedAt ? Date.parse(validated.rotatedAt) : undefined;
  const revokedAtMs = validated.revokedAt ? Date.parse(validated.revokedAt) : undefined;

  if ((rotatedAtMs !== undefined && rotatedAtMs > nowMs) || (revokedAtMs !== undefined && revokedAtMs > nowMs)) {
    return { eligible: false, code: "INVALID_KEY_RECORD", message: "Key lifecycle transition timestamp cannot be in the future" };
  }

  if (validated.status === "revoked") {
    return { eligible: false, code: "KEY_REVOKED", message: "Revoked keys cannot sign new proofs" };
  }
  if (validated.status === "rotated") {
    return { eligible: false, code: "KEY_ROTATED", message: "Rotated keys cannot sign new proofs" };
  }
  if (nowMs < notBeforeMs) {
    return { eligible: false, code: "KEY_NOT_YET_VALID", message: "Signing key is not yet valid" };
  }
  if (validated.status === "expired" || (notAfterMs !== undefined && nowMs > notAfterMs)) {
    return { eligible: false, code: "KEY_EXPIRED", message: "Expired keys cannot sign new proofs" };
  }

  return { eligible: true, publicKeyObject: decodeEd25519PublicKey(validated.publicKey) };
}

/**
 * Transitions an active key record to rotated state with an optional grace window.
 */
export function createRotatedKeyRecord(
  existing: KeyRecord,
  rotatedAt: string,
  graceUntil?: string,
): KeyRecord {
  const validated = validatePublicKeyRecord(existing);
  if (validated.status === "revoked") {
    throw new KeyRegistryError("INVALID_STATE_TRANSITION", "A revoked key cannot transition to rotated");
  }
  if (validated.status === "expired") {
    throw new KeyRegistryError("INVALID_STATE_TRANSITION", "An expired key cannot transition to rotated");
  }
  return validatePublicKeyRecord({
    ...validated,
    status: "rotated",
    rotatedAt,
    ...(graceUntil !== undefined ? { graceUntil } : {}),
  });
}

/**
 * Transitions an active, rotated, or expired key record to revoked state.
 */
export function createRevokedKeyRecord(
  existing: KeyRecord,
  revokedAt: string,
  revocationReason: RevocationReason,
): KeyRecord {
  const validated = validatePublicKeyRecord(existing);
  return validatePublicKeyRecord({
    ...validated,
    status: "revoked",
    revokedAt,
    revocationReason,
  });
}

export class StaticKeyResolver implements KeyResolver {
  private readonly recordsById = new Map<string, KeyRecord>();

  constructor(records: readonly KeyRecord[]) {
    for (const record of records) {
      const validated = validatePublicKeyRecord(record);
      if (this.recordsById.has(validated.keyId)) {
        throw new KeyRegistryError("INVALID_KEY_RECORD", `Duplicate keyId "${validated.keyId}" in key registry`);
      }
      this.recordsById.set(validated.keyId, validated);
    }
  }

  async resolveKey(keyId: string): Promise<KeyRecord | null> {
    if (!KEY_ID_PATTERN.test(keyId)) return null;
    const found = this.recordsById.get(keyId);
    return found ? cloneKeyRecord(found) : null;
  }

  listPublicKeys(): KeyRecord[] {
    return Array.from(this.recordsById.values(), cloneKeyRecord);
  }
}

export function parsePublicKeysJson(rawJson: string): KeyRecord[] {
  if (/PRIVATE\s+KEY/i.test(rawJson)) {
    throw new KeyRegistryError("INVALID_KEY_RECORD", "Private key material is forbidden in public key configuration");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch {
    throw new KeyRegistryError("INVALID_KEY_RECORD", "Public key registry JSON is malformed");
  }

  const parsedArray = z.array(publicKeyJsonEntrySchema).safeParse(parsedJson);
  if (!parsedArray.success) {
    throw new KeyRegistryError("INVALID_KEY_RECORD", "Public key registry configuration failed validation");
  }

  return parsedArray.data.map((entry) => {
    const publicKey: EncodedPublicKey = entry.format === "spki-pem"
      ? { format: "spki-pem", key: entry.publicKey }
      : { format: "spki-der", key: new Uint8Array(Buffer.from(entry.publicKey, "base64")) };
    return validatePublicKeyRecord({
      keyId: entry.keyId,
      algorithm: entry.algorithm,
      publicKey,
      status: entry.status,
      notBefore: entry.notBefore,
      ...(entry.notAfter !== undefined ? { notAfter: entry.notAfter } : {}),
      ...(entry.rotatedAt !== undefined ? { rotatedAt: entry.rotatedAt } : {}),
      ...(entry.graceUntil !== undefined ? { graceUntil: entry.graceUntil } : {}),
      ...(entry.revokedAt !== undefined ? { revokedAt: entry.revokedAt } : {}),
      ...(entry.revocationReason !== undefined ? { revocationReason: entry.revocationReason } : {}),
    });
  });
}

export function createPublicKeyResolverFromEnv(
  env: Record<string, string | undefined> = process.env,
): StaticKeyResolver | null {
  const raw = env.WORKFLOW_ATLAS_PUBLIC_KEYS_JSON;
  if (!raw || raw.trim().length === 0) return null;
  return new StaticKeyResolver(parsePublicKeysJson(raw));
}
