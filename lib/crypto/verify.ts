import { createPublicKey, verify as cryptoVerify, type KeyObject } from "node:crypto";
import { z } from "zod";
import { CanonicalizationError, canonicalizeToUtf8Bytes } from "@/lib/crypto/canonicalize";
import {
  computeEvidenceDigest,
  computeProofArtifactDigest,
  computeSignedMessageDigest,
  constantTimeEqualSha256Hex,
  isValidSha256Hex,
} from "@/lib/crypto/hash";
import type { KeyRecord, KeyResolver } from "@/lib/crypto/key-resolver";
import {
  CRYPTO_SCHEMA_VERSION,
  CRYPTO_VERIFIER_VERSION,
  EVIDENCE_PAYLOAD_SCHEMA_VERSION,
  PROOF_MESSAGE_DOMAIN_SEPARATOR,
  type CryptoAssessments,
  type CryptoErrorCode,
  type CryptoVerificationInput,
  type CryptoVerificationResult,
  type CryptoVerificationStatus,
  type NormalizedEvidencePayloadV1,
  type ObservedKeyState,
  type SigningEnvelopeV1,
  type TrustedAnchor,
  type VerificationContext,
} from "@/types/crypto";
import type { EvidenceEvent } from "@/types/evidence";

const ED25519_SIGNATURE_BYTES = 64;
const UNPAD_BASE64URL_ED25519_PATTERN = /^[A-Za-z0-9_-]{86}$/;
const KEY_ID_PATTERN = /^[^\s\u0000-\u001f\u007f]{1,256}$/;

const isoDatetimeWithOffsetSchema = z.iso.datetime({ offset: true });
const uuidSchema = z.uuid();

const evidenceEventSchema = z.object({
  id: uuidSchema,
  persona: z.enum(["genuine", "padded", "scripted"]),
  eventType: z.enum(["task_completed", "workflow_built", "bug_resolved", "artifact_produced"]),
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(4000),
  timestamp: isoDatetimeWithOffsetSchema,
  durationMinutes: z.number().int().min(1).max(2147483647),
  source: z.enum(["synthetic", "rings"]),
  evidenceReference: z.string().min(1).max(2048),
}).strict();

const trustedAnchorSchema = z.object({
  source: z.literal("db_verified_at"),
  recordedAt: isoDatetimeWithOffsetSchema,
}).strict();

const baseVerificationEnvelopeSchema = z.object({
  cryptoSchemaVersion: z.number().int(),
  signatureAlgorithm: z.string().min(1).max(64),
  canonicalization: z.string().min(1).max(64),
  digestAlgorithm: z.string().min(1).max(64),
  keyId: z.string().regex(KEY_ID_PATTERN),
  evidenceSchemaVersion: z.number().int(),
  evidenceIds: z.array(uuidSchema).min(1).max(1000),
  events: z.array(evidenceEventSchema).min(1).max(1000),
  expectedEvidenceIds: z.array(uuidSchema).min(1).max(1000).optional(),
  expectedEvidenceDigest: z.string().optional(),
  signature: z.string().min(1).max(256),
  claimedSignedAt: isoDatetimeWithOffsetSchema.optional(),
}).strict();

export interface VerifyEvidenceProofOptions {
  keyResolver: KeyResolver;
  context?: VerificationContext;
  clock?: () => Date;
  trustedAnchor?: TrustedAnchor;
  allowRotatedDuringGrace?: boolean;
  allowHistoricalPreRevocationForNonCompromise?: boolean;
}

function defaultNotAssessed(): CryptoAssessments {
  return {
    payloadIntegrity: "not_assessed",
    signatureMath: "not_assessed",
    keyTrust: "not_assessed",
    signerIdentity: "not_assessed",
    signerAuthorization: "not_assessed",
    timestampAuthenticity: "not_assessed",
    evidenceProvenance: "not_assessed",
  };
}

