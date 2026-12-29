import { createHash, timingSafeEqual } from "node:crypto";
import { PROOF_ARTIFACT_DOMAIN_SEPARATOR } from "@/types/crypto";

const SHA256_LOWER_HEX_PATTERN = /^[0-9a-f]{64}$/;

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function isValidSha256Hex(value: unknown): value is string {
  return typeof value === "string" && SHA256_LOWER_HEX_PATTERN.test(value);
}

/**
 * Constant-time equality comparison for lowercase 64-char SHA-256 hex digests.
 */
export function constantTimeEqualSha256Hex(a: string, b: string): boolean {
  if (!isValidSha256Hex(a) || !isValidSha256Hex(b)) {
    return false;
  }
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== 32 || bufB.length !== 32) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/**
 * Computes the SHA-256 digest of the canonicalized evidence payload bundle.
 */
export function computeEvidenceDigest(canonicalEvidenceBytes: Uint8Array): string {
  return sha256Hex(canonicalEvidenceBytes);
}

/**
 * Computes the SHA-256 digest of the domain-separated signed message bytes M.
 */
export function computeSignedMessageDigest(signedMessageBytes: Uint8Array): string {
  return sha256Hex(signedMessageBytes);
}

/**
 * Computes the SHA-256 digest identifying the complete proof artifact, binding
 * the domain-separated signed message bytes M and raw Ed25519 signature bytes.
 */
export function computeProofArtifactDigest(
  signedMessageBytes: Uint8Array,
  signatureBytes: Uint8Array,
): string {
  const prefix = Buffer.from(PROOF_ARTIFACT_DOMAIN_SEPARATOR, "utf8");
  return sha256Hex(Buffer.concat([prefix, signedMessageBytes, signatureBytes]));
}