function buildResult(params: {
  status: CryptoVerificationStatus;
  errorCode?: CryptoErrorCode;
  errorMessage?: string;
  verificationContext: VerificationContext;
  evaluatedAt: string;
  trustedAnchorRecordedAt?: string;
  evidenceDigest?: string;
  signedMessageDigest?: string;
  proofArtifactDigest?: string;
  keyId?: string;
  keyStateObserved?: ObservedKeyState;
  signatureAlgorithm?: "Ed25519";
  canonicalization?: "jcs-rfc8785-v1";
  assessments?: Partial<CryptoAssessments>;
}): CryptoVerificationResult {
  const verified = params.status === "verified";
  return {
    cryptoSchemaVersion: CRYPTO_SCHEMA_VERSION,
    verifierVersion: CRYPTO_VERIFIER_VERSION,
    verified,
    status: params.status,
    ...(verified ? {} : { errorCode: params.errorCode, errorMessage: params.errorMessage }),
    verificationContext: params.verificationContext,
    evaluatedAt: params.evaluatedAt,
    ...(params.trustedAnchorRecordedAt ? { trustedAnchorRecordedAt: params.trustedAnchorRecordedAt } : {}),
    ...(params.evidenceDigest ? { evidenceDigest: params.evidenceDigest } : {}),
    ...(params.signedMessageDigest ? { signedMessageDigest: params.signedMessageDigest } : {}),
    ...(params.proofArtifactDigest ? { proofArtifactDigest: params.proofArtifactDigest } : {}),
    ...(params.keyId ? { keyId: params.keyId } : {}),
    ...(params.keyStateObserved ? { keyStateObserved: params.keyStateObserved } : {}),
    ...(params.signatureAlgorithm ? { signatureAlgorithm: params.signatureAlgorithm } : {}),
    ...(params.canonicalization ? { canonicalization: params.canonicalization } : {}),
    assessments: {
      ...defaultNotAssessed(),
      ...params.assessments,
      signerIdentity: "not_assessed",
      signerAuthorization: "not_assessed",
      timestampAuthenticity: "not_assessed",
      evidenceProvenance: "not_assessed",
    },
  };
}

function decodeCanonicalUnpaddedEd25519Signature(signature: string): Uint8Array | null {
  if (!UNPAD_BASE64URL_ED25519_PATTERN.test(signature)) {
    return null;
  }
  const bytes = Buffer.from(signature, "base64url");
  if (bytes.length !== ED25519_SIGNATURE_BYTES || bytes.toString("base64url") !== signature) {
    return null;
  }
  return bytes;
}

export function normalizeEvidenceEventV1(event: EvidenceEvent): NormalizedEvidencePayloadV1 {
  return {
    id: event.id,
    persona: event.persona,
    eventType: event.eventType,
    title: event.title,
    description: event.description,
    timestamp: new Date(event.timestamp).toISOString(),
    durationMinutes: event.durationMinutes,
    source: event.source,
    evidenceReference: event.evidenceReference,
  };
}

/**
 * Reconstructs the exact canonical evidence digest and domain-separated PureEdDSA
 * signed message bytes M for CryptoSchemaVersion 1.
 */
export function buildSignedEvidenceMessageV1(params: {
  keyId: string;
  evidenceIds: string[];
  events: EvidenceEvent[];
}): {
  evidenceDigest: string;
  signedMessageBytes: Uint8Array;
  signedMessageDigest: string;
} {
  const normalizedEvents = params.events.map(normalizeEvidenceEventV1);
  const evidencePayloadBytes = canonicalizeToUtf8Bytes({
    evidenceSchemaVersion: EVIDENCE_PAYLOAD_SCHEMA_VERSION,
    events: normalizedEvents,
  });
  const evidenceDigest = computeEvidenceDigest(evidencePayloadBytes);

  const envelope: SigningEnvelopeV1 = {
    cryptoSchemaVersion: CRYPTO_SCHEMA_VERSION,
    signatureAlgorithm: "Ed25519",
    canonicalization: "jcs-rfc8785-v1",
    digestAlgorithm: "sha-256",
    keyId: params.keyId,
    evidenceSchemaVersion: EVIDENCE_PAYLOAD_SCHEMA_VERSION,
    evidenceIds: [...params.evidenceIds],
    evidenceHash: evidenceDigest,
    events: normalizedEvents,
  };

  const prefix = Buffer.from(PROOF_MESSAGE_DOMAIN_SEPARATOR, "utf8");
  const envelopeBytes = canonicalizeToUtf8Bytes(envelope);
  const signedMessageBytes = Buffer.concat([prefix, envelopeBytes]);
  const signedMessageDigest = computeSignedMessageDigest(signedMessageBytes);

  return { evidenceDigest, signedMessageBytes, signedMessageDigest };
}

function parseIsoMsStrict(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = isoDatetimeWithOffsetSchema.safeParse(value);
  if (!parsed.success) return Number.NaN;
  return Date.parse(parsed.data);
}

type KeyDecodeResult =
  | { ok: true; keyObject: KeyObject }
  | { ok: false; status: "unknown_or_untrusted" | "verification_error"; errorCode: CryptoErrorCode; errorMessage: string };

function decodeEd25519KeyRecord(keyRecord: KeyRecord): KeyDecodeResult {
  if (keyRecord.algorithm !== "Ed25519") {
    return {
      ok: false,
      status: "unknown_or_untrusted",
      errorCode: "KEY_ALGORITHM_MISMATCH",
      errorMessage: "Resolved key algorithm does not match Ed25519",
    };
  }

  let keyObject: KeyObject;
  try {
    keyObject = keyRecord.publicKey.format === "spki-pem"
      ? createPublicKey({ key: keyRecord.publicKey.key, format: "pem", type: "spki" })
      : createPublicKey({ key: Buffer.from(keyRecord.publicKey.key), format: "der", type: "spki" });
  } catch {
    return {
      ok: false,
      status: "verification_error",
      errorCode: "INVALID_INPUT",
      errorMessage: "Resolved public key encoding is malformed",
    };
  }

  if (keyObject.type !== "public" || keyObject.asymmetricKeyType !== "ed25519") {
    return {
      ok: false,
      status: "unknown_or_untrusted",
      errorCode: "KEY_ALGORITHM_MISMATCH",
      errorMessage: "Resolved public key type does not match Ed25519",
    };
  }

  return { ok: true, keyObject };
}

interface LifecycleEvaluation {
  trusted: boolean;
  keyStateObserved: ObservedKeyState;
  errorCode?: CryptoErrorCode;
  errorMessage?: string;
  metadataCorrupt?: boolean;
}

function evaluateKeyLifecycle(params: {
  keyRecord: KeyRecord;
  context: VerificationContext;
  nowMs: number;
  anchorMs?: number;
  allowRotatedDuringGrace: boolean;
  allowHistoricalPreRevocationForNonCompromise: boolean;
}): LifecycleEvaluation {
  const { keyRecord, context, nowMs, anchorMs } = params;
  const notBeforeMs = parseIsoMsStrict(keyRecord.notBefore);
  const notAfterMs = parseIsoMsStrict(keyRecord.notAfter);
  const rotatedAtMs = parseIsoMsStrict(keyRecord.rotatedAt);
  const graceUntilMs = parseIsoMsStrict(keyRecord.graceUntil);
  const revokedAtMs = parseIsoMsStrict(keyRecord.revokedAt);

  if (
    notBeforeMs === undefined ||
    Number.isNaN(notBeforeMs) ||
    Number.isNaN(notAfterMs) ||
    Number.isNaN(rotatedAtMs) ||
    Number.isNaN(graceUntilMs) ||
    Number.isNaN(revokedAtMs) ||
    (notAfterMs !== undefined && notAfterMs < notBeforeMs) ||
    (graceUntilMs !== undefined && rotatedAtMs !== undefined && graceUntilMs < rotatedAtMs)
  ) {
    return {
      trusted: false,
      keyStateObserved: "unknown",
      metadataCorrupt: true,
      errorCode: "INTERNAL_CRYPTO_ERROR",
      errorMessage: "Resolved key lifecycle metadata is invalid",
    };
  }

  const isExpiredByTime = keyRecord.status === "expired" || (notAfterMs !== undefined && nowMs > notAfterMs);
  const observedState: ObservedKeyState =
    keyRecord.status === "revoked"
      ? "revoked"
      : nowMs < notBeforeMs
        ? "not_yet_valid"
        : keyRecord.status === "rotated"
          ? "rotated"
          : isExpiredByTime
            ? "expired"
            : "active";

  if (context === "ingestion") {
    if (keyRecord.status === "revoked") {
      return {
        trusted: false,
        keyStateObserved: "revoked",
        errorCode: "KEY_REVOKED",
        errorMessage: "Signing key has been revoked",
      };
    }
    if (nowMs < notBeforeMs) {
      return {
        trusted: false,
        keyStateObserved: "not_yet_valid",
        errorCode: "KEY_NOT_YET_VALID",
        errorMessage: "Signing key is not yet valid",
      };
    }
    if (isExpiredByTime) {
      return {
        trusted: false,
        keyStateObserved: "expired",
        errorCode: "KEY_EXPIRED",
        errorMessage: "Signing key has expired",
      };
    }
    if (keyRecord.status === "rotated") {
      if (params.allowRotatedDuringGrace && graceUntilMs !== undefined && nowMs <= graceUntilMs) {
        return { trusted: true, keyStateObserved: "rotated" };
      }
      return {
        trusted: false,
        keyStateObserved: "rotated",
        errorCode: "KEY_ROTATED",
        errorMessage: "Signing key has been rotated and cannot verify new submissions",
      };
    }
    return { trusted: true, keyStateObserved: "active" };
  }

  // historical_audit context
  if (keyRecord.status === "revoked") {
    const reason = keyRecord.revocationReason ?? "unspecified";
    const isNonCompromise = reason === "cessation" || reason === "superseded";
    if (!isNonCompromise || !params.allowHistoricalPreRevocationForNonCompromise) {
      return {
        trusted: false,
        keyStateObserved: "revoked",
        errorCode: "KEY_REVOKED",
        errorMessage: "Signing key is revoked",
      };
    }
    if (anchorMs === undefined) {
      return {
        trusted: false,
        keyStateObserved: "revoked",
        errorCode: "HISTORICAL_TIME_UNAVAILABLE",
        errorMessage: "Authoritative historical anchor is required for pre-revocation verification",
      };
    }
    if (anchorMs < notBeforeMs) {
      return {
        trusted: false,
        keyStateObserved: "revoked",
        errorCode: "KEY_NOT_YET_VALID",
        errorMessage: "Anchor precedes key validity window",
      };
    }
    if (notAfterMs !== undefined && anchorMs > notAfterMs) {
      return {
        trusted: false,
        keyStateObserved: "revoked",
        errorCode: "KEY_EXPIRED",
        errorMessage: "Anchor is outside key expiration window",
      };
    }
    if (revokedAtMs === undefined || anchorMs >= revokedAtMs) {
      return {
        trusted: false,
        keyStateObserved: "revoked",
        errorCode: "KEY_REVOKED",
        errorMessage: "Anchor is at or after key revocation time",
      };
    }
    return { trusted: true, keyStateObserved: "revoked" };
  }

  if (observedState === "active") {
    if (anchorMs !== undefined && anchorMs < notBeforeMs) {
      return {
        trusted: false,
        keyStateObserved: "active",
        errorCode: "KEY_NOT_YET_VALID",
        errorMessage: "Anchor precedes key validity window",
      };
    }
    return { trusted: true, keyStateObserved: "active" };
  }

  if (observedState === "not_yet_valid" && anchorMs === undefined) {
    return {
      trusted: false,
      keyStateObserved: "not_yet_valid",
      errorCode: "KEY_NOT_YET_VALID",
      errorMessage: "Signing key is not yet valid",
    };
  }

  if (anchorMs === undefined) {
    return {
      trusted: false,
      keyStateObserved: observedState,
      errorCode: "HISTORICAL_TIME_UNAVAILABLE",
      errorMessage: "Authoritative historical anchor is required to evaluate non-active keys",
    };
  }

  if (anchorMs < notBeforeMs) {
    return {
      trusted: false,
      keyStateObserved: observedState,
      errorCode: "KEY_NOT_YET_VALID",
      errorMessage: "Anchor precedes key validity window",
    };
  }
  if (notAfterMs !== undefined && anchorMs > notAfterMs) {
    return {
      trusted: false,
      keyStateObserved: observedState,
      errorCode: "KEY_EXPIRED",
      errorMessage: "Anchor exceeds key expiration window",
    };
  }
  if (keyRecord.status === "rotated") {
    const cutoffMs = graceUntilMs ?? rotatedAtMs;
    if (cutoffMs === undefined || anchorMs > cutoffMs) {
      return {
        trusted: false,
        keyStateObserved: "rotated",
        errorCode: "KEY_ROTATED",
        errorMessage: "Anchor exceeds key rotation cutoff",
      };
    }
  }

  return { trusted: true, keyStateObserved: observedState };
}

/**
 * Verifies an evidence proof using PureEdDSA (Ed25519) over domain-separated
 * RFC 8785 canonical message bytes. Never mutates external state or logs secrets.
 */
export async function verifyEvidenceProof(
  input: CryptoVerificationInput | null | undefined,
  options: VerifyEvidenceProofOptions,
): Promise<CryptoVerificationResult> {
  const context: VerificationContext = options.context ?? "ingestion";

  let now: Date;
  try {
    now = (options.clock ?? (() => new Date()))();
  } catch {
    return buildResult({
      status: "verification_error",
      errorCode: "INTERNAL_CRYPTO_ERROR",
      errorMessage: "Verification clock failure",
      verificationContext: context,
      evaluatedAt: new Date(0).toISOString(),
    });
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    return buildResult({
      status: "verification_error",
      errorCode: "INTERNAL_CRYPTO_ERROR",
      errorMessage: "Verification clock returned an invalid date",
      verificationContext: context,
      evaluatedAt: new Date(0).toISOString(),
    });
  }
  const evaluatedAt = now.toISOString();

  if (input === null || input === undefined) {
    return buildResult({
      status: "not_assessed",
      errorCode: "PROOF_ABSENT",
      errorMessage: "No proof artifact supplied",
      verificationContext: context,
      evaluatedAt,
    });
  }

  let trustedAnchorRecordedAt: string | undefined;
  let anchorMs: number | undefined;
  if (options.trustedAnchor !== undefined) {
    const parsedAnchor = trustedAnchorSchema.safeParse(options.trustedAnchor);
    if (!parsedAnchor.success) {
      return buildResult({
        status: "verification_error",
        errorCode: "INVALID_INPUT",
        errorMessage: "Trusted anchor format is invalid",
        verificationContext: context,
        evaluatedAt,
      });
    }
    anchorMs = Date.parse(parsedAnchor.data.recordedAt);
    trustedAnchorRecordedAt = new Date(anchorMs).toISOString();
  }

  const parsedInput = baseVerificationEnvelopeSchema.safeParse(input);
  if (!parsedInput.success) {
    return buildResult({
      status: "verification_error",
      errorCode: "INVALID_INPUT",
      errorMessage: "Proof verification input failed schema validation",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
    });
  }

  const envelope = parsedInput.data;
  if (
    envelope.cryptoSchemaVersion !== CRYPTO_SCHEMA_VERSION ||
    envelope.evidenceSchemaVersion !== EVIDENCE_PAYLOAD_SCHEMA_VERSION
  ) {
    return buildResult({
      status: "verification_error",
      errorCode: "UNSUPPORTED_VERSION",
      errorMessage: "Unsupported cryptographic or evidence schema version",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      keyId: envelope.keyId,
    });
  }

  if (
    envelope.signatureAlgorithm !== "Ed25519" ||
    envelope.canonicalization !== "jcs-rfc8785-v1" ||
    envelope.digestAlgorithm !== "sha-256"
  ) {
    return buildResult({
      status: "unknown_or_untrusted",
      errorCode: "UNSUPPORTED_ALGORITHM",
      errorMessage: "Cryptographic algorithm or canonicalization scheme is not permitted",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      keyId: envelope.keyId,
      assessments: { keyTrust: "untrusted" },
    });
  }

  if (new Set(envelope.evidenceIds).size !== envelope.evidenceIds.length) {
    return buildResult({
      status: "verification_error",
      errorCode: "INVALID_INPUT",
      errorMessage: "Duplicate evidenceIds are not permitted in a proof bundle",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      keyId: envelope.keyId,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
    });
  }

  if (
    envelope.expectedEvidenceDigest !== undefined &&
    !isValidSha256Hex(envelope.expectedEvidenceDigest)
  ) {
    return buildResult({
      status: "verification_error",
      errorCode: "INVALID_INPUT",
      errorMessage: "expectedEvidenceDigest must be a 64-character lowercase SHA-256 hex digest",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      keyId: envelope.keyId,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
    });
  }

  const signatureBytes = decodeCanonicalUnpaddedEd25519Signature(envelope.signature);
  if (!signatureBytes) {
    return buildResult({
      status: "verification_error",
      errorCode: "INVALID_INPUT",
      errorMessage: "Signature must be a canonical unpadded base64url 64-byte Ed25519 value",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      keyId: envelope.keyId,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
    });
  }

  const idsMatchEvents =
    envelope.events.length === envelope.evidenceIds.length &&
    envelope.events.every((event, idx) => event.id === envelope.evidenceIds[idx]);
  const idsMatchExpected =
    envelope.expectedEvidenceIds === undefined ||
    (envelope.expectedEvidenceIds.length === envelope.evidenceIds.length &&
      envelope.expectedEvidenceIds.every((id, idx) => id === envelope.evidenceIds[idx]));

  if (!idsMatchEvents || !idsMatchExpected) {
    return buildResult({
      status: "invalid",
      errorCode: "REFERENCE_MISMATCH",
      errorMessage: "Proof evidenceIds do not match supplied or expected evidence records",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      keyId: envelope.keyId,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      assessments: { payloadIntegrity: "failed" },
    });
  }

  let evidenceDigest: string;
  let signedMessageBytes: Uint8Array;
  let signedMessageDigest: string;
  let proofArtifactDigest: string;

  try {
    const built = buildSignedEvidenceMessageV1({
      keyId: envelope.keyId,
      evidenceIds: envelope.evidenceIds,
      events: envelope.events,
    });
    evidenceDigest = built.evidenceDigest;
    signedMessageBytes = built.signedMessageBytes;
    signedMessageDigest = built.signedMessageDigest;
    proofArtifactDigest = computeProofArtifactDigest(signedMessageBytes, signatureBytes);
  } catch (err) {
    const isCanonErr = err instanceof CanonicalizationError;
    return buildResult({
      status: "verification_error",
      errorCode: isCanonErr ? "INVALID_INPUT" : "INTERNAL_CRYPTO_ERROR",
      errorMessage: isCanonErr ? "Evidence payload contains non-canonicalizable JSON values" : "Failed to construct canonical message",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      keyId: envelope.keyId,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
    });
  }

  if (
    envelope.expectedEvidenceDigest !== undefined &&
    !constantTimeEqualSha256Hex(evidenceDigest, envelope.expectedEvidenceDigest)
  ) {
    return buildResult({
      status: "invalid",
      errorCode: "DIGEST_MISMATCH",
      errorMessage: "Computed evidence digest does not match expectedEvidenceDigest",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      evidenceDigest,
      signedMessageDigest,
      proofArtifactDigest,
      keyId: envelope.keyId,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      assessments: { payloadIntegrity: "failed" },
    });
  }

  let keyRecord: KeyRecord | null;
  try {
    keyRecord = await options.keyResolver.resolveKey(envelope.keyId);
  } catch {
    return buildResult({
      status: "verification_error",
      errorCode: "INTERNAL_CRYPTO_ERROR",
      errorMessage: "Key resolution failed",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      evidenceDigest,
      signedMessageDigest,
      proofArtifactDigest,
      keyId: envelope.keyId,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      assessments: { payloadIntegrity: "verified" },
    });
  }

  if (!keyRecord) {
    return buildResult({
      status: "unknown_or_untrusted",
      errorCode: "KEY_NOT_FOUND",
      errorMessage: "Verification key could not be resolved",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      evidenceDigest,
      signedMessageDigest,
      proofArtifactDigest,
      keyId: envelope.keyId,
      keyStateObserved: "unknown",
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      assessments: {
        payloadIntegrity: "verified",
        signatureMath: "not_assessed",
        keyTrust: "unknown",
      },
    });
  }

  const decodedKey = decodeEd25519KeyRecord(keyRecord);
  if (!decodedKey.ok) {
    return buildResult({
      status: decodedKey.status,
      errorCode: decodedKey.errorCode,
      errorMessage: decodedKey.errorMessage,
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      evidenceDigest,
      signedMessageDigest,
      proofArtifactDigest,
      keyId: envelope.keyId,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      assessments: {
        payloadIntegrity: "verified",
        signatureMath: "not_assessed",
        keyTrust: decodedKey.status === "unknown_or_untrusted" ? "untrusted" : "not_assessed",
      },
    });
  }

  let mathValid: boolean;
  try {
    mathValid = cryptoVerify(null, signedMessageBytes, decodedKey.keyObject, signatureBytes);
  } catch {
    return buildResult({
      status: "verification_error",
      errorCode: "INTERNAL_CRYPTO_ERROR",
      errorMessage: "Cryptographic signature verification encountered an internal failure",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      evidenceDigest,
      signedMessageDigest,
      proofArtifactDigest,
      keyId: envelope.keyId,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      assessments: { payloadIntegrity: "verified" },
    });
  }

  const lifecycle = evaluateKeyLifecycle({
    keyRecord,
    context,
    nowMs: now.getTime(),
    anchorMs,
    allowRotatedDuringGrace: options.allowRotatedDuringGrace ?? false,
    allowHistoricalPreRevocationForNonCompromise: options.allowHistoricalPreRevocationForNonCompromise ?? false,
  });

  if (lifecycle.metadataCorrupt) {
    return buildResult({
      status: "verification_error",
      errorCode: lifecycle.errorCode,
      errorMessage: lifecycle.errorMessage,
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      evidenceDigest,
      signedMessageDigest,
      proofArtifactDigest,
      keyId: envelope.keyId,
      keyStateObserved: lifecycle.keyStateObserved,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      assessments: {
        payloadIntegrity: "verified",
        signatureMath: mathValid ? "verified" : "failed",
        keyTrust: "not_assessed",
      },
    });
  }

  if (!lifecycle.trusted) {
    return buildResult({
      status: "unknown_or_untrusted",
      errorCode: lifecycle.errorCode,
      errorMessage: lifecycle.errorMessage,
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      evidenceDigest,
      signedMessageDigest,
      proofArtifactDigest,
      keyId: envelope.keyId,
      keyStateObserved: lifecycle.keyStateObserved,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      assessments: {
        payloadIntegrity: "verified",
        signatureMath: mathValid ? "verified" : "failed",
        keyTrust: "untrusted",
      },
    });
  }

  if (!mathValid) {
    return buildResult({
      status: "invalid",
      errorCode: "INVALID_SIGNATURE",
      errorMessage: "Ed25519 signature verification failed",
      verificationContext: context,
      evaluatedAt,
      trustedAnchorRecordedAt,
      evidenceDigest,
      signedMessageDigest,
      proofArtifactDigest,
      keyId: envelope.keyId,
      keyStateObserved: lifecycle.keyStateObserved,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      assessments: {
        payloadIntegrity: "verified",
        signatureMath: "failed",
        keyTrust: "trusted",
      },
    });
  }

  return buildResult({
    status: "verified",
    verificationContext: context,
    evaluatedAt,
    trustedAnchorRecordedAt,
    evidenceDigest,
    signedMessageDigest,
    proofArtifactDigest,
    keyId: envelope.keyId,
    keyStateObserved: lifecycle.keyStateObserved,
    signatureAlgorithm: "Ed25519",
    canonicalization: "jcs-rfc8785-v1",
    assessments: {
      payloadIntegrity: "verified",
      signatureMath: "verified",
      keyTrust: "trusted",
    },
  });
}
